import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { PersistenceService } from '../src/main/persistence/PersistenceService.ts'
import { GitHubWorkspace } from '../src/main/integrations/github/GitHubWorkspace.ts'
import { ProjectService } from '../src/main/projects/ProjectService.ts'
import { emptySkillMethod } from '../src/shared/skillMethods.ts'
import type { CodeDependencyEvidence } from '../src/main/projects/codeDependencyReadiness.ts'
import { GitHubStore } from '../src/main/integrations/github/GitHubStore.ts'
import { GitHubClient } from '../src/main/integrations/github/GitHubClient.ts'
import { GitHubService } from '../src/main/integrations/github/GitHubService.ts'
import { createWorkItemTimelineEntry } from '../src/shared/workItemTimeline.ts'

const execute = promisify(execFile)

test('code prerequisites require fresh delivery and a containing committed base on creation and resume', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'cubit-dependencies-'))
  const repository = join(directory, 'repo')
  const persistence = new PersistenceService(join(directory, 'app'))
  const projects = new ProjectService(persistence)
  const git = async (...args: string[]): Promise<string> =>
    (await execute('git', args, { cwd: repository, windowsHide: true })).stdout.trim()
  const commit = async (content: string): Promise<string> => {
    await writeFile(join(repository, 'code.txt'), content)
    await git('add', '.')
    await git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', content)
    return git('rev-parse', 'HEAD')
  }
  try {
    await execute('git', ['init', repository])
    const original = await commit('base')
    const created = await projects.request({
      action: 'create',
      name: 'Project',
      description: '',
      color: 'var(--color-project-1)',
      repositoryLocation: repository
    })
    expect(created.ok).toBe(true)
    const projectId = created.project!.id
    for (const name of ['Prerequisite', 'Dependent', 'Manual'])
      expect(
        (
          await projects.request({
            action: 'createWorkItem',
            projectId,
            name,
            description: '',
            assistanceMode: true
          })
        ).ok
      ).toBe(true)
    const items = (await projects.request({ action: 'state' })).workItems
    const blocker = items.find((item) => item.name === 'Prerequisite')!
    const dependent = items.find((item) => item.name === 'Dependent')!
    const manual = items.find((item) => item.name === 'Manual')!
    const requirementId = randomUUID()
    expect(
      (
        await persistence.update((state) => ({
          ok: true,
          value: {
            ...state,
            workItems: state.workItems.map((item) =>
              item.id !== dependent.id
                ? item
                : {
                    ...item,
                    executionInput: {
                      id: randomUUID(),
                      ideaId: randomUUID(),
                      specificationRevisionId: randomUUID(),
                      breakdownRevisionId: randomUUID(),
                      ticket: {
                        id: randomUUID(),
                        title: 'Dependent',
                        objective: 'Use prerequisite',
                        exclusions: '',
                        acceptanceCriteria: ['Works'],
                        requirementIds: [requirementId],
                        decisionIds: [],
                        blockers: []
                      },
                      problem: 'Problem',
                      intendedBehavior: 'Behavior',
                      constraints: '',
                      nonGoals: '',
                      requirements: [],
                      decisions: [],
                      methods: {
                        planning: emptySkillMethod('planning'),
                        implementation: emptySkillMethod('implementation')
                      },
                      blockerWorkItemIds: [blocker.id],
                      createdAt: new Date().toISOString()
                    }
                  }
            )
          }
        }))
      ).ok
    ).toBe(true)
    await expect(projects.prepareWorkItemExecutionDirectory(dependent.id)).rejects.toThrow(
      'not completed'
    )
    expect(await projects.prepareWorkItemExecutionDirectory(manual.id)).toContain('manual')
    const prerequisite = await commit('delivered prerequisite')
    await projects.prepareWorkItemExecutionDirectory(blocker.id)
    const storedBlocker = (await projects.request({ action: 'state' })).workItems.find(
      (item) => item.id === blocker.id
    )!
    await git('remote', 'add', 'origin', 'https://github.com/owner/repo.git')
    await expect(projects.prepareWorkItemExecutionDirectory(dependent.id)).rejects.toThrow(
      'unavailable'
    )
    const store = new GitHubStore(join(directory, 'app'))
    await store.update((state) => ({
      ...state,
      projects: {
        [projectId]: {
          accountId: 1,
          repositoryId: 2,
          owner: 'owner',
          repository: 'repo',
          remote: 'origin',
          baseBranch: 'main'
        }
      },
      workItems: { [blocker.id]: { projectId, repositoryId: 2, number: 3, cached: null } }
    }))
    const pr = {
      number: 3,
      title: 'Prerequisite',
      body: '',
      html_url: 'https://github.com/owner/repo/pull/3',
      state: 'closed',
      draft: false,
      merged_at: new Date().toISOString() as string | null,
      merge_commit_sha: prerequisite as string | null,
      head: { ref: storedBlocker.workspace!.branch, sha: prerequisite, repo: { id: 2 } },
      base: { ref: 'main', repo: { id: 2 } }
    }
    let targetReads = 0
    let changedTarget = false
    let offline = false
    const client = new GitHubClient(async (args) => {
      if (offline) throw new Error('offline')
      const path = args.at(-1)!
      if (path === '/user')
        return JSON.stringify({ id: 1, login: 'owner', avatar_url: 'https://github.com/avatar' })
      if (path.endsWith('/pulls/3')) return JSON.stringify(pr)
      if (path.includes('/git/ref/'))
        return JSON.stringify({
          object: { sha: changedTarget && ++targetReads > 1 ? original : prerequisite }
        })
      return JSON.stringify({
        id: 2,
        name: 'repo',
        owner: { login: 'owner' },
        default_branch: 'main'
      })
    })
    const github = new GitHubService(store, client, projects, persistence, {
      workspace: new GitHubWorkspace(),
      runActive: () => false,
      pullRequestTarget: () => 'project-default',
      summarize: async () => {
        throw new Error('No summary expected.')
      }
    })
    expect(await github.codeDependencyEvidence(projectId, [blocker.id])).toEqual({
      targetCommit: prerequisite,
      mergeCommits: { [blocker.id]: prerequisite }
    })
    pr.base.ref = 'other'
    await expect(github.codeDependencyEvidence(projectId, [blocker.id])).rejects.toThrow(
      'configured GitHub target'
    )
    pr.base.ref = 'main'
    pr.merged_at = null
    await expect(github.codeDependencyEvidence(projectId, [blocker.id])).rejects.toThrow(
      'must be merged'
    )
    pr.merged_at = new Date().toISOString()
    pr.merge_commit_sha = null
    await expect(github.codeDependencyEvidence(projectId, [blocker.id])).rejects.toThrow(
      'must be merged'
    )
    pr.merge_commit_sha = prerequisite
    changedTarget = true
    await expect(github.codeDependencyEvidence(projectId, [blocker.id])).rejects.toThrow(
      'changed during verification'
    )
    offline = true
    await expect(github.codeDependencyEvidence(projectId, [blocker.id])).rejects.toThrow(
      'could not be verified'
    )
    const evidence: CodeDependencyEvidence = {
      targetCommit: prerequisite,
      mergeCommits: { [blocker.id]: prerequisite }
    }
    projects.connect({ codeDependencyEvidence: async () => evidence })
    await git('checkout', '--detach', original)
    await expect(projects.prepareWorkItemExecutionDirectory(dependent.id)).rejects.toThrow(
      'committed base'
    )
    expect(
      (await projects.request({ action: 'state' })).workItems.find(
        (item) => item.id === dependent.id
      )!.workspace
    ).toBeNull()
    await git('checkout', '--detach', prerequisite)
    const workspace = await projects.prepareWorkItemExecutionDirectory(dependent.id)
    expect(await projects.workItemExecutionDirectory(dependent.id)).toBe(workspace)
    const setBase = async (baseCommit: string): Promise<void> => {
      expect(
        (
          await persistence.update((state) => ({
            ok: true,
            value: {
              ...state,
              workItems: state.workItems.map((item) =>
                item.id === dependent.id
                  ? { ...item, workspace: { ...item.workspace!, baseCommit } }
                  : item
              )
            }
          }))
        ).ok
      ).toBe(true)
    }
    await setBase(original)
    await expect(projects.workItemExecutionDirectory(dependent.id)).rejects.toThrow(
      'committed base'
    )
    await setBase(prerequisite)
    expect((await projects.request({ action: 'deleteWorkItem', workItemId: blocker.id })).ok).toBe(
      false
    )
    evidence.mergeCommits = {}
    await expect(projects.workItemExecutionDirectory(dependent.id)).rejects.toThrow(
      'evidence is missing'
    )
    evidence.mergeCommits = { [blocker.id]: prerequisite }
    evidence.targetCommit = original
    await expect(projects.workItemExecutionDirectory(dependent.id)).rejects.toThrow(
      'committed base'
    )
    evidence.targetCommit = prerequisite
    await execute('git', ['reset', '--hard', original], { cwd: workspace })
    await expect(projects.workItemExecutionDirectory(dependent.id)).rejects.toThrow(
      'committed base'
    )
    await execute('git', ['reset', '--hard', prerequisite], { cwd: workspace })
    await persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        workItems: state.workItems.map((item) =>
          item.id !== blocker.id
            ? item
            : {
                ...item,
                timeline: [
                  ...item.timeline,
                  createWorkItemTimelineEntry({
                    type: 'review_prepared',
                    description: 'Review prepared',
                    payload: { commit: prerequisite, output: '' }
                  }),
                  createWorkItemTimelineEntry({ type: 'task_completed', description: 'Completed' })
                ]
              }
        )
      }
    }))
    projects.connect({
      codeDependencyEvidence: async () => {
        throw new Error('Refresh unavailable')
      }
    })
    // With a GitHub remote configured, local ancestry must not bypass GitHub verification.
    await expect(projects.workItemExecutionDirectory(dependent.id)).rejects.toThrow(
      'Refresh unavailable'
    )
    await git('remote', 'remove', 'origin')
    await execute('git', ['reset', '--hard', original], { cwd: workspace })
    await expect(projects.workItemExecutionDirectory(dependent.id)).rejects.toThrow(
      'recorded base commit'
    )
    await execute('git', ['reset', '--hard', prerequisite], { cwd: workspace })
    expect(await projects.workItemExecutionDirectory(dependent.id)).toBe(workspace)
    await git('checkout', '--detach', original)
    const local = await projects.request({
      action: 'createWorkItem',
      projectId,
      name: 'Local dependent',
      description: '',
      assistanceMode: true
    })
    expect(local.ok).toBe(true)
    const localItem = local.workItems.find((item) => item.name === 'Local dependent')!
    await persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        workItems: state.workItems.map((item) =>
          item.id === localItem.id
            ? {
                ...item,
                executionInput: state.workItems.find((candidate) => candidate.id === dependent.id)!
                  .executionInput
              }
            : item
        )
      }
    }))
    await expect(projects.prepareWorkItemExecutionDirectory(localItem.id)).rejects.toThrow(
      "prerequisite's recorded commit"
    )
    await git('checkout', '--detach', prerequisite)
    expect(await projects.prepareWorkItemExecutionDirectory(localItem.id)).toContain(
      'local-dependent'
    )
    expect(await git('rev-parse', 'HEAD')).toBe(prerequisite)
  } finally {
    expect(resolve(dirname(directory))).toBe(resolve(tmpdir()))
    expect(directory).toContain('cubit-dependencies-')
    await rm(directory, { recursive: true, force: true })
  }
})
