import { z } from 'zod'
import type {
  GitHubBinding,
  GitHubPullRequest
} from '../../../shared/integrations/github/contracts.ts'
import type { WorkItemData } from '../../../shared/projects.ts'
import {
  createWorkItemTimelineEntry,
  type WorkItemTimelineEntryInput
} from '../../../shared/workItems/workItemTimeline.ts'
import type { PersistedAppState, PersistenceService } from '../../persistence/PersistenceService.ts'
import { SavedState } from '../../persistence/SavedState.ts'
import {
  assertPullRequest,
  remotePullRequestSchema,
  repositoryPath,
  type GitHubClient,
  type RemotePullRequest
} from './GitHubClient.ts'
import type { GitHubConnection } from './GitHubConnection.ts'
import { GitHubError } from './GitHubError.ts'
import type { GitHubDocument, GitHubStore } from './GitHubStore.ts'
import { pullRequestTimelineEntries } from './pullRequestTimeline.ts'
import { projectDelivery } from '../../projects/projectDelivery.ts'
import { getWorkItemLifecycle } from '../../../shared/workItems/workItemLifecycle.ts'

export interface ItemRequest {
  projectId: string
  workItemId: string
}

export interface WorkItemContext {
  item: WorkItemData
  binding: GitHubBinding
  linked: GitHubDocument['workItems'][string] | undefined
  state: PersistedAppState
}

function projectWorkItem(state: PersistedAppState, request: ItemRequest): WorkItemData {
  const item = state.workItems.find(
    ({ id, projectId }) => id === request.workItemId && projectId === request.projectId
  )
  if (!item) throw new GitHubError('Work Item was not found in this Project.')
  return item
}

export function describePullRequest(pr: RemotePullRequest): GitHubPullRequest {
  return {
    number: pr.number,
    title: pr.title,
    body: pr.body ?? '',
    url: pr.html_url,
    state: pr.merged_at ? 'merged' : pr.state,
    draft: pr.draft,
    headBranch: pr.head.ref,
    baseBranch: pr.base.ref,
    headCommit: pr.head.sha,
    mergeState: pr.mergeable_state ?? null,
    autoMerge: Boolean(pr.auto_merge),
    syncedAt: new Date().toISOString()
  }
}

/** Finds the pull request of a Work Item and records what GitHub says about it. */
export class PullRequestLinks {
  private readonly store: GitHubStore
  private readonly client: GitHubClient
  private readonly connection: GitHubConnection
  private readonly saved: SavedState

  constructor(
    store: GitHubStore,
    client: GitHubClient,
    connection: GitHubConnection,
    persistence: PersistenceService
  ) {
    this.store = store
    this.client = client
    this.connection = connection
    this.saved = new SavedState(persistence)
  }

  async workItem(request: ItemRequest): Promise<WorkItemData> {
    return projectWorkItem(await this.saved.state(), request)
  }

  async context(request: ItemRequest): Promise<WorkItemContext> {
    const state = await this.saved.state()
    const item = projectWorkItem(state, request)
    const binding = await this.connection.binding(request.projectId)
    const record = (await this.store.read()).workItems[item.id]
    const linked =
      record?.projectId === item.projectId && record.repositoryId === binding.repositoryId
        ? record
        : undefined
    return { item, binding, linked, state }
  }

  /** The linked pull requests of a connected Project that may still merge, as last seen. */
  async unmerged(
    projectId: string
  ): Promise<{ workItemId: string; number: number; state: string | undefined }[]> {
    const { projects, workItems } = await this.store.read()
    const binding = projects[projectId]
    if (!binding) return []
    return (await this.saved.state()).workItems.flatMap((item) => {
      const link = workItems[item.id]
      return item.projectId === projectId &&
        link?.projectId === projectId &&
        link.repositoryId === binding.repositoryId &&
        link.cached?.state !== 'merged'
        ? [{ workItemId: item.id, number: link.number, state: link.cached?.state }]
        : []
    })
  }

  /** Reads one pull request, which also says whether it can merge. Lists leave that out. */
  async read(binding: GitHubBinding, branch: string, number: number): Promise<RemotePullRequest> {
    const pr = await this.client.api(
      `${repositoryPath(binding)}/pulls/${number}`,
      remotePullRequestSchema
    )
    assertPullRequest(pr, binding, branch)
    return pr
  }

  async find(binding: GitHubBinding, branch: string): Promise<RemotePullRequest | null> {
    const query = new URLSearchParams({
      state: 'all',
      head: `${binding.owner}:${branch}`,
      per_page: '100',
      sort: 'created',
      direction: 'desc'
    })
    const prs = await this.client.api(
      `${repositoryPath(binding)}/pulls?${query}`,
      z.array(remotePullRequestSchema)
    )
    return (
      prs.find(
        (pr) =>
          pr.head.ref === branch &&
          pr.head.repo?.id === binding.repositoryId &&
          pr.base.repo.id === binding.repositoryId
      ) ?? null
    )
  }

  async save(
    request: ItemRequest,
    binding: GitHubBinding,
    pr: RemotePullRequest,
    evidence: Pick<GitHubPullRequest, 'openedWithoutReview' | 'autoMergeRefusal'> = {}
  ): Promise<GitHubPullRequest> {
    let cached = describePullRequest(pr)
    await this.record(request, (item, state) => {
      const delivery = projectDelivery(state.projects.find(({ id }) => id === request.projectId)!)
      const entries = pullRequestTimelineEntries(item.timeline, binding.repositoryId, cached)
      if (delivery !== 'github') return entries.filter(({ type }) => type !== 'task_completed')
      if (
        cached.state === 'merged' &&
        getWorkItemLifecycle(item.timeline, item.implementationRuns) !== 'completed' &&
        !entries.some(({ type }) => type === 'task_completed')
      )
        entries.push({
          type: 'task_completed',
          description: 'Task completed after pull request merge.'
        })
      return entries
    })
    await this.store.update((state) => {
      const previous = state.workItems[request.workItemId]
      const prior =
        previous?.repositoryId === binding.repositoryId && previous.number === pr.number
          ? previous.cached
          : undefined
      // A merge is final, so a later answer that says otherwise is out of date.
      if (prior?.state === 'merged' && cached.state !== 'merged') cached = prior
      else {
        const skipped = evidence.openedWithoutReview ?? prior?.openedWithoutReview
        if (skipped) cached.openedWithoutReview = skipped
        const unchanged =
          prior?.headCommit === cached.headCommit && prior.baseBranch === cached.baseBranch
        const refusal =
          evidence.autoMergeRefusal ?? (unchanged ? prior.autoMergeRefusal : undefined)
        if (refusal && cached.state === 'open' && !cached.autoMerge)
          cached.autoMergeRefusal = refusal
      }
      return {
        ...state,
        workItems: {
          ...state.workItems,
          [request.workItemId]: {
            projectId: request.projectId,
            repositoryId: binding.repositoryId,
            number: pr.number,
            cached
          }
        }
      }
    })
    return cached
  }

  async record(
    request: ItemRequest,
    entries: (item: WorkItemData, state: PersistedAppState) => WorkItemTimelineEntryInput[]
  ): Promise<void> {
    await this.saved.update((state) => {
      const item = projectWorkItem(state, request)
      const added = entries(item, state).map((entry) => createWorkItemTimelineEntry(entry))
      if (!added.length) return state
      return {
        ...state,
        workItems: state.workItems.map((current) =>
          current.id === item.id
            ? { ...current, timeline: [...current.timeline, ...added] }
            : current
        )
      }
    })
  }
}
