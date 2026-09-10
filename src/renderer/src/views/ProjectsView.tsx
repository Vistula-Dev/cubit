import { Button, Card, Modal, Stack, Text, Textarea, TextInput, Title } from '@mantine/core'
import { useDisclosure } from '@mantine/hooks'
import { useState, type FormEvent } from 'react'
import { Project } from '@renderer/models/Project'
import { projectDescriptionLimit, truncateDescription } from '@renderer/utils/truncateDescription'

interface ProjectsViewProps {
  onCreateProject: (name: string, description: string) => void
  onOpenProject: (project: Project) => void
  projects: Project[]
}

interface NewProjectModalProps {
  onClose: () => void
  onCreateProject: (name: string, description: string) => void
  opened: boolean
}

interface ProjectCardProps {
  onOpenProject: (project: Project) => void
  project: Project
}

function ProjectCard({ onOpenProject, project }: ProjectCardProps): React.JSX.Element {
  return (
    <Card
      className="relative w-full cursor-pointer transition-transform hover:-translate-y-0.5 hover:shadow-lg"
      component="button"
      onClick={() => onOpenProject(project)}
      padding="md"
      style={{ backgroundColor: 'var(--color-background-secondary)' }}
    >
      <Text fw={700} ta="left">
        {project.name}
      </Text>
      {project.description && (
        <Text mt="xs" ta="justify">
          {truncateDescription(project.description, projectDescriptionLimit)}
        </Text>
      )}
      <span aria-hidden className="absolute top-4 right-4">
        →
      </span>
    </Card>
  )
}

function NewProjectModal({
  onClose,
  onCreateProject,
  opened
}: NewProjectModalProps): React.JSX.Element {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')

  const close = (): void => {
    setName('')
    setDescription('')
    onClose()
  }

  const createProject = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    onCreateProject(name, description)
    close()
  }

  return (
    <Modal
      centered
      onClose={close}
      opened={opened}
      removeScrollProps={{ removeScrollBar: false }}
      title="New Project"
    >
      <form onSubmit={createProject}>
        <Stack>
          <TextInput
            label="Name"
            onChange={(event) => setName(event.currentTarget.value)}
            required
            value={name}
          />
          <Textarea
            label="Description"
            minRows={4}
            onChange={(event) => setDescription(event.currentTarget.value)}
            value={description}
          />
          <Button type="submit">Create</Button>
        </Stack>
      </form>
    </Modal>
  )
}

function ProjectsView({
  onCreateProject,
  onOpenProject,
  projects
}: ProjectsViewProps): React.JSX.Element {
  const [opened, { close, open }] = useDisclosure(false)

  return (
    <main className="mx-auto w-full max-w-4xl">
      <Stack>
        <Title order={1}>My projects</Title>
        {projects.map((project) => (
          <ProjectCard key={project.id} onOpenProject={onOpenProject} project={project} />
        ))}
        <Button
          className="hover:!bg-background-secondary"
          onClick={open}
          style={{ color: 'var(--color-foreground)' }}
          variant="transparent"
        >
          + New Project
        </Button>
      </Stack>
      <NewProjectModal onClose={close} onCreateProject={onCreateProject} opened={opened} />
    </main>
  )
}

export default ProjectsView
