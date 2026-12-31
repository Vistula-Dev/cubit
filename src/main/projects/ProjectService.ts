import { projectWorkItems } from '../persistence/broadcastSavedState.ts'
import { answerRequest } from '../answerRequest.ts'
import { randomUUID } from 'node:crypto'
import {
  projectRequestSchema,
  type CreateProjectRequest,
  type Project,
  type ProjectChanges,
  type ProjectReply,
  type ProjectRequest
} from '../../shared/projects.ts'
import type { PersistedAppState, PersistenceService } from '../persistence/PersistenceService.ts'
import { SavedState } from '../persistence/SavedState.ts'
import { ExpiringCache } from '../ExpiringCache.ts'
import { assertUnchanged, EditConflict } from '../EditConflict.ts'
import { UserFacingError, userMessage } from '../UserFacingError.ts'
import { applyWorkItemCommand } from '../workItems/workItemCommands.ts'
import { WorkItemWorkspaces, type WorkspaceHooks } from '../workItems/WorkItemWorkspaces.ts'
import { makeFirstCommit } from './firstCommit.ts'
import { createRepository, repositoryState, resolveRepository } from './projectRepository.ts'
import { RepositoryRecoveryError } from './RepositoryRecoveryError.ts'
import { discoverProjectStandards, resolveStandardFile } from './projectStandards.ts'

export interface ProjectHooks extends WorkspaceHooks {
  conversationActive: (projectId: string) => boolean
  projectDeleted: (projectId: string) => void
  workItemDeleted: (workItemId: string) => void
}

function notConnected(): never {
  throw new UserFacingError('Project services are not connected.')
}

export class ProjectService {
  readonly workspaces: WorkItemWorkspaces
  private readonly store: SavedState
  /** Directories that were verified for browsing. Agents and Git changes always verify again. */
  private readonly browsed = new ExpiringCache<string>(10_000)
  private hooks: ProjectHooks = {
    conversationActive: notConnected,
    projectDeleted: () => {},
    workItemDeleted: () => {},
    workspaceCreated: () => {},
    prepareLinkedTasks: notConnected,
    codeDependencyEvidence: async () => {
      throw new UserFacingError('Prerequisite delivery is unavailable. Connect GitHub and retry.')
    }
  }

  constructor(persistence: PersistenceService) {
    this.store = new SavedState(persistence)
    this.workspaces = new WorkItemWorkspaces(
      persistence,
      (projectId) => this.executionDirectory(projectId),
      () => this.hooks
    )
  }

  /** Connects the services that depend on Projects. Guards refuse until then; notifications are optional. */
  connect(hooks: Partial<ProjectHooks>): void {
    this.hooks = { ...this.hooks, ...hooks }
  }

  request<Request extends ProjectRequest>(input: Request): Promise<ProjectReply<Request['action']>>
  request(input: unknown): Promise<ProjectReply>
  async request(input: unknown): Promise<ProjectReply> {
    return answerRequest(
      projectRequestSchema,
      input,
      { invalid: 'Invalid Project request.', failed: 'Project operation failed.' },
      (request) =>
        this.answer(request).catch((error: unknown) => {
          if (!(error instanceof EditConflict)) throw error
          return { ok: false, error: error.message, conflict: error.fields }
        })
    )
  }

  private async answer(request: ProjectRequest): Promise<ProjectReply> {
    if (request.action === 'state') {
      const { projects, workItems } = await this.store.state()
      return { ok: true, projects, workItems: projectWorkItems(workItems) }
    }
    return this.execute(request)
  }

  async executionDirectory(projectId: string): Promise<string> {
    return resolveRepository((await this.store.project(projectId)).repositoryLocation)
  }

  /** Where a tool works for a Project: in the Workspace of the Work Item once it has one. */
  async supportingDirectory(
    projectId: string,
    workItemId: string | null
  ): Promise<{ path: string; baseCommit?: string }> {
    const { projects, workItems } = await this.store.state()
    const item = workItems.find(({ id }) => id === workItemId)
    if (workItemId && item?.projectId !== projectId)
      throw new UserFacingError('Work Item was not found in this Project.')
    const location = projects.find(({ id }) => id === projectId)?.repositoryLocation
    if (!item?.workspace)
      return {
        path: await this.browsed.get(JSON.stringify([projectId, location]), () =>
          this.executionDirectory(projectId)
        )
      }
    // The record is part of the key, so a new Workspace or approved branch is verified at once.
    const key = JSON.stringify([item.id, location, item.workspace])
    return {
      path: await this.browsed.get(key, () => this.workspaces.directory(item.id)),
      baseCommit: item.workspace.baseCommit
    }
  }

  /** Carries out a command and returns the Project to report with the reply, if there is one. */
  private async execute(
    command: Exclude<ProjectRequest, { action: 'state' }>
  ): Promise<ProjectReply> {
    switch (command.action) {
      case 'create':
        try {
          return { ok: true, project: await this.create(command) }
        } catch (error) {
          if (!(error instanceof RepositoryRecoveryError)) throw error
          return { ok: false, error: userMessage(error, error.message), recovery: error.recovery }
        }
      case 'repositoryState': {
        const { repositoryLocation } = await this.store.project(command.projectId)
        return { ok: true, repository: await repositoryState(repositoryLocation) }
      }
      case 'makeFirstCommit': {
        const directory = await this.executionDirectory(command.projectId)
        return {
          ok: true,
          created: await makeFirstCommit(directory, command.message, command.files)
        }
      }
      case 'setOverride': {
        const { projectId, key, override } = command
        await this.store.update((state) => {
          const project = state.projects.find(({ id }) => id === projectId)
          if (!project) throw new UserFacingError('Project was not found.')
          const overrides = { ...project.overrides }
          if (override === null) delete overrides[key]
          else overrides[key] = override
          return {
            ...state,
            projects: state.projects.map((candidate) =>
              candidate === project ? { ...project, overrides } : candidate
            )
          }
        })
        return { ok: true }
      }
      case 'edit': {
        const { action: _action, projectId, base, ...changes } = command
        void _action
        return { ok: true, project: await this.edit(projectId, changes, base) }
      }
      case 'delete':
        if (this.hooks.conversationActive(command.projectId))
          throw new UserFacingError(
            'The Project cannot be deleted during an active Conversation Turn.'
          )
        await this.store.update((state) => withoutProject(command.projectId, state))
        this.hooks.projectDeleted(command.projectId)
        return { ok: true }
      default:
        await this.store.update((state) => applyWorkItemCommand(command, state))
        if (command.action === 'deleteWorkItem') this.hooks.workItemDeleted(command.workItemId)
        return { ok: true }
    }
  }

  private async create(command: CreateProjectRequest): Promise<Project> {
    const repositoryLocation = command.newRepositoryName
      ? await createRepository(
          command.repositoryLocation,
          command.newRepositoryName,
          command.recovery
        )
      : await resolveRepository(command.repositoryLocation)
    const project: Project = {
      id: randomUUID(),
      name: command.name,
      description: command.description,
      color: command.color,
      repositoryLocation,
      overrides: {},
      checks: [],
      standardsFiles: await discoverProjectStandards(repositoryLocation),
      commitInstructions: '',
      branchInstructions: ''
    }
    try {
      await this.store.update((state) => ({ ...state, projects: [...state.projects, project] }))
    } catch (cause) {
      if (!command.newRepositoryName) throw cause
      throw new RepositoryRecoveryError(
        'The repository is ready, but the Project could not be saved.',
        'use',
        { cause }
      )
    }
    return project
  }

  private async edit(
    projectId: string,
    changes: ProjectChanges,
    base: ProjectChanges
  ): Promise<Project> {
    const { repositoryLocation } = await this.store.project(projectId)
    await Promise.all(
      (changes.standardsFiles ?? []).map((path) => resolveStandardFile(repositoryLocation, path))
    )
    let edited: Project | undefined
    await this.store.update((state) => {
      const project = state.projects.find(({ id }) => id === projectId)
      if (!project) throw new UserFacingError('Project was not found.')
      // A Project without its own list is edited as one with an empty list.
      const { name, description, color, checks, commitInstructions, branchInstructions, delivery } =
        project
      const { standardsFiles = [] } = project
      assertUnchanged(
        {
          name,
          description,
          color,
          checks,
          commitInstructions,
          branchInstructions,
          delivery,
          standardsFiles
        },
        changes,
        base
      )
      edited = { ...project, ...changes }
      const replacement = edited
      return {
        ...state,
        projects: state.projects.map((item) => (item === project ? replacement : item))
      }
    })
    if (!edited) throw new UserFacingError('Project was not found.')
    return edited
  }
}

function withoutProject(projectId: string, state: PersistedAppState): PersistedAppState {
  if (state.ideas.some((idea) => idea.projectId === projectId))
    throw new UserFacingError(
      'This Project is referenced by an Idea. Retain the Project to preserve discovery evidence.'
    )
  if (!state.projects.some(({ id }) => id === projectId))
    throw new UserFacingError('Project was not found.')
  return {
    ...state,
    projects: state.projects.filter(({ id }) => id !== projectId),
    workItems: state.workItems.filter((item) => item.projectId !== projectId),
    conversations: state.conversations.filter(
      (conversation) => conversation.projectId !== projectId
    )
  }
}
