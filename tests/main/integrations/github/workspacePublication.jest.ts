import { readWorkItems } from '../../../support/readWorkItems.ts'
import { execFile } from 'node:child_process'
import { access, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { PersistenceService } from '../../../../src/main/persistence/PersistenceService'
import { ProjectService } from '../../../../src/main/projects/ProjectService'

const execute = promisify(execFile)
let directory: string

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'cubit-workspace-publication-'))
})

afterEach(async () => {
  jest.restoreAllMocks()
  expect(resolve(dirname(directory))).toBe(resolve(tmpdir()))
  expect(directory).toContain('cubit-workspace-publication-')
  await rm(directory, { recursive: true, force: true, maxRetries: 3 })
})

async function git(cwd: string, ...args: string[]): Promise<string> {
  return (await execute('git', args, { cwd, windowsHide: true })).stdout.trim()
}

async function commit(cwd: string, message: string): Promise<void> {
  const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com']
  await git(cwd, ...identity, 'commit', '--allow-empty', '-m', message)
}

async function fixture(): Promise<{
  persistence: PersistenceService
  projects: ProjectService
  repository: string
  workItemId: string
}> {
  const repository = join(directory, 'repository')
  await execute('git', ['init', '-b', 'main', repository])
  await writeFile(join(repository, 'example.txt'), 'base')
  await git(repository, 'add', '.')
  await commit(repository, 'base')
  const persistence = new PersistenceService(join(directory, 'app'))
  const projects = new ProjectService(persistence)
  const created = await projects.request({
    action: 'create',
    name: 'Project',
    description: '',
    color: 'var(--color-project-1)',
    repositoryLocation: repository
  })
  if (!created.ok || !created.project) throw new Error('Fixture Project could not be created.')
  const result = await projects.request({
    action: 'createWorkItem',
    projectId: created.project.id,
    name: 'Publish initial branch',
    description: '',
    assistanceMode: true
  })
  if (!result.ok) throw new Error('Fixture Work Item could not be created.')
  return {
    persistence,
    projects,
    repository,
    workItemId: (await readWorkItems(projects))[0].id
  }
}

test('starting work keeps private commits and the new branch on this computer', async () => {
  const { persistence, projects, repository, workItemId } = await fixture()
  const remote = join(directory, 'remote.git')
  await execute('git', ['init', '--bare', remote])
  await git(repository, 'remote', 'add', 'origin', remote)
  await git(repository, 'push', '--set-upstream', 'origin', 'main')
  const shared = await git(repository, 'rev-parse', 'HEAD')
  await commit(repository, 'First private commit')
  await commit(repository, 'Second private commit')
  const baseCommit = await git(repository, 'rev-parse', 'HEAD')
  await writeFile(join(repository, '.git', 'hooks', 'pre-push'), '#!/bin/sh\n: > pushed\n', {
    mode: 0o755
  })

  const workspace = await projects.workspaces.prepare(workItemId)

  expect(await git(workspace, 'symbolic-ref', '--short', 'HEAD')).toBe(
    'cubit/publish-initial-branch'
  )
  expect(await git(workspace, 'rev-parse', 'HEAD')).toBe(baseCommit)
  expect(await git(remote, 'for-each-ref', '--format=%(refname) %(objectname)')).toBe(
    `refs/heads/main ${shared}`
  )
  for (const cwd of [repository, workspace])
    await expect(access(join(cwd, 'pushed'))).rejects.toThrow()
  const [item] = await readWorkItems(projects)
  expect(item.workspace).toMatchObject({ branch: 'cubit/publish-initial-branch', baseCommit })
  expect(item.timeline.some(({ type }) => type === 'git_worktree_created')).toBe(true)
  expect(await new ProjectService(persistence).workspaces.prepare(workItemId)).toBe(workspace)
})

test('a workspace whose branch could not be recorded is reported', async () => {
  const { persistence, projects, workItemId } = await fixture()
  jest.spyOn(persistence, 'update').mockResolvedValueOnce({
    ok: false,
    error: { code: 'write_failed', message: 'Disk unavailable.' }
  })
  await expect(projects.workspaces.prepare(workItemId)).rejects.toThrow(
    'Workspace was created but could not be recorded'
  )
})
