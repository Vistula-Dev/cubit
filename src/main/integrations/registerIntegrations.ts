import { suggestStage, type StageLookup } from './taskSources/suggestStage.ts'
import type { AppServices } from '../AppServices.ts'
import { randomUUID } from 'node:crypto'
import { safeStorage } from 'electron'
import {
  githubRequestSchema,
  type GitHubReply
} from '../../shared/integrations/github/contracts.ts'
import type { WorkItemData } from '../../shared/projects.ts'
import type { ProjectHooks } from '../projects/ProjectService.ts'
import { UserFacingError } from '../UserFacingError.ts'
import { ClickUpClient } from './clickup/ClickUpClient.ts'
import { ClickUpCredentials } from './clickup/ClickUpCredentials.ts'
import { ClickUpService } from './clickup/ClickUpService.ts'
import { generatePullRequestSummaries } from './github/generatePullRequestSummaries.ts'
import type {
  PullRequestSummaries,
  PullRequestSummaryInput
} from './github/pullRequestDescription.ts'
import { BranchPushes } from './github/BranchPushes.ts'
import { GitHubBranchPublication } from './github/GitHubBranchPublication.ts'
import { GitHubClient } from './github/GitHubClient.ts'
import { GitHubConnection } from './github/GitHubConnection.ts'
import { GitHubIssuesService } from './github/GitHubIssuesService.ts'
import { GitHubMerging } from './github/GitHubMerging.ts'
import { GitHubPrerequisites } from './github/GitHubPrerequisites.ts'
import { GitHubPullRequests } from './github/GitHubPullRequests.ts'
import { GitHubService } from './github/GitHubService.ts'
import { GitHubStore } from './github/GitHubStore.ts'
import { GitHubWorkspace } from './github/GitHubWorkspace.ts'
import { PullRequestLinks } from './github/PullRequestLinks.ts'
import { PullRequestRequirements } from './github/PullRequestRequirements.ts'

export interface Integrations {
  projectHooks: Pick<
    ProjectHooks,
    'workspaceCreated' | 'prepareLinkedTasks' | 'codeDependencyEvidence'
  >
  hasPullRequestConflict: (item: WorkItemData) => Promise<boolean>
  verifyPullRequestConnection: (projectId: string) => Promise<void>
  close: () => Promise<void>
}

/** The cached pull request of a Work Item, if it still belongs to its Project and branch. */
async function linkedPullRequest(store: GitHubStore, item: WorkItemData): Promise<string | null> {
  const { workItems, projects } = await store.read()
  const linked = workItems[item.id]
  return linked?.projectId === item.projectId &&
    linked.repositoryId === projects[item.projectId]?.repositoryId &&
    linked.cached?.headBranch === item.workspace?.branch
    ? (linked.cached?.url ?? null)
    : null
}

/** Whether the Work Item's cached open pull request currently has merge conflicts. */
async function hasPullRequestConflict(store: GitHubStore, item: WorkItemData): Promise<boolean> {
  try {
    const { workItems, projects } = await store.read()
    const linked = workItems[item.id]
    return (
      linked?.projectId === item.projectId &&
      linked.repositoryId === projects[item.projectId]?.repositoryId &&
      linked.cached?.headBranch === item.workspace?.branch &&
      linked.cached?.state === 'open' &&
      linked.cached?.mergeState === 'dirty'
    )
  } catch {
    return false
  }
}

export function registerIntegrations({
  ipc,
  directory,
  projects,
  persistence,
  settings,
  providers,
  runs,
  activeWork,
  operations
}: AppServices): Integrations {
  const store = new GitHubStore(directory)
  const client = new GitHubClient()
  const connection = new GitHubConnection(store, client, projects)
  const prerequisites = new GitHubPrerequisites(store, client, connection, persistence)
  const workspace = new GitHubWorkspace()
  const summarize = async (
    input: PullRequestSummaryInput,
    workItemId: string
  ): Promise<PullRequestSummaries> => {
    const target =
      settings.snapshot().settings['git.pullRequestSummaryTarget'] ??
      input.target ??
      providers.defaultConversationTarget()
    const reservation = randomUUID()
    runs.claim(reservation)
    runs.describe(reservation, () => ({
      activity: 'describing',
      waiting: false,
      projectId: input.projectId,
      workItemId,
      ideaId: null,
      conversationId: null,
      providerId: target?.providerId ?? null,
      sessionId: null
    }))
    try {
      return await generatePullRequestSummaries(
        { ...input, target },
        await projects.executionDirectory(input.projectId),
        (target, signal) => providers.connectConversation(target, signal)
      )
    } finally {
      runs.release(reservation)
    }
  }
  const githubChanged = (): void => {
    ipc.broadcast('integrations:github-changed')
    // Pushes to a replaced repository are not shown.
    pushes.announce()
  }
  const pushes: BranchPushes = new BranchPushes(
    store,
    client,
    connection,
    projects,
    persistence,
    operations,
    {
      workspace,
      validate: (push) => pullRequests.validateApproval(push, push.approval),
      changed: (list) => ipc.broadcast('integrations:github-pushes', list),
      activeWorkChanged: () => activeWork.changed(),
      ended: githubChanged
    }
  )
  activeWork.addSource(() => pushes.activeWork())
  const publication = new GitHubBranchPublication(
    store,
    client,
    connection,
    projects,
    persistence,
    {
      workspace,
      pushes,
      autoPublishEnabled: () => settings.snapshot().settings['github.autoPublishBranches']
    }
  )
  const links = new PullRequestLinks(store, client, connection, persistence)
  const removeCredits = (): boolean => settings.snapshot().settings['git.removeAgentCredits']
  const merging = new GitHubMerging(client, connection, links, removeCredits)
  const requirements = new PullRequestRequirements(client)
  const pullRequests = new GitHubPullRequests(
    store,
    client,
    connection,
    links,
    merging,
    requirements,
    projects,
    {
      workspace,
      pushes,
      runActive: () => runs.active,
      pullRequestTarget: () => settings.snapshot().settings['github.pullRequestTarget'],
      removeCredits,
      summarize
    }
  )
  const github = new GitHubService(
    client,
    connection,
    pullRequests,
    merging,
    githubChanged,
    (id) => persistence.cachedState()?.projects.find((project) => project.id === id)?.name
  )
  const answerGitHub = async (input: unknown): Promise<GitHubReply> => {
    const { data: request } = githubRequestSchema.safeParse(input)
    if (!request) return { ok: false, error: 'Invalid GitHub integration request.' }
    if (request.action === 'pushes') return { ok: true, pushes: await pushes.snapshot() }
    return request.action === 'branchStatus' ? publication.reply(request) : github.request(request)
  }
  const trackersChanged = (): void => {
    ipc.broadcast('integrations:clickup-changed')
    ipc.broadcast('integrations:github-issues-changed')
  }
  const credentials = new ClickUpCredentials(directory, safeStorage)
  const stageLookup: StageLookup = (projectId, task) =>
    suggestStage(task, () => connection.verifiedBinding(projectId), client)
  const clickup = new ClickUpService(
    persistence,
    credentials,
    new ClickUpClient(() => credentials.token()),
    trackersChanged,
    (item) => linkedPullRequest(store, item),
    stageLookup
  )
  const issues = new GitHubIssuesService(
    persistence,
    client,
    trackersChanged,
    undefined,
    stageLookup
  )

  ipc.handle('integrations:clickup', (input) => clickup.request(input))
  ipc.handle('integrations:github-issues', (input) => issues.request(input))
  ipc.handle('integrations:github', answerGitHub)
  return {
    projectHooks: {
      workspaceCreated: (workItemId) => publication.workspaceCreated(workItemId),
      prepareLinkedTasks: async (workItemId) => {
        await clickup.prepareTaskForExecution(workItemId)
        await issues.prepareTaskForExecution(workItemId)
      },
      codeDependencyEvidence: (projectId, blockers) => prerequisites.evidence(projectId, blockers)
    },
    hasPullRequestConflict: (item) => hasPullRequestConflict(store, item),
    verifyPullRequestConnection: async (projectId) => {
      const reply = await connection.project(projectId)
      if (!reply.ok) throw new UserFacingError(reply.error)
      const { binding, remotes } = reply
      if (
        !binding ||
        !remotes.some(
          (remote) =>
            remote.name === binding.remote &&
            remote.owner.toLowerCase() === binding.owner.toLowerCase() &&
            remote.repository.toLowerCase() === binding.repository.toLowerCase()
        )
      )
        throw new UserFacingError('Connect this Project to GitHub in Project settings.')
      await connection.writableBinding(projectId)
    },
    close: async () => {
      await clickup.close()
      await issues.close()
    }
  }
}
