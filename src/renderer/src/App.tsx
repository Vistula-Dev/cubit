import { Project } from './models/Project'
import ProjectsView from './views/ProjectsView'

const projects = [
  new Project(1, 'Short project', 'A short description.'),
  new Project(
    2,
    'Long project',
    'This deliberately long description gives the project card enough text to demonstrate the preview limit and its ellipsis. It continues past one hundred and fifty characters so the view can confirm that longer descriptions remain compact and readable.'
  )
]

function App(): React.JSX.Element {
  return <ProjectsView projects={projects} />
}

export default App
