import { Button, Stack, Text } from '@mantine/core'
import { FolderPlusIcon } from '@phosphor-icons/react'
import { useRef, useState } from 'react'
import {
  NewProjectModal,
  type CreateProject,
  type ProjectCreationDraft,
  type ProjectDraftChange
} from '../projects/NewProjectModal'
import { useSettings } from '../workbench/useSettings'
import { getProjectColorSwatches } from '../projects/getProjectColorSwatches'
import type { IdeaSidebarProps } from './ideaViewProps'
import { buttonClass } from '../controlClasses'

type IdeaProjectCreatorProps = Pick<
  IdeaSidebarProps,
  'idea' | 'conversations' | 'conversationId' | 'discovery' | 'onCreateProject'
>

interface IdeaProjectDraft extends ProjectCreationDraft {
  projectId: string | null
  creating: boolean
}

// Drafts survive tab closure for this application session only.
const drafts = new Map<string, IdeaProjectDraft>()

interface ProjectCreatorState {
  draft: IdeaProjectDraft | undefined
  opened: boolean
  pending: boolean
  error: string | null
  open: () => Promise<void>
  close: () => void
  create: CreateProject
  update: (fields: ProjectDraftChange) => void
}

function useIdeaProjectCreator(props: IdeaProjectCreatorProps): ProjectCreatorState {
  const { idea } = props
  const { reply } = useSettings()
  const [draft, setDraft] = useState(() => drafts.get(idea.id))
  const [opened, setOpened] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const generating = useRef(false)
  const open = async (): Promise<void> => {
    if (generating.current) return
    const retained = drafts.get(idea.id)
    if (retained) {
      setDraft(retained)
      setOpened(true)
      return
    }
    generating.current = true
    setPending(true)
    setError(null)
    return await (async () => {
      const result = await window.api.ideas.request({
        action: 'projectDefaults',
        ideaId: idea.id,
        conversationId: props.conversationId,
        target: props.discovery.stage.target ?? undefined
      })
      if (!result.ok) return setError(result.error)
      const colors = getProjectColorSwatches()
      const next: IdeaProjectDraft = {
        ...result.projectDefaults,
        color: colors[Math.floor(Math.random() * colors.length)],
        repository: {
          createNew: true,
          location: reply.settings['projects.defaultRepositoryLocation'],
          customName: null
        },
        projectId: null,
        creating: false
      }
      drafts.set(idea.id, next)
      setDraft(next)
      setOpened(true)
    })()
      .catch(() => {
        setError('Could not suggest Project defaults. Try again.')
      })
      .finally(() => {
        generating.current = false
        setPending(false)
      })
  }
  const create: CreateProject = async (request) => {
    const current = drafts.get(idea.id)
    if (!current) return { error: 'Open the Project draft before creating it.' }
    if (current.creating) return { error: 'Project creation is already in progress.' }
    current.creating = true
    return await (async () => {
      if (!current.projectId) {
        const failure = await props.onCreateProject(request, (id) => {
          current.projectId = id
          const retained = drafts.get(idea.id)
          if (retained) retained.projectId = id
        })
        if (failure) return failure
      }
      if (!current.projectId) return { error: 'Project creation did not return a Project ID.' }
      const attached = await window.api.ideas.request({
        action: 'attach',
        ideaId: idea.id,
        projectId: current.projectId
      })
      if (!attached.ok)
        return {
          error: `Project created; attachment failed: ${attached.error} Submit again to retry attachment.`
        }
      drafts.delete(idea.id)
      return null
    })()
      .catch(() => {
        return {
          error: current.projectId
            ? 'Project created; attachment failed. Submit again to retry attachment.'
            : 'Project creation failed. Please try again.'
        }
      })
      .finally(() => {
        const retained = drafts.get(idea.id)
        if (retained) retained.creating = false
      })
  }
  const update = (fields: ProjectDraftChange): void => {
    const current = drafts.get(idea.id)
    if (current)
      drafts.set(idea.id, {
        ...current,
        ...fields,
        repository: { ...current.repository, ...fields.repository }
      })
  }
  return { draft, opened, pending, error, open, close: () => setOpened(false), create, update }
}

export function IdeaProjectCreator(props: IdeaProjectCreatorProps): React.JSX.Element {
  const creator = useIdeaProjectCreator(props)
  const discussed = props.conversations.some((conversation) =>
    conversation.turns.some((turn) => turn.status === 'completed')
  )
  const active = props.conversations.some(
    (conversation) => conversation.status === 'starting' || conversation.status === 'active'
  )
  return (
    <Stack gap="xs">
      <Button
        className={buttonClass}
        leftSection={<FolderPlusIcon aria-hidden size={16} />}
        disabled={props.idea.archived || !discussed || active || props.discovery.pending}
        loading={creator.pending}
        loaderProps={{ color: 'var(--color-background)' }}
        onClick={() => void creator.open()}
      >
        Create project from Idea
      </Button>
      {creator.error && (
        <Text role="alert" size="sm">
          {creator.error}
        </Text>
      )}
      {creator.draft && (
        <NewProjectModal
          draft={creator.draft}
          onDraftChange={creator.update}
          disabled={props.idea.archived || active}
          opened={creator.opened}
          onClose={creator.close}
          onCreateProject={creator.create}
        />
      )}
    </Stack>
  )
}
