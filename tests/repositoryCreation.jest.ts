import assert from 'node:assert/strict'
import childProcess, { execFile, ChildProcess } from 'node:child_process'
import type { ProjectReply } from '../src/shared/projects.ts'
import { mkdtemp, mkdir, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PersistenceService } from '../src/main/persistence/PersistenceService.ts'
import { ProjectService } from '../src/main/projects/ProjectService.ts'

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
  newRepositoryName = 'python-calculator'
): Promise<ProjectReply> {
  return projects.request({
    action: 'create',
    name: 'Python calculator',
    description: '',
    color: 'var(--color-project-1)',
    repositoryLocation,
    newRepositoryName
  })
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

test('rejects existing folders, files and concurrent creation without modifying their contents', async () => {
  await mkdir(join(directory, 'existing'))
  await writeFile(join(directory, 'existing', 'keep.txt'), 'keep')
  await writeFile(join(directory, 'file'), 'keep')
  for (const name of ['existing', 'file']) {
    const reply = await create(directory, name)
    assert.equal(reply.ok, false)
    if (!reply.ok) assert.match(reply.error, /already exists/)
  }
  expect(await readdir(join(directory, 'existing'))).toEqual(['keep.txt'])
  assert.equal(await readFile(join(directory, 'file'), 'utf8'), 'keep')
  const replies = await Promise.all([create(directory), create(directory)])
  assert.equal(replies.filter(({ ok }) => ok).length, 1)
})

test('rejects unsafe names, relative parent paths, and inaccessible parent folders', async () => {
  for (const name of ['..', '../escape', 'folder\\nested', 'NUL', 'trailing.']) {
    assert.equal((await create(directory, name)).ok, false)
  }
  const relative = await create('relative/path')
  assert.equal(relative.ok, false)
  if (!relative.ok) assert.match(relative.error, /absolute/)
  const file = join(directory, 'file')
  await writeFile(file, 'keep')
  const invalidParent = await create(join(file, 'nested'))
  assert.equal(invalidParent.ok, false)
  if (!invalidParent.ok) assert.match(invalidParent.error, /could not be created/)
  assert.equal((await readdir(directory)).includes('python-calculator'), false)
})

test('reports unavailable Git and preserves the new folder without saving a Project', async () => {
  jest
    .spyOn(childProcess, 'execFile')
    .mockImplementation((...args: Parameters<typeof execFile>) => {
      const callback = args.at(-1) as (error: NodeJS.ErrnoException) => void
      callback(Object.assign(new Error('Git missing'), { code: 'ENOENT' }))
      return new ChildProcess()
    })
  jest.resetModules()
  const { ProjectService: UnavailableGitService } =
    await import('../src/main/projects/ProjectService.ts')
  projects = new UnavailableGitService(persistence)
  const reply = await create(directory)
  assert.equal(reply.ok, false)
  if (!reply.ok) assert.match(reply.error, /Git is unavailable.*folder was kept/)
  expect(await readdir(join(directory, 'python-calculator'))).toEqual([])
  const state = await projects.request({ action: 'state' })
  assert.equal(state.ok && state.projects.length, 0)
})

test('explains how to recover when the repository is created but Project persistence fails', async () => {
  jest
    .spyOn(persistence, 'update')
    .mockResolvedValue({ ok: false, error: { code: 'write_failed', message: 'Save failed.' } })
  const reply = await create(directory)
  assert.equal(reply.ok, false)
  if (!reply.ok) assert.match(reply.error, /repository was created.*existing repository/)
  expect(await readdir(join(directory, 'python-calculator'))).toEqual(['.git'])
})
