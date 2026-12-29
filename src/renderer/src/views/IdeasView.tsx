import { Button, Divider, Group, Modal, Stack, Text, Title, UnstyledButton } from '@mantine/core'
import { ArrowRightIcon, PlusIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type { Idea } from '../../../shared/ideas/ideas'
import type { Project } from '../../../shared/projects'
import type { IdeaState } from '../components/ideas/useIdeas'
import { useCaptureIdea } from '../components/ideas/capture/useCaptureIdea'
import { buttonClass } from '../components/controlClasses'

interface IdeasViewProps {
  state: IdeaState
  projects: Project[]
  onOpen: (id: string) => void
}

interface IdeaListProps {
  ideas: Idea[]
  projects: Project[]
  onOpen: IdeasViewProps['onOpen']
  label: string
}

function IdeaEntry({
  idea,
  projectName,
  onOpen
}: {
  idea: Idea
  projectName: string
  onOpen: IdeasViewProps['onOpen']
}): React.JSX.Element {
  return (
    <UnstyledButton
      aria-label={idea.title}
      aria-description={projectName}
      className="!block w-full rounded-sm !px-2 !py-3 !text-foreground hover:!bg-background-secondary focus-visible:outline-foreground"
      onClick={() => onOpen(idea.id)}
    >
      <Group justify="space-between" wrap="nowrap">
        <Stack gap={0} className="min-w-0">
          <Text component="span" fw={600} className="break-words">
            {idea.title}
          </Text>
          <Text component="span" size="xs" className="!text-foreground-secondary">
            {projectName}
          </Text>
        </Stack>
        <ArrowRightIcon aria-hidden size={20} className="shrink-0 text-foreground-secondary" />
      </Group>
    </UnstyledButton>
  )
}

function IdeaList({ ideas, projects, onOpen, label }: IdeaListProps): React.JSX.Element {
  return (
    <ul aria-label={label} className="m-0 list-none divide-y divide-foreground-secondary/10 p-0">
      {ideas.map((idea) => (
        <li key={idea.id}>
          <IdeaEntry
            idea={idea}
            projectName={
              projects.find((project) => project.id === idea.projectId)?.name ?? 'Personal'
            }
            onOpen={onOpen}
          />
        </li>
      ))}
    </ul>
  )
}

function ArchivedIdeas({ state, projects, onOpen }: IdeasViewProps): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  return (
    <>
      <Button
        className="sidebar-button self-center"
        variant="subtle"
        onClick={() => setOpened(true)}
      >
        Archived Ideas
      </Button>
      <Modal
        opened={opened}
        onClose={() => setOpened(false)}
        title="Archived ideas"
        size="lg"
        centered
        classNames={{
          content: '!bg-background !text-foreground',
          header: '!bg-background !text-foreground',
          close: 'sidebar-button'
        }}
      >
        <IdeaList
          label="Archived ideas"
          ideas={state.ideas.filter((idea) => idea.archived)}
          projects={projects}
          onOpen={(id) => {
            setOpened(false)
            onOpen(id)
          }}
        />
      </Modal>
    </>
  )
}

export default function IdeasView({ state, projects, onOpen }: IdeasViewProps): React.JSX.Element {
  const captureIdea = useCaptureIdea()
  return (
    <main className="mx-auto max-w-3xl p-3">
      <Stack>
        <Group justify="space-between" align="center" wrap="wrap" gap="sm">
          <Title order={1}>Ideas</Title>
          <Button
            className={buttonClass}
            leftSection={<PlusIcon aria-hidden size={16} />}
            onClick={() => captureIdea()}
          >
            New Idea
          </Button>
        </Group>
        <Text>Explore an objective, gather evidence, and review a specification.</Text>
        <Divider className="!border-foreground-secondary/20" />
        <Title order={2}>Your Ideas</Title>
        <IdeaList
          label="Your Ideas"
          ideas={state.ideas.filter((idea) => !idea.archived)}
          projects={projects}
          onOpen={onOpen}
        />
        <ArchivedIdeas state={state} projects={projects} onOpen={onOpen} />
        {state.error && <Text role="alert">{state.error}</Text>}
      </Stack>
    </main>
  )
}
