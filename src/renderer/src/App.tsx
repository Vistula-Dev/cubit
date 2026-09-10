import { Project } from './models/Project'
import {
  canTransitionWorkItem,
  getColumnWorkItems,
  getKanbanColumn,
  kanbanColumns,
  type KanbanColumnId
} from './models/kanban'
import { WorkItem } from './models/WorkItem'
import KanbanView from './views/KanbanView'
import ProjectsView from './views/ProjectsView'
import { useState } from 'react'

function App(): React.JSX.Element {
  const [projects, setProjects] = useState<Project[]>([])
  const [selectedProject, setSelectedProject] = useState<Project | null>(null)
  const [workItems, setWorkItems] = useState<WorkItem[]>([])

  const createProject = (name: string, description: string): void => {
    const project = new Project(projects.length + 1, name, description)
    setProjects((currentProjects) => [...currentProjects, project])
    setWorkItems((currentWorkItems) => [
      ...currentWorkItems,
      WorkItem.create(project.id, 'Define the first milestone', '', false, 'draft', 0),
      WorkItem.create(project.id, 'Plan the implementation', '', false, 'planning', 1),
      WorkItem.create(project.id, 'Build the project workspace', '', true, 'implementing', 2),
      WorkItem.create(
        project.id,
        'Approve the release',
        '',
        false,
        'awaiting_publication_approval',
        3
      ),
      WorkItem.create(project.id, 'Set up the repository', '', false, 'completed', 4),
      WorkItem.create(project.id, 'Investigate failed run', '', true, 'failed', 5)
    ])
  }

  const editProject = (project: Project, name: string, description: string): void => {
    project.edit(name, description)
    setProjects((currentProjects) => [...currentProjects])
  }

  const deleteProject = (project: Project): void => {
    setProjects((currentProjects) => currentProjects.filter(({ id }) => id !== project.id))
    setWorkItems((currentWorkItems) =>
      currentWorkItems.filter((workItem) => workItem.projectId !== project.id)
    )
    setSelectedProject(null)
  }

  const moveWorkItem = (workItemId: string, columnId: KanbanColumnId, index: number): void => {
    const lifecycleState = kanbanColumns.find((column) => column.id === columnId)
      ?.lifecycleStates[0]
    const workItem = workItems.find(({ id }) => id === workItemId)
    if (
      !workItem ||
      !lifecycleState ||
      !canTransitionWorkItem(workItem.lifecycleState, lifecycleState)
    )
      return

    const sourceColumnId = getKanbanColumn(workItem.lifecycleState).id
    workItem.setLifecycleState(lifecycleState)
    new Set([sourceColumnId, columnId]).forEach((affectedColumnId) => {
      const items = getColumnWorkItems(workItems, affectedColumnId).filter(
        ({ id }) => id !== workItemId
      )
      if (affectedColumnId === columnId) items.splice(index, 0, workItem)
      items.forEach((item, ordering) => item.setOrdering(ordering))
    })
    setWorkItems((currentWorkItems) => [...currentWorkItems])
  }

  if (selectedProject) {
    return (
      <KanbanView
        onDeleteProject={() => deleteProject(selectedProject)}
        onEditProject={(name, description) => editProject(selectedProject, name, description)}
        onMoveWorkItem={moveWorkItem}
        onReturnToProjects={() => setSelectedProject(null)}
        project={selectedProject}
        workItems={workItems.filter((workItem) => workItem.projectId === selectedProject.id)}
      />
    )
  }

  return (
    <ProjectsView
      onCreateProject={createProject}
      onOpenProject={setSelectedProject}
      projects={projects}
    />
  )
}

export default App
