import { Button, Card, Modal, Stack, Text, Title } from '@mantine/core'
import { useDisclosure } from '@mantine/hooks'
import { ArrowRightIcon, PlusIcon } from '@phosphor-icons/react'
import { useState, type SubmitEvent } from 'react'
import { ProjectFormFields } from '@renderer/components/ProjectFormFields'
import { Project } from '@renderer/models/Project'
import { getProjectColorSwatches } from '@renderer/utils/getProjectColorSwatches'
import { projectDescriptionLimit, truncateDescription } from '@renderer/utils/truncateDescription'

interface ProjectsViewProps {
  onCreateProject: (name: string, description: string, color: string) => void
  onOpenProject: (project: Project) => void
  projects: Project[]
}

interface NewProjectModalProps {
  onClose: () => void
  onCreateProject: (name: string, description: string, color: string) => void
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
      style={{ backgroundColor: 'var(--color-background-secondary)', borderColor: project.color }}
      withBorder
    >
      <Text fw={700} style={{ color: project.color }} ta="left">
        {project.name}
      </Text>
      {project.description && (
        <Text mt="xs" ta="justify">
          {truncateDescription(project.description, projectDescriptionLimit)}
        </Text>
      )}
      <ArrowRightIcon aria-hidden className="absolute top-4 right-4" />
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
  const projectColorSwatches = getProjectColorSwatches()
  const [color, setColor] = useState(projectColorSwatches[0])

  const close = (): void => {
    setName('')
    setDescription('')
    setColor(projectColorSwatches[0])
    onClose()
  }

  const createProject = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault()
    onCreateProject(name, description, color)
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
          <ProjectFormFields
            color={color}
            description={description}
            name={name}
            onColorChange={setColor}
            onDescriptionChange={setDescription}
            onNameChange={setName}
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
          leftSection={<PlusIcon aria-hidden size={16} />}
          onClick={open}
          style={{ color: 'var(--color-foreground-secondary)' }}
          variant="transparent"
        >
          New Project
        </Button>
      </Stack>
      <NewProjectModal onClose={close} onCreateProject={onCreateProject} opened={opened} />
    </main>
  )
}

export default ProjectsView
