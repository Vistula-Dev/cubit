import assert from 'node:assert/strict'
import childProcess, { execFile, ChildProcess } from 'node:child_process'
import type {
  ProjectReply,
  RepositoryRecovery,
  RepositoryState
} from '../../../src/shared/projects.ts'
import { mkdtemp, mkdir, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PersistenceService } from '../../../src/main/persistence/PersistenceService.ts'
import { ProjectService } from '../../../src/main/projects/ProjectService.ts'
import { refused } from '../../support/refused.ts'

const execute = promisify(execFile)
let directory: string
let projects: ProjectService
let persistence: PersistenceService

beforeEach(async () => {
  directory = await mkdtemp(join(os.tmpdir(), 'cubit-repository-creation-'))
  persistence = new PersistenceService(join(directory, 'state'))
  projects = new ProjectService(persistence)
})

afterEach(async () => {
  jest.restoreAllMocks()
  await rm(directory, { recursive: true, force: true })
})

function create(
  repositoryLocation: string,
  newRepositoryName = 'python-calculator',
  recovery?: RepositoryRecovery
): Promise<ProjectReply<'create'>> {
  return projects.request({
    action: 'create',
    name: 'Python calculator',
    description: '',
    color: 'var(--color-project-1)',
    repositoryLocation,
    newRepositoryName,
    recovery
  })
}

/** Requires a refusal that offers a way to go on with the folder that is already there. */
function offers(
  reply: ProjectReply,
  recovery: RepositoryRecovery | undefined,
  reason: RegExp
): void {
  refused(reply, reason)
  assert.equal(!reply.ok && reply.recovery, recovery)
}

async function savedProjects(): Promise<number> {
  const state = await projects.request({ action: 'state' })
  return state.ok ? state.projects.length : -1
}

/** Makes every Git command of the main process fail as if Git was not installed. */
async function withoutGit(): Promise<ProjectService> {
  jest
    .spyOn(childProcess, 'execFile')
    .mockImplementation((...args: Parameters<typeof execFile>) => {
      const callback = args.at(-1) as (error: NodeJS.ErrnoException) => void
      callback(Object.assign(new Error('Git missing'), { code: 'ENOENT' }))
      return new ChildProcess()
    })
  jest.resetModules()
  const { ProjectService: UnavailableGitService } =
    await import('../../../src/main/projects/ProjectService.ts')
  return new UnavailableGitService(persistence)
}

test('creates missing parent folders and an empty Git repository at the canonical destination', async () => {
  const parent = join(directory, 'new parent', 'nested')
  const destination = join(parent, 'python-calculator')
  const reply = await create(parent)
  assert.equal(reply.ok, true, JSON.stringify(reply))
  if (!reply.ok) return
  assert.equal(reply.project?.repositoryLocation, await realpath(destination))
  expect(await readdir(destination)).toEqual(['.git'])
  assert.equal(
    (await execute('git', ['-C', destination, 'rev-parse', '--is-inside-work-tree'])).stdout.trim(),
    'true'
  )
  await assert.rejects(execute('git', ['-C', destination, 'rev-parse', '--verify', 'HEAD']))
  assert.equal((await execute('git', ['-C', destination, 'remote'])).stdout, '')
  const restored = await new ProjectService(
    new PersistenceService(join(directory, 'state'))
  ).request({ action: 'state' })
  assert.equal(restored.ok && restored.projects[0].repositoryLocation, await realpath(destination))
})

test('expands the home directory default on the host platform', async () => {
  jest.spyOn(os, 'homedir').mockReturnValue(directory)
  const reply = await create('~/CubitProjects')
  assert.equal(reply.ok, true, JSON.stringify(reply))
  if (reply.ok)
    assert.equal(
      reply.project?.repositoryLocation,
      await realpath(join(directory, 'CubitProjects', 'python-calculator'))
    )
})

test('offers to initialize an existing folder and leaves its files untouched', async () => {
  const existing = join(directory, 'existing')
  await mkdir(join(existing, 'nested'), { recursive: true })
  await writeFile(join(existing, 'keep.txt'), 'keep')
  await writeFile(join(existing, 'nested', 'keep.txt'), 'keep')
  offers(await create(directory, 'existing'), 'initialize', /already exists.*2 files.*untouched/)
  expect((await readdir(existing)).sort()).toEqual(['keep.txt', 'nested'])
  assert.equal(await savedProjects(), 0)

  const reply = await create(directory, 'existing', 'initialize')
  assert.equal(reply.ok && reply.project.repositoryLocation, await realpath(existing))
  expect((await readdir(existing)).sort()).toEqual(['.git', 'keep.txt', 'nested'])
  assert.equal(await readFile(join(existing, 'keep.txt'), 'utf8'), 'keep')
  assert.equal(await savedProjects(), 1)
})

test('offers nothing for a file or a bare repository and lets one of two creations win', async () => {
  await writeFile(join(directory, 'file'), 'keep')
  offers(await create(directory, 'file'), undefined, /already exists/)
  assert.equal(await readFile(join(directory, 'file'), 'utf8'), 'keep')
  await execute('git', ['init', '--bare', join(directory, 'bare')])
  offers(await create(directory, 'bare'), undefined, /bare Git repository/)
  const replies = await Promise.all([create(directory), create(directory)])
  assert.equal(replies.filter(({ ok }) => ok).length, 1)
})

test('uses an existing repository only after it was chosen', async () => {
  const clone = join(directory, 'clone')
  await execute('git', ['init', clone])
  offers(await create(directory, 'clone'), 'use', /already exists.*is a Git repository/)
  assert.equal(await savedProjects(), 0)
  const reply = await create(directory, 'clone', 'use')
  assert.equal(reply.ok && reply.project.repositoryLocation, await realpath(clone))
  assert.equal(await savedProjects(), 1)
})

test('never mistakes a folder inside another repository for a repository of its own', async () => {
  await execute('git', ['init', directory])
  await mkdir(join(directory, 'inner'))
  offers(await create(directory, 'inner'), 'initialize', /is empty/)
  offers(await create(directory, 'inner', 'use'), 'initialize', /is empty/)
  assert.equal(await savedProjects(), 0)
})

test('rejects unsafe names, relative parent paths, and inaccessible parent folders', async () => {
  for (const name of ['..', '../escape', 'folder\\nested', 'NUL', 'trailing.']) {
    refused(await create(directory, name), /Invalid Project request/)
  }
  const relative = await create('relative/path')
  refused(relative, /absolute/)
  const file = join(directory, 'file')
  await writeFile(file, 'keep')
  const invalidParent = await create(join(file, 'nested'))
  refused(invalidParent, /could not be created/)
  assert.equal((await readdir(directory)).includes('python-calculator'), false)
})

test('creates one Project in the kept folder once a failed initialization is solved', async () => {
  projects = await withoutGit()
  offers(await create(directory), 'initialize', /Git is unavailable.*folder was kept/)
  expect(await readdir(join(directory, 'python-calculator'))).toEqual([])
  assert.equal(await savedProjects(), 0)

  jest.restoreAllMocks()
  jest.resetModules()
  const { ProjectService: RepairedService } =
    await import('../../../src/main/projects/ProjectService.ts')
  projects = new RepairedService(persistence)
  const reply = await create(directory, 'python-calculator', 'initialize')
  assert.equal(reply.ok, true, JSON.stringify(reply))
  assert.equal(await savedProjects(), 1)
  expect((await readdir(directory)).sort()).toEqual(['python-calculator', 'state'])
})

test('offers the created repository when the Project could not be saved', async () => {
  const save = jest
    .spyOn(persistence, 'update')
    .mockResolvedValue({ ok: false, error: { code: 'write_failed', message: 'Save failed.' } })
  offers(await create(directory), 'use', /repository is ready.*could not be saved/)
  expect(await readdir(join(directory, 'python-calculator'))).toEqual(['.git'])
  save.mockRestore()
  const reply = await create(directory, 'python-calculator', 'use')
  assert.equal(reply.ok, true, JSON.stringify(reply))
  assert.equal(await savedProjects(), 1)
})

describe('the first commit', () => {
  const environment = { ...process.env }
  let projectId: string
  let repository: string

  // A child process of a test sees changes to `process.env` only if it is passed explicitly.
  const inRepository = async (...args: string[]): Promise<string> =>
    (await execute('git', ['-C', repository, ...args], { env: process.env })).stdout.trim()
  const state = async (): Promise<RepositoryState> => {
    const reply = await projects.request({ action: 'repositoryState', projectId })
    if (!reply.ok) throw new Error(reply.error)
    return reply.repository
  }
  const commit = (files: string[] = []): Promise<ProjectReply<'makeFirstCommit'>> =>
    projects.request({ action: 'makeFirstCommit', projectId, message: 'Start here', files })

  beforeEach(async () => {
    const config = join(directory, 'gitconfig')
    await writeFile(config, '[user]\n\tname = Test\n\temail = test@example.com\n')
    process.env.GIT_CONFIG_GLOBAL = config
    const reply = await create(directory)
    if (!reply.ok) throw new Error(reply.error)
    projectId = reply.project.id
    repository = reply.project.repositoryLocation
    await inRepository('symbolic-ref', 'HEAD', 'refs/heads/trunk')
    await writeFile(join(repository, '.gitignore'), 'ignored\n')
    await writeFile(join(repository, 'ignored'), '')
    await writeFile(join(repository, 'zażółć.txt'), 'text')
  })

  afterEach(() => {
    process.env = { ...environment }
  })

  test('is missing until it is made, and leaves out the files unless they are included', async () => {
    expect(await state()).toEqual({
      status: 'noCommit',
      folder: repository,
      branch: 'trunk',
      files: ['.gitignore', 'zażółć.txt']
    })
    // A file that was already staged is not part of an empty commit either.
    await inRepository('add', '.gitignore')
    expect(await commit()).toEqual({ ok: true, created: true })
    expect(await state()).toEqual({ status: 'ready' })
    assert.equal(await inRepository('log', '--format=%s'), 'Start here')
    assert.equal(await inRepository('ls-tree', '-r', '--name-only', 'HEAD'), '')
    assert.equal(await inRepository('diff', '--cached', '--name-only'), '.gitignore')
    assert.equal(
      await inRepository('-c', 'core.quotePath=false', 'ls-files', '-o', '--exclude-standard'),
      'zażółć.txt'
    )
  })

  test('includes exactly the files that were listed', async () => {
    await projects.request({
      action: 'createWorkItem',
      projectId,
      name: 'Add numbers',
      description: '',
      assistanceMode: false,
      lifecycleState: 'draft'
    })
    const saved = await projects.request({ action: 'state' })
    if (!saved.ok) throw new Error(saved.error)
    const workItemId = saved.workItems[0].id
    refused(await commit(['.gitignore']), /files changed/)
    expect((await state()).status).toBe('noCommit')
    await assert.rejects(projects.workspaces.prepare(workItemId))
    expect(await commit(['.gitignore', 'zażółć.txt'])).toEqual({ ok: true, created: true })
    assert.equal(await inRepository('status', '--porcelain'), '')
    await projects.workspaces.prepare(workItemId)
  })

  test('never includes a repository inside the folder', async () => {
    await rm(join(repository, '.gitignore'))
    await execute('git', ['init', join(repository, 'inner')])
    const listed = await state()
    const files = listed.status === 'noCommit' ? listed.files : null
    expect(files).toContain('inner/')
    refused(await commit(files!), /inner\/ is a Git repository of its own/)
    expect((await state()).status).toBe('noCommit')
  })

  test('changes nothing when a commit exists by then', async () => {
    await inRepository('commit', '--allow-empty', '-m', 'From a terminal')
    expect(await commit(['.gitignore', 'zażółć.txt'])).toEqual({ ok: true, created: false })
    assert.equal(await inRepository('log', '--format=%s'), 'From a terminal')
  })

  test('shows the instruction of Git for a missing identity and keeps the configuration', async () => {
    const config = '[user]\n\tuseConfigOnly = true\n'
    await writeFile(process.env.GIT_CONFIG_GLOBAL!, config)
    refused(
      await commit(),
      /git config --global user\.email[\s\S]*Omit --global to set the identity only/
    )
    expect((await state()).status).toBe('noCommit')
    assert.equal(await readFile(process.env.GIT_CONFIG_GLOBAL!, 'utf8'), config)
    assert.equal((await inRepository('config', '--local', '--list')).includes('user.'), false)
  })

  test('leaves the staged files alone when Git refuses the commit', async () => {
    await inRepository('add', '.gitignore')
    const hooks = join(directory, 'hooks')
    await mkdir(hooks)
    await writeFile(join(hooks, 'pre-commit'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
    await inRepository('config', 'core.hooksPath', hooks)
    refused(await commit(['.gitignore', 'zażółć.txt']), /Could not make the first commit/)
    assert.equal(await inRepository('diff', '--cached', '--name-only'), '.gitignore')
    expect((await state()).status).toBe('noCommit')
  })

  test('is not offered for a repository that cannot be reached', async () => {
    await rm(repository, { recursive: true })
    expect(await state()).toEqual({
      status: 'unreachable',
      reason: 'Repository directory does not exist.'
    })
  })
})
