import { Button, Stack, Text, Title } from '@mantine/core'
import { ArrowLeftIcon } from '@phosphor-icons/react'
import { Project } from '@renderer/models/Project'
import { projectDescriptionLimit, truncateDescription } from '@renderer/utils/truncateDescription'
import { useState } from 'react'

interface KanbanViewProps {
  onReturnToProjects: () => void
  project: Project
}

function KanbanView({ onReturnToProjects, project }: KanbanViewProps): React.JSX.Element {
  const [descriptionExpanded, setDescriptionExpanded] = useState(false)

  return (
    <main className="mx-auto w-full max-w-4xl">
      <Stack gap="xs">
        <Button
          className="w-fit self-start hover:!bg-background-secondary"
          leftSection={<ArrowLeftIcon aria-hidden size={16} />}
          onClick={onReturnToProjects}
          style={{ color: 'var(--color-foreground)' }}
          variant="transparent"
        >
          Return to My Projects
        </Button>
        <header>
          <Title order={1}>{project.name}</Title>
          {project.description && (
            <>
              <Text mt="xs" ta="justify">
                {descriptionExpanded
                  ? project.description
                  : truncateDescription(project.description, projectDescriptionLimit)}
              </Text>
              {project.description.length > projectDescriptionLimit && (
                <Button
                  className="hover:!bg-background-secondary"
                  onClick={() => setDescriptionExpanded((expanded) => !expanded)}
                  size="compact-sm"
                  style={{ color: 'var(--color-foreground)' }}
                  variant="transparent"
                >
                  {descriptionExpanded ? 'Show less' : 'Show more'}
                </Button>
              )}
            </>
          )}
        </header>
      </Stack>
    </main>
  )
}

export default KanbanView
