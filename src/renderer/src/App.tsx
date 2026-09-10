import { Project } from './models/Project'
import ProjectsView from './views/ProjectsView'
import { useState } from 'react'

function App(): React.JSX.Element {
  const [projects, setProjects] = useState<Project[]>([])

  const createProject = (name: string, description: string): void => {
    setProjects((currentProjects) => [
      ...currentProjects,
      new Project(currentProjects.length + 1, name, description)
    ])
  }

  return <ProjectsView onCreateProject={createProject} projects={projects} />
}

export default App
