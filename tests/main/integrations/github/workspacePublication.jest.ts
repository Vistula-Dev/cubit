import { readWorkItems } from '../../../support/readWorkItems.ts'
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { PersistenceService } from '../../../../src/main/persistence/PersistenceService'
import { appStateDocumentSchema } from '../../../../src/main/persistence/schemas'
import { ProjectService } from '../../../../src/main/projects/ProjectService'
import {
  defaultSettings,
  settingsRequestSchema,
  settingsSchema
} from '../../../../src/shared/settings'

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

async function fixture(): Promise<{
  persistence: PersistenceService
  projects: ProjectService
  workItemId: string
  baseCommit: string
}> {
  const repository = join(directory, 'repository')
  await execute('git', ['init', '-b', 'main', repository])
  await writeFile(join(repository, 'example.txt'), 'base')
  await git(repository, 'add', '.')
  await git(
    repository,
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.com',
    'commit',
    '-m',
    'base'
  )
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
    workItemId: (await readWorkItems(projects))[0].id,
    baseCommit: await git(repository, 'rev-parse', 'HEAD')
  }
}

test('workspace-created subscribers see the persisted branch and base once, including after service restart', async () => {
  const { persistence, projects, workItemId, baseCommit } = await fixture()
  const created = jest.fn((id: string) => {
    const state = appStateDocumentSchema.parse(
      JSON.parse(readFileSync(join(directory, 'app/persistence/app-state.json'), 'utf8'))
    )
    const item = state.workItems.find((entry) => entry.id === id)
    expect(item?.workspace).toMatchObject({ branch: 'cubit/publish-initial-branch', baseCommit })
    expect(item?.timeline.some((entry) => entry.type === 'git_worktree_created')).toBe(true)
  })
  projects.connect({ workspaceCreated: created })
  const workspace = await projects.workspaces.prepare(workItemId)
  expect(created).toHaveBeenCalledTimes(1)
  expect(created).toHaveBeenCalledWith(workItemId)
  expect(await git(workspace, 'symbolic-ref', '--short', 'HEAD')).toBe(
    'cubit/publish-initial-branch'
  )
  expect(await git(workspace, 'rev-parse', 'HEAD')).toBe(baseCommit)
  expect(await projects.workspaces.prepare(workItemId)).toBe(workspace)
  expect(created).toHaveBeenCalledTimes(1)

  const restarted = new ProjectService(persistence)
  const recreated = jest.fn()
  restarted.connect({ workspaceCreated: recreated })
  expect(await restarted.workspaces.prepare(workItemId)).toBe(workspace)
  expect(recreated).not.toHaveBeenCalled()
})

test('workspace creation does not notify subscribers when its branch could not be recorded', async () => {
  const { persistence, projects, workItemId } = await fixture()
  const created = jest.fn()
  projects.connect({ workspaceCreated: created })
  jest.spyOn(persistence, 'update').mockResolvedValueOnce({
    ok: false,
    error: { code: 'write_failed', message: 'Disk unavailable.' }
  })
  await expect(projects.workspaces.prepare(workItemId)).rejects.toThrow(
    'Workspace was created but could not be recorded'
  )
  expect(created).not.toHaveBeenCalled()
})

test('local workspace creation does not require a publication subscriber', async () => {
  const { projects, workItemId, baseCommit } = await fixture()
  const workspace = await projects.workspaces.prepare(workItemId)
  expect(await git(workspace, 'rev-parse', 'HEAD')).toBe(baseCommit)
})

test('initial GitHub branch publication defaults on and supports an explicit opt-out', () => {
  expect(defaultSettings['github.autoPublishBranches']).toBe(true)
  expect(settingsSchema.parse({})['github.autoPublishBranches']).toBe(true)
  expect(
    settingsRequestSchema.parse({
      action: 'patch',
      patch: { 'github.autoPublishBranches': false }
    })
  ).toEqual({ action: 'patch', patch: { 'github.autoPublishBranches': false } })
  expect(
    settingsSchema.parse({ 'github.autoPublishBranches': false })['github.autoPublishBranches']
  ).toBe(false)
})
