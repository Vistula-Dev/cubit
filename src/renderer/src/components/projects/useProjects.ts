import { useEffect, useState } from 'react'
import type {
  CreateWorkItemRequest,
  Project,
  ProjectReply,
  ProjectRequest
} from '../../../../shared/projects'
import { kanbanColumns, type KanbanColumnId, type KanbanItemOrder } from '../../models/kanban'
import { toWorkItem, type WorkItem } from '../../models/WorkItem'
import type { ProjectDraft } from './useProjectEditor'
import type { WorkItemDraft } from '../workItems/useWorkItemEditor'
import type { CreateProject } from './NewProjectModal'

const unavailable = 'Project controls are unavailable. Open this application in Electron.'

export interface ProjectsState {
  createProject: CreateProject
  createWorkItem: (request: CreateWorkItemRequest) => Promise<string | null>
  deleteProject: (project: Project) => Promise<void>
  deleteWorkItem: (workItem: WorkItem) => Promise<void>
  editProject: (project: Project, draft: ProjectDraft) => Promise<string | null>
  editWorkItem: (workItem: WorkItem, draft: WorkItemDraft) => Promise<string | null>
  moveWorkItem: (
    workItemId: string,
    columnId: KanbanColumnId,
    itemOrder: KanbanItemOrder
  ) => Promise<void>
  projects: Project[]
  workItems: WorkItem[]
  error: string | null
  loaded: boolean
}

function replyError(reply: ProjectReply): string | null {
  return reply.ok ? null : reply.error
}

/** The renderer's copy of saved Projects and Work Items, kept current by main-process events. */
export function useProjects(): ProjectsState {
  const [projects, setProjects] = useState<Project[]>([])
  const [workItems, setWorkItems] = useState<WorkItem[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const applyReply = (reply: ProjectReply): void => {
    if (!reply.ok) return setError(reply.error)
    setProjects(reply.projects)
    setWorkItems(reply.workItems.filter((item) => !item.externalTask?.archived).map(toWorkItem))
    setLoaded(true)
  }

  /** Failures go back to the form that sent the request. */
  const submit = async (input: ProjectRequest): Promise<ProjectReply> => {
    try {
      const reply = await window.api.projects.request(input)
      if (reply.ok) applyReply(reply)
      return reply
    } catch {
      return { ok: false, error: unavailable }
    }
  }

  /** Failures appear as a workspace notice because no form is waiting for them. */
  const run = async (input: ProjectRequest): Promise<void> => {
    const failure = replyError(await submit(input))
    if (failure) setError(failure)
  }

  useEffect(() => {
    const load = (): void => {
      void window.api.projects
        .request({ action: 'state' })
        .then(applyReply)
        .catch(() => setError('Could not load persisted data.'))
    }
    const unsubscribeProjects = window.api.workspace.onProjectsChanged(applyReply)
    const unsubscribeConversations = window.api.conversations.onEvent(({ conversation }) => {
      if (conversation.workItemId && conversation.status !== 'active') load()
    })
    load()
    return () => {
      unsubscribeProjects()
      unsubscribeConversations()
    }
  }, [])

  return {
    projects,
    workItems,
    error,
    loaded,
    createProject: async (request, onCreated) => {
      const reply = await submit(request)
      if (reply.ok && reply.project) onCreated?.(reply.project.id)
      return replyError(reply)
    },
    editProject: (project, draft) =>
      submit({ action: 'edit', projectId: project.id, ...draft }).then(replyError),
    deleteProject: (project) => run({ action: 'delete', projectId: project.id }),
    createWorkItem: (request) => submit(request).then(replyError),
    editWorkItem: (workItem, draft) =>
      submit({ action: 'editWorkItem', workItemId: workItem.id, ...draft }).then(replyError),
    deleteWorkItem: (workItem) => run({ action: 'deleteWorkItem', workItemId: workItem.id }),
    moveWorkItem: async (workItemId, columnId, itemOrder) => {
      const column = kanbanColumns.find(({ id }) => id === columnId)
      const workItem = workItems.find(({ id }) => id === workItemId)
      if (!column || !workItem || workItem.assistanceMode) return
      const { lifecycleState } = column
      await run({ action: 'moveWorkItem', workItemId, lifecycleState, itemOrder })
    }
  }
}
