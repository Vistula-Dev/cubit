import { z } from 'zod'
import type {
  GitHubBinding,
  GitHubMergeOptions,
  GitHubPullRequestRequest,
  GitHubReply
} from '../../../shared/integrations/github/contracts.ts'
import type { ProjectService } from '../../projects/ProjectService.ts'
import { gitHubRemotes } from '../../repository/git.ts'
import {
  assertWritable,
  remoteRepositorySchema,
  repositoryMergeOptions,
  repositoryPath,
  type GitHubClient,
  type RemoteRepository
} from './GitHubClient.ts'
import { GitHubError } from './GitHubError.ts'
import type { GitHubStore } from './GitHubStore.ts'

/** Connects Projects to GitHub repositories, and confirms that a connection still holds. */
export class GitHubConnection {
  private readonly store: GitHubStore
  private readonly client: GitHubClient
  private readonly projects: ProjectService

  constructor(store: GitHubStore, client: GitHubClient, projects: ProjectService) {
    this.store = store
    this.client = client
    this.projects = projects
  }

  async project(projectId: string): Promise<GitHubReply<'project'>> {
    const { projects } = await this.store.read()
    const cwd = await this.projects.executionDirectory(projectId)
    return { ok: true, binding: projects[projectId] ?? null, remotes: await gitHubRemotes(cwd) }
  }

  async repository(
    request: Extract<GitHubPullRequestRequest, { action: 'repository' }>
  ): Promise<GitHubReply<'repository'>> {
    const cwd = await this.projects.executionDirectory(request.projectId)
    const remotes = await gitHubRemotes(cwd)
    const remote = remotes.find(({ name }) => name === request.remote)
    if (!remote)
      throw new GitHubError('Choose a detected GitHub repository, then refresh its branches.')
    const account = await this.client.account()
    const repository = await this.client.api(
      `/repos/${remote.owner}/${remote.repository}`,
      remoteRepositorySchema
    )
    assertWritable(repository)
    const branches = await this.client.branches(remote.owner, remote.repository)
    if ((await this.client.account()).id !== account.id)
      throw new GitHubError(
        'GitHub account changed while loading branches. Refresh and choose the repository again.'
      )
    return {
      ok: true,
      defaultBranch: repository.default_branch,
      branches,
      mergeOptions: repositoryMergeOptions(repository)
    }
  }

  async bind(
    request: Extract<GitHubPullRequestRequest, { action: 'bind' }>
  ): Promise<GitHubReply<'bind'>> {
    const account = await this.client.account()
    const remotes = await gitHubRemotes(await this.projects.executionDirectory(request.projectId))
    const remote = remotes.find(({ name }) => name === request.remote)
    if (!remote) throw new GitHubError('Choose a GitHub push remote from this Project repository.')
    const repository = await this.client.api(
      `/repos/${remote.owner}/${remote.repository}`,
      remoteRepositorySchema
    )
    assertWritable(repository)
    const { methods, autoMergeAllowed } = repositoryMergeOptions(repository)
    if (!methods.includes(request.mergeMethod))
      throw new GitHubError('This repository does not allow that merge method. Choose another.')
    if (request.autoMerge && !autoMergeAllowed)
      throw new GitHubError(
        'Turn on “Allow auto-merge” in the GitHub repository settings before enabling auto-merge.'
      )
    await this.client.api(
      `/repos/${remote.owner}/${remote.repository}/branches/${encodeURIComponent(request.baseBranch)}`,
      z.object({ name: z.string() })
    )
    const binding: GitHubBinding = {
      accountId: account.id,
      repositoryId: repository.id,
      owner: repository.owner.login,
      repository: repository.name,
      remote: request.remote,
      baseBranch: request.baseBranch,
      mergeMethod: request.mergeMethod,
      autoMerge: request.autoMerge,
      pushTimeoutMinutes: request.pushTimeoutMinutes
    }
    if ((await this.client.account()).id !== account.id)
      throw new GitHubError('GitHub CLI account changed. Connect the repository again.')
    await this.store.update((state) => ({
      ...state,
      projects: { ...state.projects, [request.projectId]: binding }
    }))
    return { ok: true, binding }
  }

  async unbind(projectId: string): Promise<GitHubReply<'unbind'>> {
    await this.projects.executionDirectory(projectId)
    await this.store.update((state) => {
      const projects = { ...state.projects }
      delete projects[projectId]
      return { ...state, projects }
    })
    return { ok: true }
  }

  /** The connection of a Project whose GitHub account is signed in. */
  async binding(projectId: string): Promise<GitHubBinding> {
    const binding = (await this.store.read()).projects[projectId]
    if (!binding) throw new GitHubError('Connect this Project to GitHub in Project settings.')
    if (binding.accountId !== (await this.client.recentAccount()).id)
      throw new GitHubError(
        'This Project belongs to another GitHub account. Reconnect its repository in Project settings.'
      )
    return binding
  }

  /** The connection of a Project whose repository is still the one that was connected. */
  async verifiedBinding(projectId: string): Promise<GitHubBinding> {
    const binding = await this.binding(projectId)
    await this.repositoryOf(binding)
    return binding
  }

  /** The verified connection of a Project whose repository accepts pushes. */
  async writableBinding(projectId: string): Promise<GitHubBinding> {
    const binding = await this.binding(projectId)
    assertWritable(await this.repositoryOf(binding))
    return binding
  }

  async mergeOptions(binding: GitHubBinding): Promise<GitHubMergeOptions> {
    return repositoryMergeOptions(await this.repositoryOf(binding))
  }

  /** The repository of a connection, if it is still the one that was connected. */
  private async repositoryOf(binding: GitHubBinding): Promise<RemoteRepository> {
    const repository = await this.client.repository(repositoryPath(binding))
    if (repository.id !== binding.repositoryId)
      throw new GitHubError(
        'The GitHub repository changed. Reconnect this Project in Project settings.'
      )
    return repository
  }
}
