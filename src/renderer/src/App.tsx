import { Project } from './models/Project'
import KanbanView from './views/KanbanView'
import ProjectsView from './views/ProjectsView'
import { useState } from 'react'

function App(): React.JSX.Element {
  const [projects, setProjects] = useState<Project[]>([])
  const [selectedProject, setSelectedProject] = useState<Project | null>(null)

  const createProject = (name: string, description: string): void => {
    setProjects((currentProjects) => [
      ...currentProjects,
      new Project(currentProjects.length + 1, name, description)
    ])
  }

  const editProject = (project: Project, name: string, description: string): void => {
    project.edit(name, description)
    setProjects((currentProjects) => [...currentProjects])
  }

  const deleteProject = (project: Project): void => {
    setProjects((currentProjects) => currentProjects.filter(({ id }) => id !== project.id))
    setSelectedProject(null)
  }

  if (selectedProject) {
    return (
      <KanbanView
        onDeleteProject={() => deleteProject(selectedProject)}
        onEditProject={(name, description) => editProject(selectedProject, name, description)}
        onReturnToProjects={() => setSelectedProject(null)}
        project={selectedProject}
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
