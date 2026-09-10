import { Card, Stack, Text, Title } from '@mantine/core'
import { Project } from '@renderer/models/Project'

const descriptionLimit = 150

interface ProjectsViewProps {
  projects: Project[]
}

function truncateDescription(description: string): string {
  return description.length > descriptionLimit
    ? `${description.slice(0, descriptionLimit)}…`
    : description
}

function ProjectCard({ project }: { project: Project }): React.JSX.Element {
  return (
    <Card
      className="relative w-full cursor-pointer transition-transform hover:-translate-y-0.5 hover:shadow-lg"
      padding="md"
      style={{ backgroundColor: 'var(--color-background-secondary)' }}
    >
      <Text fw={700}>{project.name}</Text>
      <Text mt="xs">{truncateDescription(project.description)}</Text>
      <span aria-hidden className="absolute top-4 right-4">
        →
      </span>
    </Card>
  )
}

function ProjectsView({ projects }: ProjectsViewProps): React.JSX.Element {
  return (
    <main className="mx-auto w-full max-w-4xl">
      <Stack>
        <Title order={1}>My projects</Title>
        {projects.map((project) => (
          <ProjectCard key={project.id} project={project} />
        ))}
      </Stack>
    </main>
  )
}

export default ProjectsView
