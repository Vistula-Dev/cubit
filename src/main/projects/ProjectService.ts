import { randomUUID } from 'node:crypto'
import {
  projectRequestSchema,
  type CreateProjectRequest,
  type Project,
  type ProjectReply,
  type ProjectRequest
} from '../../shared/projects.ts'
import type {
  PersistedAppState,
  PersistenceResult,
  PersistenceService
} from '../persistence/PersistenceService.ts'
import { rejectChange, SavedState } from '../persistence/SavedState.ts'
import { UserFacingError, userMessage } from '../UserFacingError.ts'
import { applyWorkItemCommand } from '../workItems/workItemCommands.ts'
import { WorkItemWorkspaces, type WorkspaceHooks } from '../workItems/WorkItemWorkspaces.ts'
import { initializeRepository, resolveRepository } from './projectRepository.ts'
import { discoverProjectStandards, resolveStandardFile } from './projectStandards.ts'

type EditRequest = Extract<ProjectRequest, { action: 'edit' }>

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
    const request = projectRequestSchema.safeParse(input)
    if (!request.success) return { ok: false, error: 'Invalid Project request.' }
    try {
      const projectId = await this.execute(request.data)
      const { projects, workItems } = await this.store.state()
      if (!projectId) return { ok: true, projects, workItems }
      const project = projects.find(({ id }) => id === projectId)
      if (!project) throw new UserFacingError('Project was not found.')
      return { ok: true, project, projects, workItems }
    } catch (error) {
      return { ok: false, error: userMessage(error, 'Project operation failed.') }
    }
  }

  async executionDirectory(projectId: string): Promise<string> {
    return resolveRepository((await this.store.project(projectId)).repositoryLocation)
  }

  /** Where a tool works for a Project: in the Workspace of the Work Item once it has one. */
  async supportingDirectory(
    projectId: string,
    workItemId: string | null
  ): Promise<{ path: string; baseCommit?: string }> {
    if (!workItemId) return { path: await this.executionDirectory(projectId) }
    const item = (await this.store.state()).workItems.find(({ id }) => id === workItemId)
    if (item?.projectId !== projectId)
      throw new UserFacingError('Work Item was not found in this Project.')
    return item.workspace
      ? {
          path: await this.workspaces.directory(workItemId),
          baseCommit: item.workspace.baseCommit
        }
      : { path: await this.executionDirectory(projectId) }
  }

  /** Carries out a command and returns the Project to report with the reply, if there is one. */
  private async execute(command: ProjectRequest): Promise<string | undefined> {
    switch (command.action) {
      case 'state':
        return undefined
      case 'create':
        return this.create(command)
      case 'edit':
        await this.edit(command)
        return command.projectId
      case 'delete':
        if (this.hooks.conversationActive(command.projectId))
          throw new UserFacingError(
            'The Project cannot be deleted during an active Conversation Turn.'
          )
        await this.store.updateOrReject((state) => withoutProject(command.projectId, state))
        this.hooks.projectDeleted(command.projectId)
        return undefined
      default:
        await this.store.updateOrReject((state) => applyWorkItemCommand(command, state))
        if (command.action === 'deleteWorkItem') this.hooks.workItemDeleted(command.workItemId)
        return undefined
    }
  }

  private async create(command: CreateProjectRequest): Promise<string> {
    const repositoryLocation = command.newRepositoryName
      ? await initializeRepository(command.repositoryLocation, command.newRepositoryName)
      : await resolveRepository(command.repositoryLocation)
    const project: Project = {
      id: randomUUID(),
      name: command.name,
      description: command.description,
      color: command.color,
      repositoryLocation,
      checks: [],
      standardsFiles: await discoverProjectStandards(repositoryLocation),
      commitInstructions: ''
    }
    try {
      await this.store.updateOrReject((state) => ({
        ok: true,
        value: { ...state, projects: [...state.projects, project] }
      }))
    } catch (cause) {
      if (!command.newRepositoryName) throw cause
      throw new UserFacingError(
        'The repository was created, but the Project could not be saved. Use its folder as an existing repository to retry.',
        { cause }
      )
    }
    return project.id
  }

  private async edit(command: EditRequest): Promise<void> {
    const { projectId, name, description, color, checks, commitInstructions } = command
    const { repositoryLocation } = await this.store.project(projectId)
    await Promise.all(
      (command.standardsFiles ?? []).map((path) => resolveStandardFile(repositoryLocation, path))
    )
    await this.store.updateOrReject((state) =>
      state.projects.some(({ id }) => id === projectId)
        ? {
            ok: true,
            value: {
              ...state,
              projects: state.projects.map((project) =>
                project.id === projectId
                  ? {
                      ...project,
                      name,
                      description,
                      color,
                      checks,
                      commitInstructions,
                      standardsFiles: command.standardsFiles ?? project.standardsFiles
                    }
                  : project
              )
            }
          }
        : rejectChange('Project was not found.')
    )
  }
}

function withoutProject(
  projectId: string,
  state: PersistedAppState
): PersistenceResult<PersistedAppState> {
  if (state.ideas.some((idea) => idea.projectId === projectId))
    return rejectChange(
      'This Project is referenced by an Idea. Retain the Project to preserve discovery evidence.'
    )
  if (!state.projects.some(({ id }) => id === projectId))
    return rejectChange('Project was not found.')
  return {
    ok: true,
    value: {
      ...state,
      projects: state.projects.filter(({ id }) => id !== projectId),
      workItems: state.workItems.filter((item) => item.projectId !== projectId),
      conversations: state.conversations.filter(
        (conversation) => conversation.projectId !== projectId
      )
    }
  }
}
