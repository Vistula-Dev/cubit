import { randomUUID } from 'node:crypto'
import { safeStorage } from 'electron'
import { requestedAction } from '../../shared/actionReply.ts'
import { clickUpReplySchema } from '../../shared/integrations/clickup/contracts.ts'
import { githubIssuesReplySchema } from '../../shared/integrations/github/issues.ts'
import {
  githubReplySchema,
  githubRequestSchema,
  type GitHubReply
} from '../../shared/integrations/github/contracts.ts'
import type { WorkItemData } from '../../shared/projects.ts'
import type { PersistenceService } from '../persistence/PersistenceService.ts'
import type { ProjectHooks, ProjectService } from '../projects/ProjectService.ts'
import type { ProviderManager } from '../providers/ProviderManager.ts'
import type { SettingsStore } from '../settings/SettingsStore.ts'
import type { AgentRunSlot } from '../AgentRunSlot.ts'
import type { TrustedIpc } from '../TrustedIpc.ts'
import { ClickUpClient } from './clickup/ClickUpClient.ts'
import { ClickUpCredentials } from './clickup/ClickUpCredentials.ts'
import { ClickUpService } from './clickup/ClickUpService.ts'
import { generatePullRequestSummaries } from './github/generatePullRequestSummaries.ts'
import type {
  PullRequestSummaries,
  PullRequestSummaryInput
} from './github/pullRequestDescription.ts'
import { GitHubBranchPublication } from './github/GitHubBranchPublication.ts'
import { GitHubClient } from './github/GitHubClient.ts'
import { GitHubConnection } from './github/GitHubConnection.ts'
import { GitHubIssuesService } from './github/GitHubIssuesService.ts'
import { GitHubPrerequisites } from './github/GitHubPrerequisites.ts'
import { GitHubPullRequests } from './github/GitHubPullRequests.ts'
import { GitHubService } from './github/GitHubService.ts'
import { GitHubStore } from './github/GitHubStore.ts'
import { GitHubWorkspace } from './github/GitHubWorkspace.ts'

export interface Integrations {
  projectHooks: Pick<
    ProjectHooks,
    'workspaceCreated' | 'prepareLinkedTasks' | 'codeDependencyEvidence'
  >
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

export function registerIntegrations(
  ipc: TrustedIpc,
  directory: string,
  projects: ProjectService,
  persistence: PersistenceService,
  settings: SettingsStore,
  providers: ProviderManager,
  runs: AgentRunSlot
): Integrations {
  const store = new GitHubStore(directory)
  const client = new GitHubClient()
  const connection = new GitHubConnection(store, client, projects)
  const prerequisites = new GitHubPrerequisites(store, client, connection, persistence)
  const workspace = new GitHubWorkspace()
  const summarize = async (input: PullRequestSummaryInput): Promise<PullRequestSummaries> => {
    const reservation = randomUUID()
    runs.claim(reservation)
    try {
      return await generatePullRequestSummaries(
        {
          ...input,
          target:
            settings.snapshot().settings['git.pullRequestSummaryTarget'] ??
            input.target ??
            providers.defaultConversationTarget()
        },
        await projects.executionDirectory(input.projectId),
        (target, signal) => providers.connectConversation(target, signal)
      )
    } finally {
      runs.release(reservation)
    }
  }
  const githubChanged = (): void => ipc.broadcast('integrations:github-changed')
  const publication = new GitHubBranchPublication(
    store,
    client,
    connection,
    projects,
    persistence,
    workspace,
    () => settings.snapshot().settings['github.autoPublishBranches'],
    githubChanged
  )
  const pullRequests = new GitHubPullRequests(store, client, connection, projects, persistence, {
    workspace,
    runActive: () => runs.active,
    pullRequestTarget: () => settings.snapshot().settings['github.pullRequestTarget'],
    summarize
  })
  const github = new GitHubService(client, connection, pullRequests, githubChanged)
  const answerGitHub = async (input: unknown): Promise<GitHubReply> => {
    const { data: request } = githubRequestSchema.safeParse(input)
    if (!request) return { ok: false, error: 'Invalid GitHub integration request.' }
    return request.action === 'branchStatus' || request.action === 'publishBranch'
      ? publication.request(request)
      : github.request(request)
  }
  const trackersChanged = (): void => {
    ipc.broadcast('integrations:clickup-changed')
    ipc.broadcast('integrations:github-issues-changed')
  }
  const credentials = new ClickUpCredentials(directory, safeStorage)
  const clickup = new ClickUpService(
    persistence,
    credentials,
    new ClickUpClient(() => credentials.token()),
    trackersChanged,
    (item) => linkedPullRequest(store, item)
  )
  const issues = new GitHubIssuesService(persistence, client, trackersChanged)

  ipc.handle('integrations:clickup', async (input) =>
    clickUpReplySchema(requestedAction(input)).parse(await clickup.request(input))
  )
  ipc.handle('integrations:github-issues', async (input) =>
    githubIssuesReplySchema(requestedAction(input)).parse(await issues.request(input))
  )
  ipc.handle('integrations:github', async (input) =>
    githubReplySchema(requestedAction(input)).parse(await answerGitHub(input))
  )
  return {
    projectHooks: {
      workspaceCreated: (workItemId) => publication.workspaceCreated(workItemId),
      prepareLinkedTasks: async (workItemId) => {
        await clickup.prepareTaskForExecution(workItemId)
        await issues.prepareTaskForExecution(workItemId)
      },
      codeDependencyEvidence: (projectId, blockers) => prerequisites.evidence(projectId, blockers)
    },
    close: async () => {
      await clickup.close()
      await issues.close()
    }
  }
}
