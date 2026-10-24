import { Button, Checkbox, Group, Stack, Text, Title } from '@mantine/core'
import { useState } from 'react'
import type { Project } from '../models/Project'
import type { IdeaState } from '../utils/useIdeas'
import { IdeaForm } from '../components/IdeaForm'
import { ideaButtonClass } from '../utils/ideaForms'

export default function IdeasView({
  state,
  projects,
  onOpen
}: {
  state: IdeaState
  projects: Project[]
  onOpen: (id: string) => void
}): React.JSX.Element {
  const [showArchived, setShowArchived] = useState(false)
  return (
    <main className="mx-auto max-w-3xl overflow-y-auto p-3">
      <Stack>
        <Title order={1}>Ideas</Title>
        <Text>Explore an objective, gather evidence, and review a specification.</Text>
        <IdeaForm state={state} projects={projects} onSaved={(idea) => onOpen(idea.id)} />
        <Checkbox
          classNames={{
            label: '!text-foreground',
            input: '!bg-background !border-foreground-secondary',
            icon: '!text-foreground'
          }}
          label="Show archived Ideas"
          checked={showArchived}
          onChange={(event) => setShowArchived(event.currentTarget.checked)}
        />
        {state.ideas
          .filter((idea) => showArchived || !idea.archived)
          .map((idea) => (
            <Group key={idea.id} justify="space-between">
              <Stack gap={0}>
                <Text fw={600}>
                  {idea.title}
                  {idea.archived ? ' (archived)' : ''}
                </Text>
                <Text size="xs">
                  {projects.find((project) => project.id === idea.projectId)?.name ?? 'Personal'}
                </Text>
              </Stack>
              <Button className={ideaButtonClass} onClick={() => onOpen(idea.id)}>
                Open {idea.title}
              </Button>
            </Group>
          ))}
        {state.error && <Text role="alert">{state.error}</Text>}
      </Stack>
    </main>
  )
}
