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
import { useState } from 'react'
import ProviderSettings from './components/ProviderSettings'

interface AppState {
  createProject: (name: string, description: string, color: string) => void
  createWorkItem: (
    project: Project,
    name: string,
    description: string,
    assistanceMode: boolean
  ) => void
  deleteProject: (project: Project) => void
  editProject: (project: Project, name: string, description: string, color: string) => void
  editWorkItem: (
    workItem: WorkItem,
    name: string,
    description: string,
    assistanceMode: boolean
  ) => void
  moveWorkItem: (workItemId: string, columnId: KanbanColumnId, itemOrder: KanbanItemOrder) => void
  projects: Project[]
  selectedProject: Project | null
  setSelectedProject: React.Dispatch<React.SetStateAction<Project | null>>
  workItems: WorkItem[]
}

function useAppState(): AppState {
  const [projects, setProjects] = useState<Project[]>([])
  const [selectedProject, setSelectedProject] = useState<Project | null>(null)
  const [workItems, setWorkItems] = useState<WorkItem[]>([])

  const createProject = (name: string, description: string, color: string): void => {
    const project = new Project(name, description, color)
    setProjects((currentProjects) => [...currentProjects, project])
  }

  const editProject = (
    project: Project,
    name: string,
    description: string,
    color: string
  ): void => {
    project.edit(name, description, color)
    setProjects((currentProjects) => [...currentProjects])
  }

  const deleteProject = (project: Project): void => {
    setProjects((currentProjects) => currentProjects.filter(({ id }) => id !== project.id))
    setWorkItems((currentWorkItems) =>
      currentWorkItems.filter((workItem) => workItem.projectId !== project.id)
    )
    setSelectedProject(null)
  }

  const createWorkItem = (
    project: Project,
    name: string,
    description: string,
    assistanceMode: boolean
  ): void => {
    setWorkItems((currentWorkItems) => {
      const ordering =
        Math.max(
          -1,
          ...currentWorkItems
            .filter(
              ({ lifecycleState, projectId }) =>
                lifecycleState === 'draft' && projectId === project.id
            )
            .map(({ ordering }) => ordering)
        ) + 1
      return [
        ...currentWorkItems,
        WorkItem.create(project.id, name, description, assistanceMode, 'draft', ordering)
      ]
    })
  }

  const editWorkItem = (
    workItem: WorkItem,
    name: string,
    description: string,
    assistanceMode: boolean
  ): void => {
    workItem.edit(name, description, assistanceMode)
    setWorkItems((currentWorkItems) => [...currentWorkItems])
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
    setWorkItems((currentWorkItems) => [...currentWorkItems])
  }

  return {
    createProject,
    createWorkItem,
    deleteProject,
    editProject,
    editWorkItem,
    moveWorkItem,
    projects,
    selectedProject,
    setSelectedProject,
    workItems
  }
}

function Workspace(): React.JSX.Element {
  const state = useAppState()
  const project = state.selectedProject

  if (project) {
    return (
      <KanbanView
        onCreateWorkItem={(name, description, assistanceMode) =>
          state.createWorkItem(project, name, description, assistanceMode)
        }
        onDeleteProject={() => state.deleteProject(project)}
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
