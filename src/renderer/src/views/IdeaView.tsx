import { z } from 'zod'
import { IdeaDelivery } from '../components/ideas/IdeaDelivery'
import type { WorkItem } from '../models/WorkItem'
import { ActionIcon, Button, Group, Menu, Text, Title, Tooltip } from '@mantine/core'
import {
  ArchiveIcon,
  ArrowLeftIcon,
  ArrowCounterClockwiseIcon,
  CaretDownIcon,
  InfoIcon,
  PencilSimpleIcon,
  PlusIcon
} from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useIdeaDiscussion } from '../components/ideas/useIdeaDiscussion'
import type { IdeaSource } from '../../../shared/ideas'
import type { Conversation, ConversationTurn } from '../../../shared/conversations'
import type { SupportingPanelSection } from '../components/workspace/supportingPanelContext'
import { useSupportingPanel } from '../components/workspace/supportingPanelContext'
import { SupportingPanelMount } from '../components/workspace/SupportingPanelMount'
import type {
  IdeaDialogKind,
  IdeaSidebarContext,
  IdeaWorkspaceContext
} from '../components/ideas/IdeaWorkspaceContext'
import { IdeaOverview, IdeaDecisions } from '../components/ideas/IdeaSidebar'
import { IdeaDialogs } from '../components/ideas/IdeaDialogs'
import { useTabValue } from '../components/workspace/tabContext'
import { IdeaSpecification } from '../components/ideas/IdeaSpecification'
import { IdeaSpecificationActions } from '../components/ideas/IdeaSpecificationActions'
import ConversationView from './ConversationView'
import type { CreateProject } from '../components/projects/NewProjectModal'

const savedConversationSchema = z.string().nullable()
const viewModeSchema = z.enum(['discussion', 'specification'])
type IdeaViewMode = z.infer<typeof viewModeSchema>

interface IdeaViewProps extends IdeaWorkspaceContext {
  onCreateProject: CreateProject
  workItems: WorkItem[]
  onOpenWorkItem: (id: string) => void
  onSections: (sections: SupportingPanelSection[] | null) => void
}

// Keep sidebar content mounted with its workspace tab so context switches preserve drafts.
function useIdeaPanels(onSections: IdeaViewProps['onSections']): HTMLDivElement[] {
  const [elements] = useState(() =>
    ['overview', 'decisions'].map(() => document.createElement('div'))
  )
  useEffect(() => {
    onSections(
      [
        { id: 'idea-overview', title: 'Idea' },
        { id: 'idea-decisions', title: 'Decisions' }
      ].map((section, index) => ({
        ...section,
        content: <SupportingPanelMount element={elements[index]} />
      }))
    )
    return () => onSections(null)
  }, [elements, onSections])
  return elements
}

interface DiscussionProps extends IdeaWorkspaceContext {
  selectedId: string
  onSelect: (id: string) => void
  source: IdeaSource | null
  onFinding: (turn: ConversationTurn) => void
  onResearch: () => void
  onSpecification: () => void
}

function discussionName(
  id: string,
  idea: IdeaWorkspaceContext['idea'],
  conversations: Conversation[]
): string {
  const index = idea.conversationIds.indexOf(id)
  return index === 0
    ? 'Main discussion'
    : (conversations.find((conversation) => conversation.id === id)?.title ??
        `Research chat ${index}`)
}

function DiscussionEntries({
  idea,
  conversations,
  selectedId,
  onSelect
}: DiscussionProps): React.JSX.Element {
  return (
    <>
      {idea.conversationIds.map((id) => (
        <Menu.Item
          key={id}
          aria-current={selectedId === id ? 'true' : undefined}
          title={discussionName(id, idea, conversations)}
          className={`!text-foreground ${selectedId === id ? '!bg-foreground-secondary/20' : 'hover:!bg-foreground-secondary/10'}`}
          classNames={{ itemLabel: 'min-w-0' }}
          onClick={() => onSelect(id)}
        >
          <span className="block truncate">{discussionName(id, idea, conversations)}</span>
        </Menu.Item>
      ))}
    </>
  )
}

function ResearchMenu(props: DiscussionProps): React.JSX.Element {
  const selectedName = discussionName(props.selectedId, props.idea, props.conversations)
  return (
    <Menu position="bottom-start" width={320}>
      <Menu.Target>
        <Button
          aria-label="Select discussion"
          aria-description={selectedName}
          title={selectedName}
          variant="subtle"
          className="max-w-full !text-foreground hover:!bg-background-secondary"
          classNames={{ inner: 'min-w-0', label: 'min-w-0', section: 'shrink-0' }}
          rightSection={<CaretDownIcon aria-hidden size={14} />}
          size="xs"
        >
          <span className="block min-w-0 truncate">{selectedName}</span>
        </Button>
      </Menu.Target>
      <Menu.Dropdown className="max-w-[calc(100vw-1rem)] !bg-background-secondary !border-foreground-secondary/20">
        <DiscussionEntries {...props} />
        <Menu.Divider className="!border-foreground-secondary/20" />
        <Menu.Item
          className="!bg-foreground-secondary/10 !font-semibold !text-foreground hover:!bg-foreground-secondary/20"
          leftSection={<PlusIcon aria-hidden size={16} />}
          disabled={props.idea.archived}
          onClick={props.onResearch}
        >
          Start research chat
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  )
}

function IdeaActionButton({
  label,
  icon,
  onClick,
  disabled
}: {
  label: string
  icon: React.ReactNode
  onClick: () => void
  disabled?: boolean
}): React.JSX.Element {
  return (
    <Tooltip label={label}>
      <ActionIcon
        aria-label={label}
        variant="subtle"
        className="sidebar-button shrink-0"
        disabled={disabled}
        onClick={onClick}
      >
        {icon}
      </ActionIcon>
    </Tooltip>
  )
}

function IdeaHeader({
  onDialog,
  onOverview,
  idea,
  state
}: IdeaWorkspaceContext & {
  onDialog: (dialog: IdeaDialogKind) => void
  onOverview: () => void
}): React.JSX.Element {
  return (
    <Group justify="space-between" wrap="nowrap" align="start">
      <Title order={1} size="h3" className="min-w-0">
        {idea.title}
      </Title>
      <Group gap={4} wrap="nowrap" className="shrink-0">
        <IdeaActionButton
          label="Idea overview"
          icon={<InfoIcon aria-hidden size={20} />}
          onClick={onOverview}
        />
        <IdeaActionButton
          label="Edit Idea"
          icon={<PencilSimpleIcon aria-hidden size={20} />}
          disabled={idea.archived}
          onClick={() => onDialog('edit')}
        />
        <IdeaActionButton
          label={idea.archived ? 'Reopen Idea' : 'Archive Idea'}
          icon={
            idea.archived ? (
              <ArrowCounterClockwiseIcon aria-hidden size={20} />
            ) : (
              <ArchiveIcon aria-hidden size={20} />
            )
          }
          onClick={() =>
            void state.request({ action: 'archive', ideaId: idea.id, archived: !idea.archived })
          }
        />
      </Group>
    </Group>
  )
}

function Discussion(props: DiscussionProps): React.JSX.Element {
  const conversation = props.conversations.find(
    (conversation) => conversation.id === props.selectedId
  )
  return (
    <section aria-label="Idea discovery" className="flex h-full min-h-0 flex-col gap-2">
      <div>
        <ResearchMenu {...props} />
      </div>
      {props.idea.archived && <Text>This Idea is archived. Reopen it to continue discussion.</Text>}
      {!conversation?.turns.length && (
        <Text size="sm" className="!text-foreground-secondary">
          Describe what you want to change and explore it here. When you are ready, draft a
          specification from this discussion. Saving individual findings is optional.
        </Text>
      )}
      <div className="min-h-0 flex-1">
        <ConversationView
          key={props.selectedId}
          conversationId={props.selectedId}
          advisory
          disabled={props.idea.archived}
          onConversationChange={() => {}}
          onOpenWorkItem={() => {}}
          onSaveFinding={props.onFinding}
          resultActions={<IdeaSpecificationActions {...props} onOpen={props.onSpecification} />}
          source={props.source?.conversationId === props.selectedId ? props.source : undefined}
        />
      </div>
    </section>
  )
}

function IdeaEditor({
  mode,
  onDiscussion,
  sidebar,
  discussion,
  conversationId,
  delivery
}: {
  delivery: React.ReactNode
  mode: IdeaViewMode
  onDiscussion: () => void
  sidebar: IdeaSidebarContext
  discussion: React.ReactNode
  conversationId: string
}): React.JSX.Element {
  return (
    <>
      <div className="min-h-0 flex-1" hidden={mode !== 'discussion'}>
        {discussion}
      </div>
      <div hidden={mode !== 'specification'}>
        <Button
          variant="subtle"
          className="!text-foreground hover:!bg-foreground-secondary/20"
          leftSection={<ArrowLeftIcon aria-hidden size={16} />}
          onClick={onDiscussion}
        >
          Back to discussion
        </Button>
      </div>
      <section
        aria-label="Idea specification editor"
        className="min-h-0 min-w-0 flex-1 overflow-y-auto pr-1.5 [overflow-wrap:anywhere]"
        hidden={mode !== 'specification'}
      >
        <IdeaSpecification
          {...sidebar}
          active={mode === 'specification'}
          conversationId={conversationId}
        />
        {delivery}
      </section>
    </>
  )
}

function useIdeaWorkspace(props: IdeaViewProps): {
  sidebar: IdeaSidebarContext
  discussion: DiscussionProps
  mode: IdeaViewMode
  setMode: (mode: IdeaViewMode) => void
  dialog: IdeaDialogKind | null
  findingSource: IdeaSource | null
  onClose: () => void
  onOverview: () => void
  researchError: string | null
} {
  const [selected, setSelected] = useTabValue('idea-conversation', savedConversationSchema, null)
  const [mode, setMode] = useTabValue('idea-view', viewModeSchema, 'discussion')
  const [source, setSource] = useState<IdeaSource | null>(null)
  const [findingSource, setFindingSource] = useState<IdeaSource | null>(null)
  const [researchError, setResearchError] = useState<string | null>(null)
  const researchPending = useRef(false)
  const [dialog, setDialog] = useState<IdeaDialogKind | null>(null)
  const supporting = useSupportingPanel()
  const showPanel = (id: string, title: string): void =>
    supporting.show({ id, title, content: null })
  const conversations = props.conversations.filter((conversation) =>
    props.idea.conversationIds.includes(conversation.id)
  )
  const selectedId =
    selected && props.idea.conversationIds.includes(selected)
      ? selected
      : props.idea.conversationIds[0]
  const discovery = useIdeaDiscussion(props.idea, conversations, selectedId)
  const onSource = (source: IdeaSource): void => {
    setSource({ ...source })
    setDialog(null)
    setSelected(source.conversationId)
    setMode('discussion')
  }
  const onDialog = (dialog: IdeaDialogKind): void => {
    const conversation =
      conversations.find(
        (record) =>
          record.id === selectedId && record.turns.some((turn) => turn.status === 'completed')
      ) ??
      conversations
        .filter((record) => record.turns.some((turn) => turn.status === 'completed'))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
    const turn = conversation?.turns.findLast((turn) => turn.status === 'completed')
    const message = turn?.messages.findLast((message) => message.role === 'assistant')
    setFindingSource(
      dialog === 'finding' && turn && message
        ? { conversationId: conversation!.id, turnId: turn.id, messageId: message.id }
        : null
    )
    setDialog(dialog)
  }
  const onSelect = (id: string): void => {
    setSelected(id)
    setSource(null)
    setMode('discussion')
  }
  const startResearch = async (
    question?: IdeaWorkspaceContext['idea']['questions'][number]
  ): Promise<void> => {
    if (researchPending.current) return
    researchPending.current = true
    setResearchError(null)
    try {
      const reply = await props.state.request({
        action: 'focus',
        ideaId: props.idea.id,
        ...(question ? { title: question.text.slice(0, 200) } : {})
      })
      if (!reply) return
      const id = reply.find((idea) => idea.id === props.idea.id)!.conversationIds.at(-1)!
      onSelect(id)
      if (question) {
        const target = conversations.find((conversation) => conversation.id === selectedId)?.target
        if (target) {
          const selection = await window.api.conversations.request({
            action: 'selectTarget',
            conversationId: id,
            target
          })
          if (!selection.ok) throw new Error(selection.error)
        }
        const sent = await window.api.conversations.request({
          action: 'send',
          conversationId: id,
          prompt: question.text,
          permission: 'restricted'
        })
        if (!sent.ok) throw new Error(sent.error)
      }
    } catch (cause) {
      setResearchError(cause instanceof Error ? cause.message : 'Could not start research.')
    } finally {
      researchPending.current = false
    }
  }
  const onFinding = (turn: ConversationTurn): void => {
    const message = turn.messages.findLast((message) => message.role === 'assistant')
    if (message) {
      setFindingSource({ conversationId: selectedId, turnId: turn.id, messageId: message.id })
      setDialog('finding')
    }
  }
  const sidebar: IdeaSidebarContext = {
    ...props,
    conversationId: selectedId,
    discovery,
    onResearchQuestion: (question) => void startResearch(question),
    conversations,
    onSource,
    onDialog,
    onSpecification: () => setMode('specification'),
    onDecisions: () => showPanel('idea-decisions', 'Decisions')
  }
  return {
    sidebar,
    researchError,
    discussion: {
      ...props,
      conversations,
      selectedId,
      onSelect,
      source,
      onFinding,
      onResearch: () => void startResearch(),
      onSpecification: () => setMode('specification')
    },
    mode,
    setMode,
    dialog,
    findingSource,
    onClose: () => setDialog(null),
    onOverview: () => showPanel('idea-overview', 'Overview')
  }
}

export default function IdeaView(props: IdeaViewProps): React.JSX.Element {
  const panels = useIdeaPanels(props.onSections)
  const workspace = useIdeaWorkspace(props)
  return (
    <main className="flex h-full min-h-0 flex-col gap-3">
      <IdeaHeader
        {...props}
        onDialog={workspace.sidebar.onDialog}
        onOverview={workspace.onOverview}
      />
      {props.state.error && !workspace.dialog && <Text role="alert">{props.state.error}</Text>}
      {workspace.researchError && <Text role="alert">{workspace.researchError}</Text>}
      <IdeaEditor
        delivery={<IdeaDelivery {...props} conversationId={workspace.discussion.selectedId} />}
        mode={workspace.mode}
        conversationId={workspace.discussion.selectedId}
        onDiscussion={() => workspace.setMode('discussion')}
        sidebar={workspace.sidebar}
        discussion={<Discussion {...workspace.discussion} />}
      />
      {createPortal(<IdeaOverview {...workspace.sidebar} />, panels[0])}
      {createPortal(<IdeaDecisions {...workspace.sidebar} />, panels[1])}
      <IdeaDialogs
        {...props}
        conversations={workspace.sidebar.conversations}
        dialog={workspace.dialog}
        source={workspace.findingSource}
        onSource={workspace.sidebar.onSource}
        discovery={workspace.sidebar.discovery}
        onFindingSaved={workspace.sidebar.onDecisions}
        onClose={workspace.onClose}
        onConversation={workspace.discussion.onSelect}
      />
    </main>
  )
}
