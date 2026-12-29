import { conversationStore, projectStore, workItemStore } from '../workbench/entityStores'
import { useEntityList } from '../workbench/useEntityStore'
import { unavailableMessage } from '../../utils/useTrackedRequest'
import { useEffect, useState } from 'react'
import { replyError } from '../../../../shared/actionReply'
import type {
  CreateWorkItemRequest,
  Project,
  ProjectReply,
  ProjectRequest
} from '../../../../shared/projects'
import { kanbanColumns, type KanbanColumnId, type KanbanItemOrder } from '../../models/kanban'
import { ownedConversations } from '../conversations/ownedConversations'
import { toWorkItem, type WorkItem } from '../../models/WorkItem'
import type { ProjectDraft } from './useProjectEditor'
import type { WorkItemDraft } from '../workItems/useWorkItemEditor'
import type { CreateProject } from './NewProjectModal'

export interface ProjectsState {
  createProject: CreateProject
  createWorkItem: (request: CreateWorkItemRequest) => Promise<string | null>
  deleteProject: (project: Project) => Promise<void>
  deleteWorkItem: (workItem: WorkItem) => Promise<void>
  editProject: (project: Project, draft: ProjectDraft) => Promise<string | null>
  editWorkItem: (workItem: WorkItem, changes: Partial<WorkItemDraft>) => Promise<string | null>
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

/** The renderer's copy of saved Projects and Work Items, kept current by main-process events. */
export function useProjects(): ProjectsState {
  const projects = useEntityList(projectStore)
  const workItems = useEntityList(workItemStore)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const applyReply = (reply: ProjectReply<'state'>): void => {
    if (!reply.ok) return setError(reply.error)
    projectStore.replace(reply.projects)
    workItemStore.replace(
      reply.workItems.filter((item) => !item.externalTask?.archived).map(toWorkItem)
    )
    // Archived Work Items are hidden but still own their Conversations.
    conversationStore.update((current) =>
      ownedConversations(current, reply.projects, reply.workItems)
    )
    setLoaded(true)
  }

  /** Failures go back to the form that sent the request. */
  const submit = async <Request extends ProjectRequest>(
    input: Request
  ): Promise<ProjectReply<Request['action']>> => {
    try {
      return await window.api.projects.request(input)
    } catch {
      return { ok: false, error: unavailableMessage }
    }
  }

  /** Failures appear as a workspace notice because no form is waiting for them. */
  const run = async (input: ProjectRequest): Promise<void> => {
    const failure = replyError(await submit(input))
    if (failure) setError(failure)
  }

  useEffect(() => {
    const unsubscribe = window.api.projects.onChanged(applyReply)
    void window.api.projects
      .request({ action: 'state' })
      .then(applyReply)
      .catch(() => setError('Could not load persisted data.'))
    return unsubscribe
  }, [])

  return {
    projects,
    workItems,
    error,
    loaded,
    createProject: async (request, onCreated) => {
      const reply = await submit(request)
      if (reply.ok) onCreated?.(reply.project.id)
      return replyError(reply)
    },
    editProject: (project, draft) =>
      submit({ action: 'edit', projectId: project.id, ...draft }).then(replyError),
    deleteProject: (project) => run({ action: 'delete', projectId: project.id }),
    createWorkItem: (request) => submit(request).then(replyError),
    editWorkItem: (workItem, changes) =>
      submit({ action: 'editWorkItem', workItemId: workItem.id, ...changes }).then(replyError),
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
