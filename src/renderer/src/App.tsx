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
import type { PersistedAppState } from '../../main/persistence/PersistenceService'
import type { ProjectRequest } from '../../shared/projects'
import { useEffect, useState } from 'react'

interface AppState {
  createProject: (request: ProjectRequest) => Promise<string | null>
  createWorkItem: (
    project: Project,
    name: string,
    description: string,
    assistanceMode: boolean
  ) => void
  deleteProject: (project: Project) => void
  deleteWorkItem: (workItem: WorkItem) => void
  editProject: (project: Project, name: string, description: string, color: string) => void
  editWorkItem: (
    workItem: WorkItem,
    name: string,
    description: string,
    assistanceMode: boolean
  ) => void
  moveWorkItem: (workItemId: string, columnId: KanbanColumnId, itemOrder: KanbanItemOrder) => void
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

  useEffect(() => {
    let isCurrent = true
    void window.api.persistence
      .load()
      .then((result) => {
        if (!isCurrent) return
        if (!result.ok) {
          setPersistenceError(result.error.message)
          return
        }
        setProjects(
          result.value.projects.map(
            ({ id, name, description, color, repositoryLocation }) =>
              new Project(name, description, color, repositoryLocation, id)
          )
        )
        setWorkItems(
          result.value.workItems.map(
            ({ id, projectId, name, description, assistanceMode, lifecycleState, ordering }) =>
              new WorkItem(
                projectId,
                name,
                description,
                assistanceMode,
                lifecycleState,
                ordering,
                id
              )
          )
        )
        setIsLoaded(true)
      })
      .catch(() => {
        if (isCurrent) setPersistenceError('Could not load persisted data.')
      })
    return () => {
      isCurrent = false
    }
  }, [])

  const persist = (nextProjects: Project[], nextWorkItems: WorkItem[]): void => {
    const state: PersistedAppState = {
      projects: nextProjects.map(({ id, name, description, color, repositoryLocation }) => ({
        id,
        name,
        description,
        color,
        repositoryLocation
      })),
      workItems: nextWorkItems.map(
        ({ id, projectId, name, description, assistanceMode, lifecycleState, ordering }) => ({
          id,
          projectId,
          name,
          description,
          assistanceMode,
          lifecycleState,
          ordering
        })
      )
    }
    void window.api.persistence
      .save(state)
      .then((result) => {
        if (!result.ok) setPersistenceError(result.error.message)
      })
      .catch(() => setPersistenceError('Could not save application state.'))
  }

  const createProject = async (request: ProjectRequest): Promise<string | null> => {
    try {
      const reply = await window.api.projects.request(request)
      if (!reply.ok) return reply.error
      const project = new Project(
        reply.project.name,
        reply.project.description,
        reply.project.color,
        reply.project.repositoryLocation,
        reply.project.id
      )
      setProjects((current) => [...current, project])
      return null
    } catch {
      return 'Project creation is unavailable. Open this application in Electron.'
    }
  }

  const editProject = (
    project: Project,
    name: string,
    description: string,
    color: string
  ): void => {
    project.edit(name, description, color)
    const nextProjects = [...projects]
    setProjects(nextProjects)
    persist(nextProjects, workItems)
  }

  const deleteProject = (project: Project): void => {
    const nextProjects = projects.filter(({ id }) => id !== project.id)
    const nextWorkItems = workItems.filter((workItem) => workItem.projectId !== project.id)
    setProjects(nextProjects)
    setWorkItems(nextWorkItems)
    setSelectedProject(null)
    persist(nextProjects, nextWorkItems)
  }

  const deleteWorkItem = (workItem: WorkItem): void => {
    const nextWorkItems = workItems.filter(({ id }) => id !== workItem.id)
    setWorkItems(nextWorkItems)
    persist(projects, nextWorkItems)
  }

  const createWorkItem = (
    project: Project,
    name: string,
    description: string,
    assistanceMode: boolean
  ): void => {
    const ordering =
      Math.max(
        -1,
        ...workItems
          .filter(
            ({ lifecycleState, projectId }) =>
              lifecycleState === 'draft' && projectId === project.id
          )
          .map(({ ordering }) => ordering)
      ) + 1
    const nextWorkItems = [
      ...workItems,
      WorkItem.create(project.id, name, description, assistanceMode, 'draft', ordering)
    ]
    setWorkItems(nextWorkItems)
    persist(projects, nextWorkItems)
  }

  const editWorkItem = (
    workItem: WorkItem,
    name: string,
    description: string,
    assistanceMode: boolean
  ): void => {
    workItem.edit(name, description, assistanceMode)
    const nextWorkItems = [...workItems]
    setWorkItems(nextWorkItems)
    persist(projects, nextWorkItems)
  }

  const moveWorkItem = (
    workItemId: string,
    columnId: KanbanColumnId,
    itemOrder: KanbanItemOrder
  ): void => {
    const lifecycleState = kanbanColumns.find((column) => column.id === columnId)
      ?.lifecycleStates[0]
    const workItem = workItems.find(({ id }) => id === workItemId)
    if (
      !workItem ||
      !lifecycleState ||
      !canTransitionWorkItem(workItem.lifecycleState, lifecycleState)
    )
      return

    workItem.setLifecycleState(lifecycleState)
    kanbanColumns.forEach(({ id: columnId }) => {
      itemOrder[columnId].forEach((id, ordering) => {
        const item = workItems.find(
          (candidate) => candidate.id === id && candidate.projectId === workItem.projectId
        )
        item?.setOrdering(ordering)
      })
    })
    const nextWorkItems = [...workItems]
    setWorkItems(nextWorkItems)
    persist(projects, nextWorkItems)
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

function Workspace(): React.JSX.Element {
  const state = useAppState()
  const project = state.selectedProject

  if (state.persistenceError) return <main role="alert">{state.persistenceError}</main>
  if (!state.isLoaded) return <main>Loading saved state…</main>

  if (project) {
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
        onReturnToProjects={() => state.setSelectedProject(null)}
        project={project}
        workItems={state.workItems.filter((workItem) => workItem.projectId === project.id)}
      />
    )
  }

  return (
    <ProjectsView
      onCreateProject={state.createProject}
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
