import { readWorkItems } from '../../support/readWorkItems.ts'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { PersistenceService } from '../../../src/main/persistence/PersistenceService.ts'
import { ProjectService } from '../../../src/main/projects/ProjectService.ts'
import { emptySkillMethod } from '../../../src/shared/skillMethods.ts'
import type { WorkItemData } from '../../../src/shared/projects.ts'
import type { CodeDependencyEvidence } from '../../../src/main/workItems/codeDependencyReadiness.ts'
import { GitHubStore } from '../../../src/main/integrations/github/GitHubStore.ts'
import { GitHubClient } from '../../../src/main/integrations/github/GitHubClient.ts'
import { GitHubConnection } from '../../../src/main/integrations/github/GitHubConnection.ts'
import { GitHubPrerequisites } from '../../../src/main/integrations/github/GitHubPrerequisites.ts'
import { createWorkItemTimelineEntry } from '../../../src/shared/workItems/workItemTimeline.ts'

const execute = promisify(execFile)

let directory: string
let repository: string
let persistence: PersistenceService
let projects: ProjectService
let projectId: string
/** The Work Item whose delivered code the dependent needs. */
let blockerId: string
let dependentId: string
/** The commit before the prerequisite was delivered, and the one that delivers it. */
let original: string
let prerequisite: string

async function git(...args: string[]): Promise<string> {
  return (await execute('git', args, { cwd: repository, windowsHide: true })).stdout.trim()
}

async function commit(content: string): Promise<string> {
  await writeFile(join(repository, 'code.txt'), content)
  await git('add', '.')
  await git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', content)
  return git('rev-parse', 'HEAD')
}

async function createWorkItem(name: string): Promise<string> {
  const reply = await projects.request({
    action: 'createWorkItem',
    projectId,
    name,
    description: '',
    assistanceMode: true
  })
  expect(reply.ok).toBe(true)
  return (await readWorkItems(projects)).find((item) => item.name === name)!.id
}

async function workItem(id: string): Promise<WorkItemData> {
  return (await projects.request({ action: 'state' })).workItems.find((item) => item.id === id)!
}

async function changeWorkItem(
  id: string,
  change: (item: WorkItemData) => WorkItemData
): Promise<void> {
  const saved = await persistence.update((state) => ({
    ok: true,
    value: {
      ...state,
      workItems: state.workItems.map((item) => (item.id === id ? change(item) : item))
    }
  }))
  expect(saved.ok).toBe(true)
}

function inputBlockedBy(blocker: string): NonNullable<WorkItemData['executionInput']> {
  return {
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
      requirementIds: [randomUUID()],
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
    blockerWorkItemIds: [blocker],
    createdAt: new Date().toISOString()
  }
}

const connectRemote = (): Promise<string> =>
  git('remote', 'add', 'origin', 'https://github.com/owner/repo.git')

async function setDelivery(delivery: 'local' | 'github'): Promise<void> {
  const state = await projects.request({ action: 'state' })
  const previous = state.projects.find((project) => project.id === projectId)?.delivery
  expect(
    (await projects.request({ action: 'edit', projectId, delivery, base: { delivery: previous } }))
      .ok
  ).toBe(true)
}

test('local delivery accepts a completed prerequisite despite a GitHub remote', async () => {
  expect(
    (await projects.request({ action: 'edit', projectId, delivery: 'local', base: {} })).ok
  ).toBe(true)
  await changeWorkItem(blockerId, (item) => ({
    ...item,
    timeline: [
      ...item.timeline,
      createWorkItemTimelineEntry({
        type: 'review_prepared',
        description: 'Prepared',
        payload: { commit: prerequisite, output: '' }
      }),
      createWorkItemTimelineEntry({ type: 'task_completed', description: 'Completed' })
    ]
  }))
  await connectRemote()
  expect(await projects.workspaces.prepare(dependentId)).toContain('dependent')
})

test('a dependent can start without choosing delivery when its completed prerequisite is in the base', async () => {
  await changeWorkItem(blockerId, (item) => ({
    ...item,
    timeline: [
      ...item.timeline,
      createWorkItemTimelineEntry({
        type: 'review_prepared',
        description: 'Prepared',
        payload: { commit: prerequisite, output: '' }
      }),
      createWorkItemTimelineEntry({ type: 'task_completed', description: 'Completed' })
    ]
  }))
  expect(await projects.workspaces.prepare(dependentId)).toContain('dependent')
})

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'cubit-dependencies-'))
  repository = join(directory, 'repo')
  persistence = new PersistenceService(join(directory, 'app'))
  projects = new ProjectService(persistence)
  await execute('git', ['init', repository])
  original = await commit('base')
  const created = await projects.request({
    action: 'create',
    name: 'Project',
    description: '',
    color: 'var(--color-project-1)',
    repositoryLocation: repository
  })
  projectId = created.project!.id
  blockerId = await createWorkItem('Prerequisite')
  dependentId = await createWorkItem('Dependent')
  await changeWorkItem(dependentId, (item) => ({
    ...item,
    executionInput: inputBlockedBy(blockerId)
  }))
  prerequisite = await commit('delivered prerequisite')
  await projects.workspaces.prepare(blockerId)
})

afterEach(async () => {
  expect(resolve(dirname(directory))).toBe(resolve(tmpdir()))
  expect(directory).toContain('cubit-dependencies-')
  await rm(directory, { recursive: true, force: true })
})

test('only a dependent Work Item waits for its unfinished prerequisite', async () => {
  await setDelivery('local')
  await expect(projects.workspaces.prepare(dependentId)).rejects.toThrow('not completed')
  const manualId = await createWorkItem('Manual')
  expect(await projects.workspaces.prepare(manualId)).toContain('manual')
  await connectRemote()
  await setDelivery('github')
  await expect(projects.workspaces.prepare(dependentId)).rejects.toThrow('unavailable')
})

test('GitHub proves delivery only by a merge that is still in the configured target', async () => {
  await connectRemote()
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
    workItems: { [blockerId]: { projectId, repositoryId: 2, number: 3, cached: null } }
  }))
  const pullRequest = {
    number: 3,
    title: 'Prerequisite',
    body: '',
    html_url: 'https://github.com/owner/repo/pull/3',
    state: 'closed',
    draft: false,
    node_id: 'PR_node3',
    merged_at: new Date().toISOString() as string | null,
    merge_commit_sha: prerequisite as string | null,
    head: {
      ref: (await workItem(blockerId)).workspace!.branch,
      sha: prerequisite,
      repo: { id: 2 }
    },
    base: { ref: 'main', repo: { id: 2 } }
  }
  let answer = pullRequest
  let targetCommits = [prerequisite]
  let offline = false
  const client = new GitHubClient(async (args) => {
    if (offline) throw new Error('offline')
    const path = args.at(-1)!
    if (path === '/user')
      return JSON.stringify({ id: 1, login: 'owner', avatar_url: 'https://github.com/avatar' })
    if (path.endsWith('/pulls/3')) return JSON.stringify(answer)
    if (path.includes('/git/ref/')) {
      const [sha] = targetCommits
      if (targetCommits.length > 1) targetCommits = targetCommits.slice(1)
      return JSON.stringify({ object: { sha } })
    }
    return JSON.stringify({
      id: 2,
      name: 'repo',
      owner: { login: 'owner' },
      default_branch: 'main'
    })
  })
  const prerequisites = new GitHubPrerequisites(
    store,
    client,
    new GitHubConnection(store, client, projects),
    persistence
  )
  const evidence = (): Promise<CodeDependencyEvidence> =>
    prerequisites.evidence(projectId, [blockerId])

  expect(await evidence()).toEqual({
    targetCommit: prerequisite,
    mergeCommits: { [blockerId]: prerequisite }
  })
  answer = { ...pullRequest, base: { ref: 'other', repo: { id: 2 } } }
  await expect(evidence()).rejects.toThrow('configured GitHub target')
  answer = { ...pullRequest, merged_at: null }
  await expect(evidence()).rejects.toThrow('must be merged')
  answer = { ...pullRequest, merge_commit_sha: null }
  await expect(evidence()).rejects.toThrow('must be merged')
  answer = pullRequest
  targetCommits = [prerequisite, original]
  await expect(evidence()).rejects.toThrow('changed during verification')
  offline = true
  await expect(evidence()).rejects.toThrow('could not be verified')
})

test('a dependent starts and resumes only on a base that contains the merged prerequisite', async () => {
  await setDelivery('github')
  await connectRemote()
  const evidence: CodeDependencyEvidence = {
    targetCommit: prerequisite,
    mergeCommits: { [blockerId]: prerequisite }
  }
  projects.connect({
    prepareLinkedTasks: async () => {},
    codeDependencyEvidence: async () => evidence
  })
  await git('checkout', '--detach', original)
  await expect(projects.workspaces.prepare(dependentId)).rejects.toThrow('committed base')
  expect((await workItem(dependentId)).workspace).toBeNull()

  await git('checkout', '--detach', prerequisite)
  const workspace = await projects.workspaces.prepare(dependentId)
  expect(await projects.workspaces.directory(dependentId)).toBe(workspace)
  expect((await projects.request({ action: 'deleteWorkItem', workItemId: blockerId })).ok).toBe(
    false
  )

  const resume = (): Promise<unknown> => projects.workspaces.prepareForExecution(dependentId)
  const setBase = (baseCommit: string): Promise<void> =>
    changeWorkItem(dependentId, (item) => ({
      ...item,
      workspace: { ...item.workspace!, baseCommit }
    }))
  await setBase(original)
  await expect(resume()).rejects.toThrow('committed base')
  await setBase(prerequisite)

  evidence.mergeCommits = {}
  await expect(resume()).rejects.toThrow('evidence is missing')
  evidence.mergeCommits = { [blockerId]: prerequisite }
  evidence.targetCommit = original
  await expect(resume()).rejects.toThrow('committed base')
  evidence.targetCommit = prerequisite

  await execute('git', ['reset', '--hard', original], { cwd: workspace })
  await expect(resume()).rejects.toThrow('committed base')
  await execute('git', ['reset', '--hard', prerequisite], { cwd: workspace })
  const provider = jest.fn(async () => evidence)
  projects.connect({ codeDependencyEvidence: provider })
  const now = Date.now()
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now)
  await resume()
  await resume()
  expect(provider).toHaveBeenCalledTimes(1)
  // Reused evidence does not replace the check of the local branch.
  await execute('git', ['reset', '--hard', original], { cwd: workspace })
  await expect(resume()).rejects.toThrow('committed base')
  await execute('git', ['reset', '--hard', prerequisite], { cwd: workspace })
  await resume()
  expect(provider).toHaveBeenCalledTimes(2)
  clock.mockReturnValue(now + 30_000)
  await resume()
  expect(provider).toHaveBeenCalledTimes(3)
  clock.mockRestore()
})

test('a prerequisite completed locally counts by its recorded commit unless GitHub must confirm it', async () => {
  await setDelivery('local')
  await changeWorkItem(blockerId, (item) => ({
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
  }))
  await git('checkout', '--detach', original)
  await expect(projects.workspaces.prepare(dependentId)).rejects.toThrow(
    "prerequisite's recorded commit"
  )
  await git('checkout', '--detach', prerequisite)
  const workspace = await projects.workspaces.prepare(dependentId)
  expect(workspace).toContain('dependent')
  expect(await git('rev-parse', 'HEAD')).toBe(prerequisite)
  projects.connect({ prepareLinkedTasks: async () => {} })

  await execute('git', ['reset', '--hard', original], { cwd: workspace })
  await expect(projects.workspaces.prepareForExecution(dependentId)).rejects.toThrow(
    'recorded base commit'
  )
  await execute('git', ['reset', '--hard', prerequisite], { cwd: workspace })
  await projects.workspaces.prepareForExecution(dependentId)

  await connectRemote()
  await setDelivery('github')
  projects.connect({
    codeDependencyEvidence: async () => {
      throw new Error('Refresh unavailable')
    }
  })
  await expect(projects.workspaces.prepareForExecution(dependentId)).rejects.toThrow(
    'Refresh unavailable'
  )
})
