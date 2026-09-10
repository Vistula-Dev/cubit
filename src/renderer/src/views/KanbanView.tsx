import { Button, Stack, Text, Title } from '@mantine/core'
import { Project } from '@renderer/models/Project'
import { projectDescriptionLimit, truncateDescription } from '@renderer/utils/truncateDescription'

interface KanbanViewProps {
  onReturnToProjects: () => void
  project: Project
}

function KanbanView({ onReturnToProjects, project }: KanbanViewProps): React.JSX.Element {
  return (
    <main className="mx-auto w-full max-w-4xl">
      <Stack gap="xs">
        <Button
          className="w-fit hover:!bg-background-secondary"
          onClick={onReturnToProjects}
          style={{ color: 'var(--color-foreground)' }}
          variant="transparent"
        >
          Return to My Projects
        </Button>
        <header>
          <Title order={1}>{project.name}</Title>
          {project.description && (
            <Text mt="xs">{truncateDescription(project.description, projectDescriptionLimit)}</Text>
          )}
        </header>
      </Stack>
    </main>
  )
}

export default KanbanView
