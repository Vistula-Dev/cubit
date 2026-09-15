import { Project } from './models/Project'
import {
  canTransitionWorkItem,
  kanbanColumns,
  type KanbanColumnId,
  type KanbanItemOrder
} from './models/kanban'
import { WorkItem } from './models/WorkItem'
import KanbanView from './views/KanbanView'
import ProjectsView from './views/ProjectsView'
import ProviderSettings from './components/ProviderSettings'
import ConversationView, { type ConversationSelection } from './views/ConversationView'
import type { ProjectReply, ProjectRequest } from '../../shared/projects'
import { useEffect, useState } from 'react'

interface AppState {
  createProject: (request: ProjectRequest) => Promise<string | null>
  createWorkItem: (
    project: Project,
    name: string,
    description: string,
    assistanceMode: boolean
  ) => Promise<void>
  deleteProject: (project: Project) => Promise<void>
  deleteWorkItem: (workItem: WorkItem) => Promise<void>
  editProject: (project: Project, name: string, description: string, color: string) => Promise<void>
  editWorkItem: (
    workItem: WorkItem,
    name: string,
    description: string,
    assistanceMode: boolean
  ) => Promise<void>
  moveWorkItem: (
    workItemId: string,
    columnId: KanbanColumnId,
    itemOrder: KanbanItemOrder
  ) => Promise<void>
  projects: Project[]
  persistenceError: string | null
  selectedProject: Project | null
  setSelectedProject: React.Dispatch<React.SetStateAction<Project | null>>
  isLoaded: boolean
  workItems: WorkItem[]
}

function useAppState(): AppState {
  const [projects, setProjects] = useState<Project[]>([])
  const [selectedProject, setSelectedProject] = useState<Project | null>(null)
  const [workItems, setWorkItems] = useState<WorkItem[]>([])
  const [isLoaded, setIsLoaded] = useState(false)
  const [persistenceError, setPersistenceError] = useState<string | null>(null)

  const applyReply = (reply: ProjectReply): boolean => {
    if (!reply.ok) {
      setPersistenceError(reply.error)
      return false
    }
    const nextProjects = reply.projects.map(
      ({ id, name, description, color, repositoryLocation }) =>
        new Project(name, description, color, repositoryLocation, id)
    )
    setProjects(nextProjects)
    setWorkItems(
      reply.workItems.map(
        ({ id, projectId, name, description, assistanceMode, lifecycleState, ordering }) =>
          new WorkItem(projectId, name, description, assistanceMode, lifecycleState, ordering, id)
      )
    )
    setSelectedProject((current) =>
      current ? (nextProjects.find(({ id }) => id === current.id) ?? null) : null
    )
    return true
  }

  const sendRequest = async (input: ProjectRequest): Promise<ProjectReply | null> => {
    try {
      const reply = await window.api.projects.request(input)
      if (reply.ok) applyReply(reply)
      return reply
    } catch {
      setPersistenceError('Project controls are unavailable. Open this application in Electron.')
      return null
    }
  }

  const sendCommand = async (input: ProjectRequest): Promise<void> => {
    await sendRequest(input)
  }

  useEffect(() => {
    let isCurrent = true
    void window.api.projects
      .request({ action: 'state' })
      .then((result) => {
        if (!isCurrent) return
        if (!applyReply(result)) return
        setIsLoaded(true)
      })
      .catch(() => {
        if (isCurrent) setPersistenceError('Could not load persisted data.')
      })
    return () => {
      isCurrent = false
    }
  }, [])

  const createProject = async (request: ProjectRequest): Promise<string | null> => {
    const reply = await sendRequest(request)
    return reply?.ok ? null : reply && !reply.ok ? reply.error : 'Project controls are unavailable.'
  }

  const editProject = (
    project: Project,
    name: string,
    description: string,
    color: string
  ): Promise<void> =>
    sendCommand({ action: 'edit', projectId: project.id, name, description, color })

  const deleteProject = (project: Project): Promise<void> =>
    sendCommand({ action: 'delete', projectId: project.id })

  const deleteWorkItem = (workItem: WorkItem): Promise<void> =>
    sendCommand({ action: 'deleteWorkItem', workItemId: workItem.id })

  const createWorkItem = (
    project: Project,
    name: string,
    description: string,
    assistanceMode: boolean
  ): Promise<void> =>
    sendCommand({
      action: 'createWorkItem',
      projectId: project.id,
      name,
      description,
      assistanceMode
    })

  const editWorkItem = (
    workItem: WorkItem,
    name: string,
    description: string,
    assistanceMode: boolean
  ): Promise<void> =>
    sendCommand({
      action: 'editWorkItem',
      workItemId: workItem.id,
      name,
      description,
      assistanceMode
    })

  const moveWorkItem = (
    workItemId: string,
    columnId: KanbanColumnId,
    itemOrder: KanbanItemOrder
  ): Promise<void> => {
    const lifecycleState = kanbanColumns.find((column) => column.id === columnId)
      ?.lifecycleStates[0]
    const workItem = workItems.find(({ id }) => id === workItemId)
    if (
      !workItem ||
      !lifecycleState ||
      !canTransitionWorkItem(workItem.lifecycleState, lifecycleState)
    )
      return Promise.resolve()

    return sendCommand({
      action: 'moveWorkItem',
      workItemId,
      lifecycleState,
      itemOrder
    })
  }

  return {
    createProject,
    createWorkItem,
    deleteProject,
    deleteWorkItem,
    editProject,
    editWorkItem,
    moveWorkItem,
    projects,
    persistenceError,
    selectedProject,
    setSelectedProject,
    isLoaded,
    workItems
  }
}

function ConversationWorkspace({
  onBack,
  onSelectionChange,
  projects,
  selection,
  source
}: {
  onBack: () => void
  onSelectionChange: (selection: ConversationSelection) => void
  projects: Project[]
  selection: ConversationSelection
  source: 'chat' | 'project'
}): React.JSX.Element {
  return (
    <ConversationView
      conversationId={selection.conversationId}
      onBack={onBack}
      onConversationChange={onSelectionChange}
      onProjectChange={(projectId) => onSelectionChange({ conversationId: null, projectId })}
      project={projects.find(({ id }) => id === selection.projectId)}
      projects={projects}
      source={source}
    />
  )
}

function ProjectWorkspace({
  onOpenConversation,
  project,
  state
}: {
  onOpenConversation: () => void
  project: Project
  state: AppState
}): React.JSX.Element {
  return (
    <KanbanView
      onCreateWorkItem={(name, description, assistanceMode) =>
        state.createWorkItem(project, name, description, assistanceMode)
      }
      onDeleteProject={() => state.deleteProject(project)}
      onDeleteWorkItem={state.deleteWorkItem}
      onEditProject={(name, description, color) =>
        state.editProject(project, name, description, color)
      }
      onEditWorkItem={state.editWorkItem}
      onMoveWorkItem={state.moveWorkItem}
      onOpenConversation={onOpenConversation}
      onReturnToProjects={() => state.setSelectedProject(null)}
      project={project}
      workItems={state.workItems.filter((workItem) => workItem.projectId === project.id)}
    />
  )
}

function Workspace(): React.JSX.Element {
  const state = useAppState()
  const project = state.selectedProject
  const [conversationSource, setConversationSource] = useState<'chat' | 'project' | null>(null)
  const [conversationSelection, setConversationSelection] = useState<ConversationSelection>({
    conversationId: null,
    projectId: null
  })

  if (state.persistenceError) return <main role="alert">{state.persistenceError}</main>
  if (!state.isLoaded) return <main>Loading saved state…</main>

  if (conversationSource) {
    return (
      <ConversationWorkspace
        onBack={() => setConversationSource(null)}
        onSelectionChange={setConversationSelection}
        projects={state.projects}
        selection={conversationSelection}
        source={conversationSource}
      />
    )
  }

  if (project) {
    return (
      <ProjectWorkspace
        onOpenConversation={() => {
          if (conversationSelection.projectId !== project.id)
            setConversationSelection({ conversationId: null, projectId: project.id })
          setConversationSource('project')
        }}
        project={project}
        state={state}
      />
    )
  }

  return (
    <ProjectsView
      onCreateProject={state.createProject}
      onOpenChat={() => {
        setConversationSource('chat')
      }}
      onOpenProject={state.setSelectedProject}
      projects={state.projects}
    />
  )
}

export default function App(): React.JSX.Element {
  return (
    <>
      <ProviderSettings />
      <Workspace />
    </>
  )
}
