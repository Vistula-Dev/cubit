import { z } from 'zod'
import type { PersistenceService } from '../../persistence/PersistenceService.ts'
import { SavedState } from '../../persistence/SavedState.ts'
import { userMessage } from '../../UserFacingError.ts'
import type { CodeDependencyEvidence } from '../../workItems/codeDependencyReadiness.ts'
import {
  assertPullRequest,
  remotePullRequestSchema,
  repositoryPath,
  type GitHubClient
} from './GitHubClient.ts'
import type { GitHubConnection } from './GitHubConnection.ts'
import { GitHubError } from './GitHubError.ts'
import type { GitHubStore } from './GitHubStore.ts'

/** Proves that the prerequisites of a Work Item were merged on GitHub. */
export class GitHubPrerequisites {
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

  async evidence(projectId: string, blockerWorkItemIds: string[]): Promise<CodeDependencyEvidence> {
    try {
      const binding = await this.connection.verifiedBinding(projectId)
      const targetPath = `${repositoryPath(binding)}/git/ref/heads/${encodeURIComponent(binding.baseBranch)}`
      const targetSchema = z.object({
        object: z.object({ sha: z.string().regex(/^[a-f0-9]{40,64}$/i) })
      })
      const target = await this.client.api(targetPath, targetSchema)
      const { workItems } = await this.saved.state()
      const stored = await this.store.read()
      const mergeCommits: Record<string, string> = {}
      for (const id of blockerWorkItemIds) {
        const blocker = workItems.find((item) => item.id === id && item.projectId === projectId)
        const linked = stored.workItems[id]
        if (
          !blocker?.workspace ||
          !linked ||
          linked.projectId !== projectId ||
          linked.repositoryId !== binding.repositoryId
        )
          throw new GitHubError(
            'A prerequisite has no linked delivery in this GitHub repository. Deliver and link its pull request, then retry.'
          )
        const pr = await this.client.api(
          `${repositoryPath(binding)}/pulls/${linked.number}`,
          remotePullRequestSchema.extend({ merge_commit_sha: z.string().nullable() })
        )
        assertPullRequest(pr, binding, blocker.workspace.branch)
        if (!pr.merged_at || pr.base.ref !== binding.baseBranch || !pr.merge_commit_sha)
          throw new GitHubError(
            'A prerequisite must be merged into the configured GitHub target branch before implementation. Refresh and retry after delivery.'
          )
        mergeCommits[id] = pr.merge_commit_sha
      }
      const refreshed = await this.client.api(targetPath, targetSchema)
      if (
        refreshed.object.sha !== target.object.sha ||
        (await this.client.account()).id !== binding.accountId ||
        JSON.stringify((await this.store.read()).projects[projectId]) !== JSON.stringify(binding)
      )
        throw new GitHubError(
          'GitHub prerequisite evidence changed during verification. Refresh and retry.'
        )
      return { targetCommit: target.object.sha, mergeCommits }
    } catch (error) {
      if (error instanceof GitHubError) throw error
      throw new GitHubError(
        userMessage(
          error,
          'Prerequisite delivery could not be verified. Refresh GitHub and retry.'
        ),
        'failed',
        { cause: error }
      )
    }
  }
}
