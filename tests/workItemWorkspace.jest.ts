import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PersistenceService } from '../src/main/persistence/PersistenceService.ts'
import { ProjectService } from '../src/main/projects/ProjectService.ts'
import { projectRequestSchema } from '../src/shared/projects.ts'

const execute = promisify(execFile)

test('Work Item Workspace uses an explicit commit and leaves dirty canonical files alone', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ai-agile-workspace-'))
  const repository = join(directory, 'repository')
  const persistence = new PersistenceService(join(directory, 'app'))
  const projects = new ProjectService(persistence)
  const git = (args: string[]): Promise<{ stdout: string }> =>
    execute('git', args, { cwd: repository, windowsHide: true })

  try {
    await execute('git', ['init', repository])
    await writeFile(join(repository, 'tracked.txt'), 'committed')
    await git(['add', 'tracked.txt'])
    await git(['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', 'base'])
    const { stdout: commitOutput } = await git(['rev-parse', 'HEAD'])
    const baseCommit = commitOutput.trim()
    await writeFile(join(repository, 'later.txt'), 'later commit')
    await git(['add', 'later.txt'])
    await git([
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      'commit',
      '-m',
      'later'
    ])
    await writeFile(join(repository, 'tracked.txt'), 'dirty')
    await writeFile(join(repository, 'untracked.txt'), 'excluded')

    const project = await projects.request({
      action: 'create',
      name: 'Project',
      description: '',
      color: 'var(--color-project-1)',
      repositoryLocation: repository
    })
    assert.equal(project.ok, true)
    if (!project.ok) return
    const workItem = await projects.request({
      action: 'createWorkItem',
      projectId: project.project!.id,
      name: 'Work Item',
      description: '',
      assistanceMode: true
    })
    assert.equal(workItem.ok, true)
    if (!workItem.ok) return
    const workItemId = workItem.workItems[0].id
    const options = await projects.request({ action: 'workspaceOptions', workItemId })
    assert.equal(options.ok, true)
    if (options.ok) {
      assert.equal(options.workspaceOptions?.bases[1].commit, baseCommit)
      assert.deepEqual(options.workspaceOptions?.dirtyFiles.sort(), [
        ' M tracked.txt',
        '?? untracked.txt'
      ])
    }

    assert.equal(
      projectRequestSchema.safeParse({
        action: 'createWorkspace',
        workItemId,
        baseCommit,
        cwd: join(directory, 'arbitrary')
      }).success,
      false
    )
    assert.equal((await projects.request({ action: 'createWorkspace', workItemId })).ok, false)
    assert.equal(
      (
        await projects.request({
          action: 'createWorkspace',
          workItemId,
          baseCommit: '0'.repeat(40)
        })
      ).ok,
      false
    )
    await assert.rejects(
      projects.workItemExecutionDirectory(workItemId),
      /Create a Work Item Workspace/
    )
    await assert.rejects(
      projects.executionProposalContext(workItemId),
      /Create a Work Item Workspace/
    )

    const created = await projects.request({ action: 'createWorkspace', workItemId, baseCommit })
    assert.equal(created.ok, true)
    const workspace = await projects.workItemExecutionDirectory(workItemId)
    assert.equal((await projects.executionProposalContext(workItemId)).cwd, workspace)
    assert.equal(workspace, persistence.workspaceDirectory(workItemId))
    assert.equal(
      (await execute('git', ['rev-parse', 'HEAD'], { cwd: workspace })).stdout.trim(),
      baseCommit
    )
    assert.equal(await readFile(join(workspace, 'tracked.txt'), 'utf8'), 'committed')
    await assert.rejects(readFile(join(workspace, 'later.txt')))
    await assert.rejects(readFile(join(workspace, 'untracked.txt')))
    assert.equal(await readFile(join(repository, 'tracked.txt'), 'utf8'), 'dirty')
    assert.equal(await readFile(join(repository, 'untracked.txt'), 'utf8'), 'excluded')
    assert.equal((await git(['status', '--short'])).stdout.trim().split(/\r?\n/).length, 2)
    await execute('git', ['switch', '--detach'], { cwd: workspace, windowsHide: true })
    await assert.rejects(
      projects.workItemExecutionDirectory(workItemId),
      /recorded branch and base/
    )
    await execute('git', ['switch', `ai-agile/${workItemId}`], {
      cwd: workspace,
      windowsHide: true
    })
    assert.equal(await projects.workItemExecutionDirectory(workItemId), workspace)
    assert.equal(
      (await projects.request({ action: 'createWorkspace', workItemId, baseCommit })).ok,
      false
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
