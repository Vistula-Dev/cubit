import { defaultSettings } from '../../../../src/shared/settings'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import type { PullRequestSummaries } from '../../../../src/main/integrations/github/pullRequestDescription'
import { BranchPushes } from '../../../../src/main/integrations/github/BranchPushes'
import { GitHubClient } from '../../../../src/main/integrations/github/GitHubClient'
import { GitHubConnection } from '../../../../src/main/integrations/github/GitHubConnection'
import { GitHubError } from '../../../../src/main/integrations/github/GitHubError'
import { GitHubMerging } from '../../../../src/main/integrations/github/GitHubMerging'
import {
  GitHubPullRequests,
  type PullRequestOptions
} from '../../../../src/main/integrations/github/GitHubPullRequests'
import { GitHubService } from '../../../../src/main/integrations/github/GitHubService'
import { GitHubStore } from '../../../../src/main/integrations/github/GitHubStore'
import { GitHubWorkspace } from '../../../../src/main/integrations/github/GitHubWorkspace.ts'
import { PullRequestLinks } from '../../../../src/main/integrations/github/PullRequestLinks'
import { PullRequestProblems } from '../../../../src/main/integrations/github/pullRequestProblems'
import { PullRequestRequirements } from '../../../../src/main/integrations/github/PullRequestRequirements'
import { OperationReceipts } from '../../../../src/main/operations/OperationReceipts'
import { PersistenceService } from '../../../../src/main/persistence/PersistenceService'
import { ProjectService } from '../../../../src/main/projects/ProjectService'
import { conversationRecordSchema } from '../../../../src/shared/conversations'
import { runSchema } from '../../../../src/shared/workItems/runs'
import { createWorkItemTimelineEntry } from '../../../../src/shared/workItems/workItemTimeline'
import { readWorkItems } from '../../../support/readWorkItems.ts'

const execute = promisify(execFile)

let templateRepositoryPromise: Promise<string> | undefined

function getTemplateGitHubRepository(): Promise<string> {
  if (!templateRepositoryPromise) {
    templateRepositoryPromise = (async () => {
      const repository = await mkdtemp(join(tmpdir(), 'cubit-gh-repo-template-'))
      process.once('exit', () => {
        try {
          rmSync(repository, { recursive: true, force: true })
        } catch {
          // Best-effort temp cleanup at process exit.
        }
      })
      const runGit = async (...args: string[]): Promise<void> => {
        await execute('git', args, { cwd: repository, windowsHide: true })
      }
      await execute('git', ['init', '-b', 'main', repository], { windowsHide: true })
      await writeFile(join(repository, 'example.txt'), 'base')
      await runGit('add', '.')
      await runGit(
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.com',
        'commit',
        '-m',
        'base'
      )
      await runGit('remote', 'add', 'origin', 'git@github.com:octocat/repo.git')
      return repository
    })()
  }
  return templateRepositoryPromise
}

export const githubAccount = {
  id: 1,
  login: 'octocat',
  avatarUrl: 'https://avatars.githubusercontent.com/u/1'
}

type ServiceOptions = Omit<PullRequestOptions, 'pushes'>

export interface GitHubTestContext {
  directory: () => string
  summarize: jest.Mock<Promise<PullRequestSummaries>, [unknown]>
  options: ServiceOptions
  fixture: (defaultBranch?: string) => Promise<GitHubFixture>
}

export interface GitHubFixture {
  service: GitHubService
  client: GitHubClient
  store: GitHubStore
  persistence: PersistenceService
  receipts: OperationReceipts
  projects: ProjectService
  projectId: string
  workItemId: string
  cwd: string
  head: string
  git: (cwd: string, ...args: string[]) => Promise<string>
  push: jest.SpyInstance
  setPr: (value: Record<string, unknown>) => void
  remotePr: () => Record<string, unknown>
  setRequirements: (value: Record<string, unknown> | Error | null) => void
  failRead: () => void
  timeoutCreation: () => void
  postCount: () => number
  switchAccount: (id: number) => void
  setRepository: (flags: Record<string, unknown>) => void
  /** Makes GitHub refuse auto-merge, as it does for a pull request that can already merge. */
  refuseAutoMerge: () => void
  writes: { path: string; method: string; body: Record<string, unknown> }[]
  /** What GitHub answers for a path: a value as JSON, a text as it is, or an error. */
  answers: Map<string, unknown>
}

export function createGitHubService(
  parts: Pick<GitHubFixture, 'store' | 'client' | 'projects' | 'persistence' | 'receipts'>,
  pullRequestOptions: ServiceOptions,
  changed?: () => void
): GitHubService {
  const { store, client, projects, persistence, receipts } = parts
  const connection = new GitHubConnection(store, client, projects)
  const links = new PullRequestLinks(store, client, connection, persistence)
  const merging = new GitHubMerging(client, connection, links, pullRequestOptions.removeCredits)
  const requirements = new PullRequestRequirements(client)
  const pushes: BranchPushes = new BranchPushes(
    store,
    client,
    connection,
    projects,
    persistence,
    receipts,
    {
      workspace: pullRequestOptions.workspace,
      validate: (push) => pullRequests.validateApproval(push, push.approval),
      changed: () => {},
      activeWorkChanged: () => {},
      ended: () => {}
    }
  )
  const pullRequests = new GitHubPullRequests(
    store,
    client,
    connection,
    links,
    merging,
    requirements,
    projects,
    { ...pullRequestOptions, pushes }
  )
  return new GitHubService(
    client,
    connection,
    pullRequests,
    merging,
    new PullRequestProblems(client, links, projects, pullRequestOptions.workspace),
    changed,
    (id) => persistence.cachedState()?.projects.find((project) => project.id === id)?.name
  )
}

export function createGitHubTestContext(): GitHubTestContext {
  const summarize = jest.fn(async (): Promise<PullRequestSummaries> => ({
    implementation: 'Implemented the requested feature.',
    review: 'Reviewed compliance and fulfillment.'
  }))
  const options: ServiceOptions = {
    workspace: new GitHubWorkspace(),
    runActive: () => false,
    preferences: () => defaultSettings,
    removeCredits: () => true,
    summarize
  }
  let directory = ''

  beforeEach(async () => {
    summarize.mockClear()
    directory = await mkdtemp(join(tmpdir(), 'cubit-github-'))
  })

  afterEach(async () => {
    jest.restoreAllMocks()
    expect(resolve(dirname(directory))).toBe(resolve(tmpdir()))
    expect(directory).toContain('cubit-github-')
    await rm(directory, { recursive: true, force: true, maxRetries: 3 })
  })

  const fixture = async (defaultBranch = 'main'): Promise<GitHubFixture> => {
    const repository = join(directory, 'repository')
    await cp(await getTemplateGitHubRepository(), repository, { recursive: true })
    const git = async (cwd: string, ...args: string[]): Promise<string> =>
      (await execute('git', args, { cwd, windowsHide: true })).stdout.trim()
    const persistence = new PersistenceService(join(directory, 'app'))
    const projects = new ProjectService(persistence)
    const created = await projects.request({
      action: 'create',
      name: 'Project',
      description: '',
      color: 'var(--color-project-1)',
      repositoryLocation: repository
    })
    if (!created.ok || !created.project) throw new Error('Fixture project failed')
    const projectId = created.project.id
    const delivery = await projects.request({
      action: 'edit',
      projectId,
      delivery: 'github',
      base: {}
    })
    if (!delivery.ok) throw new Error(delivery.error)
    const result = await projects.request({
      action: 'createWorkItem',
      projectId,
      name: 'Feature',
      description: 'Do the work',
      assistanceMode: true
    })
    if (!result.ok) throw new Error('Fixture work item failed')
    const workItemId = (await readWorkItems(projects))[0].id
    const cwd = await projects.workspaces.prepare(workItemId)
    await writeFile(join(cwd, 'example.txt'), 'implemented')
    await git(cwd, 'add', '.')
    await git(
      cwd,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      'commit',
      '-m',
      'implementation'
    )
    const head = await git(cwd, 'rev-parse', 'HEAD')
    const reviewId = randomUUID()
    const turnId = randomUUID()
    const now = new Date().toISOString()
    const reviewRun = runSchema.parse({
      id: reviewId,
      profile: {
        target: { providerId: 'codex', modelId: 'test', effort: null },
        accessScope: 'workspace-write',
        interactionMode: 'autonomous'
      },
      status: 'completed',
      startedAt: now,
      finishedAt: now,
      turnId,
      stageResult: { content: 'Reviewed', changedFiles: ['example.txt'], acceptedAt: now }
    })
    const reviewConversation = conversationRecordSchema.parse({
      id: randomUUID(),
      projectId,
      workItemId,
      purpose: 'review',
      title: 'Review',
      titleIsCustom: true,
      turns: [
        {
          id: turnId,
          runId: reviewId,
          status: 'completed',
          error: null,
          messages: [],
          createdAt: now,
          updatedAt: now
        }
      ],
      selectedTurnId: turnId,
      status: 'completed',
      error: null,
      createdAt: now,
      updatedAt: now,
      provider: { threadId: null, turnId: null }
    })
    await persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        conversations: [reviewConversation],
        workItems: state.workItems.map((item) => ({
          ...item,
          reviewRuns: [reviewRun],
          timeline: [
            ...item.timeline,
            createWorkItemTimelineEntry({
              type: 'implementation_accepted',
              description: 'Accepted',
              payload: { commit: head, message: 'implementation', output: 'Feature implemented' }
            }),
            createWorkItemTimelineEntry(
              {
                type: 'review_prepared',
                agentRunId: reviewId,
                description: 'Reviewed',
                payload: { commit: head, output: 'Reviewed' }
              },
              now
            )
          ]
        }))
      }
    }))
    const store = new GitHubStore(join(directory, 'app'))
    let currentAccount = githubAccount
    let pr: Record<string, unknown> | null = null
    let requirementsAnswer: Record<string, unknown> | Error | null | undefined = undefined
    let postCount = 0
    let failRead = false
    let timeoutCreation = false
    let repositoryFlags: Record<string, unknown> = {}
    let refuseAutoMerge = false
    const writes: GitHubFixture['writes'] = []
    const answers: GitHubFixture['answers'] = new Map()
    const remotePr = (): Record<string, unknown> => ({
      number: 42,
      node_id: 'PR_node42',
      title: 'Feature',
      body: 'Description',
      html_url: 'https://github.com/octocat/repo/pull/42',
      state: 'open',
      draft: true,
      merged_at: null,
      head: { ref: 'cubit/feature', sha: head, repo: { id: 5 } },
      base: { ref: 'main', repo: { id: 5 } }
    })
    const graphql = (query: string): unknown => {
      if (query.includes('statusCheckRollup')) {
        if (requirementsAnswer instanceof Error) throw requirementsAnswer
        if (requirementsAnswer === null) return { data: { repository: { pullRequest: null } } }
        if (requirementsAnswer !== undefined) {
          return 'data' in requirementsAnswer || 'errors' in requirementsAnswer
            ? requirementsAnswer
            : { data: { repository: { pullRequest: requirementsAnswer } } }
        }
        return {
          data: {
            repository: {
              pullRequest: {
                isDraft: Boolean(pr?.draft),
                mergeable: pr?.mergeable_state === 'dirty' ? 'CONFLICTING' : 'MERGEABLE',
                mergeStateStatus: pr?.mergeable_state
                  ? String(pr.mergeable_state).toUpperCase()
                  : 'CLEAN',
                reviewDecision: null,
                checksUrl: pr?.html_url ? `${String(pr.html_url)}/checks` : null,
                baseRef: { refUpdateRule: null, rules: { nodes: [] } },
                latestOpinionatedReviews: { nodes: [] },
                statusCheckRollup: null
              }
            }
          }
        }
      }
      const numbers = [...query.matchAll(/pullRequest\(number: (\d+)\)/g)].map(
        ([, number]) => number
      )
      if (numbers.length) {
        const state = pr?.merged_at ? 'MERGED' : String(pr?.state).toUpperCase()
        return {
          data: {
            repository: Object.fromEntries(
              numbers.map((number) => [`pr${number}`, { number: Number(number), state }])
            )
          }
        }
      }
      if (query.includes('viewerMergeBodyText'))
        return {
          data: {
            repository: {
              pullRequest: {
                viewerMergeHeadlineText: 'Feature (#42)',
                viewerMergeBodyText:
                  '* implementation\n\nCo-authored-by: Alice <alice@example.com>\nCo-authored-by: Claude <noreply@anthropic.com>'
              }
            }
          }
        }
      const enable = query.includes('enablePullRequestAutoMerge')
      if (enable && refuseAutoMerge) throw new GitHubError('Pull request is in clean status')
      pr = { ...pr, auto_merge: enable ? { merge_method: 'squash' } : null }
      return { data: {} }
    }
    const fetcher = jest.fn(async (args: string[], input?: string): Promise<string> => {
      if (args[0] !== 'api') return ''
      if (args[4] !== 'GET') {
        const body = JSON.parse(input ?? '{}')
        writes.push({ path: args[5], method: args[4], body })
        if (args[5] === 'graphql') return JSON.stringify(graphql(body.query))
        if (args[5].endsWith('/pulls/42/merge')) {
          pr = { ...pr, state: 'closed', merged_at: new Date().toISOString() }
          return JSON.stringify({ merged: true })
        }
      }
      const path = new URL(args[5], 'https://api.github.com').pathname
      if (path === '/user')
        return JSON.stringify({
          id: currentAccount.id,
          login: currentAccount.login,
          avatar_url: currentAccount.avatarUrl
        })
      if (failRead) throw new GitHubError('GitHub request failed')
      const answer = answers.get(path)
      if (answer instanceof Error) throw answer
      if (answer !== undefined) return typeof answer === 'string' ? answer : JSON.stringify(answer)
      let response: unknown
      if (path.endsWith('/pulls') && args[4] === 'POST') {
        postCount++
        pr = remotePr()
        if (timeoutCreation) throw new Error('network timeout after successful creation')
        response = pr
      } else if (path.endsWith('/pulls'))
        response = args.includes('--slurp') ? [pr ? [pr] : []] : pr ? [pr] : []
      else if (path.endsWith('/pulls/42')) response = pr
      else if (path.includes('/git/ref/heads/')) response = { object: { sha: head } }
      else if (path.endsWith('/branches'))
        response = [[{ name: defaultBranch }], [{ name: 'release/next' }]]
      else if (path.includes('/branches/')) response = { name: 'main' }
      else
        response = {
          id: 5,
          name: 'repo',
          owner: { login: 'octocat' },
          default_branch: defaultBranch,
          permissions: { push: true },
          ...repositoryFlags
        }
      return JSON.stringify(response)
    })
    const workspace = new GitHubWorkspace()
    const push = jest.spyOn(workspace, 'push').mockResolvedValue()
    // GitHub shows the commit once a push succeeded.
    jest.spyOn(workspace, 'remoteHead').mockImplementation(async () => {
      const pushed: Promise<void> | undefined = push.mock.results.at(-1)?.value
      return pushed
        ? pushed.then(
            () => head,
            () => null
          )
        : null
    })
    const client = new GitHubClient(fetcher)
    const receipts = new OperationReceipts(join(directory, 'app'))
    const service = createGitHubService(
      { store, client, projects, persistence, receipts },
      { ...options, workspace }
    )
    const binding = await service.request({
      action: 'bind',
      projectId,
      remote: 'origin',
      baseBranch: 'main',
      mergeMethod: 'squash',
      autoMerge: false
    })
    expect(binding.ok).toBe(true)
    return {
      service,
      client,
      store,
      persistence,
      receipts,
      projects,
      projectId,
      workItemId,
      cwd,
      git,
      head,
      push,
      setPr: (value: Record<string, unknown>) => {
        pr = value
      },
      remotePr,
      setRequirements: (value: Record<string, unknown> | Error | null) => {
        requirementsAnswer = value
      },
      failRead: () => {
        failRead = true
      },
      timeoutCreation: () => {
        timeoutCreation = true
      },
      postCount: () => postCount,
      switchAccount: (id) => {
        currentAccount = { ...githubAccount, id }
      },
      setRepository: (flags) => {
        repositoryFlags = flags
      },
      refuseAutoMerge: () => {
        refuseAutoMerge = true
      },
      writes,
      answers
    }
  }

  return {
    directory: () => directory,
    summarize,
    options,
    fixture
  }
}
