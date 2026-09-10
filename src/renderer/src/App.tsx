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

  if (selectedProject) {
    return (
      <KanbanView onReturnToProjects={() => setSelectedProject(null)} project={selectedProject} />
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
