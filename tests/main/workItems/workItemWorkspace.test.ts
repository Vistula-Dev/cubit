import { readWorkItems } from '../../support/readWorkItems.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PersistenceService } from '../../../src/main/persistence/PersistenceService.ts'
import { ProjectService } from '../../../src/main/projects/ProjectService.ts'

const execute = promisify(execFile)

test('Implementation creates one Work Item Workspace from a clean canonical HEAD', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-workspace-'))
  const repository = join(directory, 'repository')
  const persistence = new PersistenceService(join(directory, 'app'))
  const projects = new ProjectService(persistence)
  const git = (args: string[]): Promise<{ stdout: string }> =>
    execute('git', args, { cwd: repository, windowsHide: true })

  try {
    await execute('git', ['init', repository])
    await writeFile(join(repository, 'tracked.txt'), 'base')
    await git(['add', 'tracked.txt'])
    await git(['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'base'])
    const baseCommit = (await git(['rev-parse', 'HEAD'])).stdout.trim()

    const project = await projects.request({
      action: 'create',
      name: 'Project',
      description: '',
      color: 'var(--color-project-1)',
      repositoryLocation: repository
    })
    assert.equal(project.ok, true)
    if (!project.ok) return
    const created = await projects.request({
      action: 'createWorkItem',
      projectId: project.project!.id,
      name: 'Work Item',
      description: '',
      assistanceMode: true
    })
    assert.equal(created.ok, true)
    if (!created.ok) return
    const workItemId = (await readWorkItems(projects))[0].id

    assert.deepEqual(await projects.supportingDirectory(project.project!.id, null), {
      path: repository
    })
    assert.deepEqual(await projects.supportingDirectory(project.project!.id, workItemId), {
      path: repository
    })
    await assert.rejects(
      projects.supportingDirectory(crypto.randomUUID(), workItemId),
      /not found in this Project/
    )
    const originalBranch = (await git(['symbolic-ref', '--short', 'HEAD'])).stdout.trim()

    await writeFile(join(repository, 'tracked.txt'), 'dirty')
    await writeFile(join(repository, 'untracked.txt'), 'dirty')
    await assert.rejects(projects.workspaces.prepare(workItemId), /uncommitted changes/)
    const unchanged = await projects.request({ action: 'state' })
    assert.ok(unchanged.ok)
    assert.equal(unchanged.workItems[0].workspace, null)

    await git(['restore', 'tracked.txt'])
    await rm(join(repository, 'untracked.txt'))
    const workspace = await projects.workspaces.prepare(workItemId)
    assert.equal(workspace, persistence.workspaceDirectory(workItemId, 'work-item'))
    assert.equal(
      (await execute('git', ['rev-parse', 'HEAD'], { cwd: workspace })).stdout.trim(),
      baseCommit
    )
    assert.equal(await readFile(join(workspace, 'tracked.txt'), 'utf8'), 'base')

    const state = await projects.request({ action: 'state' })
    assert.equal(state.ok, true)
    if (!state.ok) return
    assert.deepEqual(state.workItems[0].workspace, {
      baseCommit,
      sourceBranch: originalBranch,
      branch: 'cubit/work-item'
    })
    assert.deepEqual(state.workItems[0].timeline.at(-1), {
      id: state.workItems[0].timeline.at(-1)!.id,
      timestamp: state.workItems[0].timeline.at(-1)!.timestamp,
      type: 'git_worktree_created',
      description: 'Git Worktree created.',
      payload: {
        repositoryPath: workspace,
        branch: 'cubit/work-item',
        baseCommit
      }
    })

    assert.deepEqual(await projects.supportingDirectory(project.project!.id, workItemId), {
      path: workspace,
      baseCommit
    })
    assert.equal((await git(['symbolic-ref', '--short', 'HEAD'])).stdout.trim(), originalBranch)
    await writeFile(join(workspace, 'tracked.txt'), 'implementation')
    assert.equal(await projects.workspaces.prepare(workItemId), workspace)
    assert.equal((await git(['status', '--short'])).stdout, '')
    const duplicate = await projects.request({
      action: 'createWorkItem',
      projectId: project.project!.id,
      name: 'Work Item',
      description: '',
      assistanceMode: true
    })
    assert.equal(duplicate.ok, true)
    if (!duplicate.ok) return
    const secondId = (await readWorkItems(projects)).find(({ id }) => id !== workItemId)!.id
    const secondWorkspace = await projects.workspaces.prepare(secondId)
    assert.equal(
      (await execute('git', ['branch', '--show-current'], { cwd: secondWorkspace })).stdout.trim(),
      'cubit/work-item-2'
    )
    assert.equal(secondWorkspace, persistence.workspaceDirectory(secondId, 'work-item-2'))

    // Only a branch that contains the recorded base may stand in for the recorded one.
    const inSecond = (...args: string[]): Promise<unknown> =>
      execute('git', args, { cwd: secondWorkspace, windowsHide: true })
    await inSecond('checkout', '-b', 'continued')
    assert.equal(await projects.workspaces.directory(secondId), secondWorkspace)
    await inSecond('checkout', '--orphan', 'unrelated')
    await inSecond(
      ...['-c', 'user.name=Test', '-c', 'user.email=test@example.com'],
      ...['commit', '-m', 'unrelated']
    )
    await assert.rejects(
      projects.workspaces.directory(secondId),
      /no longer matches its recorded branch and base/
    )
    await rm(secondWorkspace, { recursive: true, force: true, maxRetries: 3 })
    await assert.rejects(projects.workspaces.directory(secondId), /Workspace is unavailable/)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
