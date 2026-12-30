import type { StageLookup } from '../taskSources/suggestStage.ts'
import type { z } from 'zod'
import { answerRequest } from '../../answerRequest.ts'
import { UserFacingError } from '../../UserFacingError.ts'
import {
  githubIssuesRequestSchema,
  type GitHubIssuesReply,
  type GitHubIssuesRequest,
  type IssueRemote
} from '../../../shared/integrations/github/issues.ts'
import type { PersistenceService } from '../../persistence/PersistenceService.ts'
import { githubIssuesSource } from '../taskSources/TaskSourceDescriptor.ts'
import { isLinkedTo } from '../taskSources/externalTask.ts'
import { TaskSourceService } from '../taskSources/TaskSourceService.ts'
import { GitHubIssuesCredentials } from './GitHubIssuesCredentials.ts'
import { GitHubIssuesClient } from './GitHubIssuesClient.ts'
import type { GitHubClient } from './GitHubClient.ts'
import { gitHubRemotes } from '../../repository/git.ts'
import { getWorkItemLifecycle } from '../../../shared/workItems/workItemLifecycle.ts'
import { mappedTaskStatus } from '../../../shared/integrations/taskSources/externalTask.ts'

export class GitHubIssuesService {
  private readonly github: GitHubClient
  private readonly repositoryRemotes: typeof gitHubRemotes
  private readonly tracking: TaskSourceService
  private readonly client: GitHubIssuesClient
  private readonly unsubscribe: () => void
  constructor(
    persistence: PersistenceService,
    github: GitHubClient,
    changed: () => void,
    repositoryRemotes = gitHubRemotes,
    stageLookup?: StageLookup
  ) {
    this.github = github
    this.repositoryRemotes = repositoryRemotes
    this.client = new GitHubIssuesClient(github)
    this.tracking = new TaskSourceService(
      githubIssuesSource,
      persistence,
      new GitHubIssuesCredentials(this.client),
      this.client,
      changed,
      // Pull requests refer to the Issue themselves, so no comments are posted.
      async () => null,
      stageLookup
    )
    this.unsubscribe = persistence.onSaved((state, previous) => {
      const priorItems = new Map(previous.workItems.map((item) => [item.id, item]))
      for (const item of state.workItems) {
        const task = item.externalTask
        if (task?.vendor !== 'github' || item.archivedAt) continue
        const prior = priorItems.get(item.id)
        if (
          prior === item ||
          prior?.projectId !== item.projectId ||
          prior.externalTask?.vendor !== 'github' ||
          prior.externalTask.id !== task.id ||
          prior.externalTask.accountId !== task.accountId ||
          prior.externalTask.listId !== task.listId
        )
          continue
        const stage = getWorkItemLifecycle(item.timeline, item.implementationRuns)
        if (stage === getWorkItemLifecycle(prior.timeline, prior.implementationRuns)) continue
        const binding = state.projects.find(({ id }) => id === item.projectId)?.githubIssuesSource
        if (mappedTaskStatus(binding, task.listId, stage))
          void this.tracking.refresh({ workItemId: item.id }).catch(() => undefined)
      }
    })
  }
  private async remotes(projectId: string): Promise<IssueRemote[]> {
    const state = await this.tracking.state()
    const project = state.projects.find(({ id }) => id === projectId)
    if (!project) throw new UserFacingError('Project was not found.')
    const remotes = await this.repositoryRemotes(project.repositoryLocation, false)
    const repositories: IssueRemote[] = []
    for (const remote of remotes) {
      const repository = await this.github.repository(`/repos/${remote.owner}/${remote.repository}`)
      repositories.push({
        id: String(repository.id),
        name: `${repository.owner.login}/${repository.name}`,
        remote: remote.name
      })
    }
    return repositories
  }
  request<Request extends GitHubIssuesRequest>(
    input: Request
  ): Promise<GitHubIssuesReply<Request['action']>>
  request(input: unknown): Promise<GitHubIssuesReply>
  async request(input: unknown): Promise<GitHubIssuesReply> {
    return answerRequest(
      githubIssuesRequestSchema,
      input,
      { invalid: 'Invalid GitHub Issues request.', failed: 'GitHub Issues operation failed.' },
      (command) => this.answer(command)
    )
  }

  private async answer(
    command: z.infer<typeof githubIssuesRequestSchema>
  ): Promise<GitHubIssuesReply> {
    if (command.action === 'remotes') {
      const remotes = await this.remotes(command.projectId)
      return { ...(await this.tracking.snapshot()), remotes }
    }
    if (command.action === 'browse') {
      const state = await this.tracking.state()
      const binding = state.projects.find(({ id }) => id === command.projectId)?.githubIssuesSource
      if (!binding?.lists.some(({ id }) => id === command.repositoryId))
        throw new UserFacingError('Select a connected Issue repository first.')
      if (binding.accountId !== (await this.client.account()).id)
        throw new UserFacingError('Reconnect the original GitHub account.')
      const page = await this.client.browse(command)
      const linked = new Set(
        (await this.tracking.state()).workItems
          .filter((item) => isLinkedTo(item, 'github'))
          .map((item) => item.externalTask.id)
      )
      const issues = page.issues.map((issue) => ({ ...issue, imported: linked.has(issue.id) }))
      return { ...(await this.tracking.snapshot()), browser: { ...page, issues } }
    }
    if (command.action === 'bind' && command.binding) {
      const remotes = await this.remotes(command.projectId)
      if (
        command.binding.commentFallback ||
        command.binding.vendor !== 'github' ||
        command.binding.lists.some((list) => !remotes.some(({ id }) => id === list.id))
      )
        throw new UserFacingError(
          'Select Issue repositories from this Project’s GitHub remotes. PR-comment fallback is unavailable.'
        )
    }
    return await this.tracking.answer(command)
  }
  prepareTaskForExecution(id: string): Promise<void> {
    return this.tracking.prepareTaskForExecution(id)
  }
  close(): Promise<void> {
    this.unsubscribe()
    return this.tracking.close()
  }
}
