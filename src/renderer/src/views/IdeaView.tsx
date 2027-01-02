import { useConversationDetails } from '../components/conversations/useConversationDetails'
import { replyError } from '../../../shared/actionReply'
import { IconButton } from '../components/IconButton'
import { menuItemClass } from '../components/controlClasses'
import { z } from 'zod'
import { IdeaDelivery } from '../components/ideas/IdeaDelivery'
import type { WorkItem } from '../models/WorkItem'
import { Button, Group, Menu, Text, Title } from '@mantine/core'
import {
  ArchiveIcon,
  ArrowLeftIcon,
  ArrowCounterClockwiseIcon,
  CaretDownIcon,
  InfoIcon,
  PencilSimpleIcon,
  PlusIcon,
  ScalesIcon
} from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useIdeaDiscussion } from '../components/ideas/useIdeaDiscussion'
import {
  discussionContextNames,
  discussionContextOf,
  discussionProjectId,
  type DiscussionContext
} from '../../../shared/ideas/discussionContext'
import type { Idea, IdeaSource } from '../../../shared/ideas/ideas'
import type { Conversation, ConversationTurn } from '../../../shared/conversations'
import type { SupportingPanelSection } from '../components/workbench/supportingPanelContext'
import { useSupportingPanel } from '../components/workbench/supportingPanelContext'
import { SupportingPanelMount } from '../components/workbench/SupportingPanelMount'
import {
  ideaTabKeys,
  type IdeaDialogKind,
  type IdeaSidebarProps,
  type IdeaWorkspaceProps
} from '../components/ideas/ideaViewProps'
import { useOpenPlace } from '../components/navigation/placeContext'
import { IdeaOverview, IdeaDecisions } from '../components/ideas/IdeaSidebar'
import { IdeaDialogs } from '../components/ideas/IdeaDialogs'
import { useTabValue } from '../components/workbench/tabContext'
import { savedFlag } from '../utils/savedValues'
import { AssessmentNotice } from '../components/ideas/discussions/AssessmentNotice'
import { discussionName } from '../components/ideas/discussions/discussionName'
import { ContextModeMenu } from '../components/ideas/discussions/ContextModeMenu'
import { NextResearchBaseline } from '../components/ideas/ResearchBaseline'
import { IdeaSpecification } from '../components/ideas/IdeaSpecification'
import { IdeaSpecificationActions } from '../components/ideas/IdeaSpecificationActions'
import ConversationView from './ConversationView'
import type { CreateProject } from '../components/projects/NewProjectModal'

const savedConversationSchema = z.string().nullable()
const viewModeSchema = z.enum(['discussion', 'specification'])
type IdeaViewMode = z.infer<typeof viewModeSchema>

interface IdeaViewProps extends Omit<IdeaWorkspaceProps, 'conversations'> {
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

interface DiscussionProps extends Pick<IdeaWorkspaceProps, 'idea' | 'state' | 'conversations'> {
  conversationId: string
  focusComposer?: boolean
  onComposerFocused?: () => void
  onSelect: (id: string) => void
  onFinding: (turn: ConversationTurn) => void
  onResearch: () => void
  onAssessment: () => void
  onSpecification: () => void
}

function DiscussionEntries({
  idea,
  conversations,
  conversationId,
  onSelect
}: DiscussionProps): React.JSX.Element {
  return (
    <>
      {idea.conversationIds.map((id) => (
        <Menu.Item
          key={id}
          aria-current={conversationId === id ? 'true' : undefined}
          title={discussionName(id, idea, conversations)}
          className={`!text-foreground ${conversationId === id ? '!bg-foreground-secondary/20' : 'hover:!bg-foreground-secondary/10'}`}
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
  const selectedName = discussionName(props.conversationId, props.idea, props.conversations)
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
        <Menu.Item
          className={menuItemClass}
          leftSection={<ScalesIcon aria-hidden size={16} />}
          disabled={props.idea.archived}
          onClick={props.onAssessment}
        >
          {discussionContextNames.independent}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  )
}

function IdeaHeader({
  onDialog,
  onOverview,
  idea,
  state
}: IdeaWorkspaceProps & {
  onDialog: (dialog: IdeaDialogKind) => void
  onOverview: () => void
}): React.JSX.Element {
  return (
    <Group justify="space-between" wrap="nowrap" align="start">
      <Title order={1} size="h3" className="min-w-0">
        {idea.title}
      </Title>
      <Group gap={4} wrap="nowrap" className="shrink-0">
        <IconButton
          label="Idea overview"
          icon={<InfoIcon aria-hidden size={20} />}
          onClick={onOverview}
        />
        <IconButton
          label="Edit Idea"
          icon={<PencilSimpleIcon aria-hidden size={20} />}
          disabled={idea.archived}
          onClick={() => onDialog('edit')}
        />
        <IconButton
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

/** Selects a discussion and shows what its next message knows and reads. */
function DiscussionControls({
  conversation,
  ...props
}: DiscussionProps & { conversation: Conversation | undefined }): React.JSX.Element {
  return (
    <Group gap="xs">
      <ResearchMenu {...props} />
      {conversation && (
        <ContextModeMenu
          key={conversation.id}
          idea={props.idea}
          state={props.state}
          conversation={conversation}
        />
      )}
      {conversation && !props.idea.archived && (
        <NextResearchBaseline
          idea={{
            id: props.idea.id,
            projectId: discussionProjectId(props.idea, conversation)
          }}
          turn={conversation.turns.at(-1)}
        />
      )}
    </Group>
  )
}

function Discussion(props: DiscussionProps): React.JSX.Element {
  const conversation = props.conversations.find(
    (conversation) => conversation.id === props.conversationId
  )
  return (
    <section aria-label="Idea discovery" className="flex h-full min-h-0 flex-col gap-2">
      <DiscussionControls {...props} conversation={conversation} />
      {conversation && (
        <AssessmentNotice
          idea={props.idea}
          state={props.state}
          conversations={props.conversations}
          conversation={conversation}
        />
      )}
      {props.idea.archived && <Text>This Idea is archived. Reopen it to continue discussion.</Text>}
      {!conversation?.turns.length && (
        <Text size="sm" className="!text-foreground-secondary">
          {conversation && discussionContextOf(conversation).mode === 'independent'
            ? 'Ask for a second opinion. The agent knows the objective, but nothing from your other discussions, findings, questions or decisions.'
            : 'Describe what you want to change and explore it here. When you are ready, draft a specification from this discussion. Saving individual findings is optional.'}
        </Text>
      )}
      <div className="min-h-0 flex-1">
        <ConversationView
          key={props.conversationId}
          conversationId={props.conversationId}
          advisory
          disabled={props.idea.archived}
          focusComposer={props.focusComposer}
          onComposerFocused={props.onComposerFocused}
          onConversationChange={() => {}}
          onOpenWorkItem={() => {}}
          onSaveFinding={props.onFinding}
          resultActions={
            <IdeaSpecificationActions
              idea={props.idea}
              conversations={props.conversations}
              onOpen={props.onSpecification}
            />
          }
        />
      </div>
    </section>
  )
}

function IdeaEditor({
  mode,
  onDiscussion,
  specification,
  discussion,
  delivery
}: {
  delivery: React.ReactNode
  mode: IdeaViewMode
  onDiscussion: () => void
  specification: React.ReactNode
  discussion: React.ReactNode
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
        {specification}
        {delivery}
      </section>
    </>
  )
}

interface IdeaWorkspace extends Pick<
  IdeaSidebarProps,
  'conversations' | 'conversationId' | 'discovery' | 'onSource' | 'onDialog'
> {
  mode: IdeaViewMode
  setMode: (mode: IdeaViewMode) => void
  dialog: IdeaDialogKind | null
  findingSource: IdeaSource | null
  researchError: string | null
  onSelect: (conversationId: string) => void
  onFinding: (turn: ConversationTurn) => void
  onResearch: (question?: Idea['questions'][number]) => void
  onAssessment: () => void
  onDecisions: () => void
  onClose: () => void
  onOverview: () => void
}

function useIdeaWorkspace(props: IdeaViewProps): IdeaWorkspace {
  const [selected, setSelected] = useTabValue(
    ideaTabKeys.conversation,
    savedConversationSchema,
    null
  )
  const [mode, setMode] = useTabValue(ideaTabKeys.view, viewModeSchema, 'discussion')
  const openPlace = useOpenPlace()
  const [findingSource, setFindingSource] = useState<IdeaSource | null>(null)
  const [researchError, setResearchError] = useState<string | null>(null)
  const researchPending = useRef(false)
  const [dialog, setDialog] = useState<IdeaDialogKind | null>(null)
  const supporting = useSupportingPanel()
  const showPanel = (id: string, title: string): void =>
    supporting.show({ id, title, content: null })
  const conversations = useConversationDetails(props.idea.conversationIds)
  const conversationId =
    selected && props.idea.conversationIds.includes(selected)
      ? selected
      : props.idea.conversationIds[0]
  const discovery = useIdeaDiscussion(props.idea, conversations, conversationId)
  const onSource = (source: IdeaSource): void => {
    setDialog(null)
    void openPlace({ kind: 'message', ...source })
  }
  const onDialog = (dialog: IdeaDialogKind): void => {
    const conversation =
      conversations.find(
        (record) =>
          record.id === conversationId && record.turns.some((turn) => turn.status === 'completed')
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
    setMode('discussion')
  }
  const startResearch = async (
    question?: Idea['questions'][number],
    context?: DiscussionContext
  ): Promise<void> => {
    if (researchPending.current) return
    researchPending.current = true
    setResearchError(null)
    return await (async () => {
      const reply = await props.state.request({
        action: 'startDiscussion',
        ideaId: props.idea.id,
        context,
        ...(question
          ? {
              title: question.text.slice(0, 200),
              target: conversations.find(({ id }) => id === conversationId)?.target ?? undefined
            }
          : {})
      })
      if (!reply) return
      onSelect(reply.conversationId)
      if (!question) return
      const sent = await window.api.conversations.request({
        action: 'send',
        conversationId: reply.conversationId,
        prompt: question.text,
        permission: 'restricted'
      })
      setResearchError(replyError(sent))
    })()
      .catch(() => {
        setResearchError('Could not start research.')
      })
      .finally(() => {
        researchPending.current = false
      })
  }
  const onFinding = (turn: ConversationTurn): void => {
    const message = turn.messages.findLast((message) => message.role === 'assistant')
    if (message) {
      setFindingSource({ conversationId: conversationId, turnId: turn.id, messageId: message.id })
      setDialog('finding')
    }
  }
  return {
    conversations,
    conversationId,
    discovery,
    mode,
    setMode,
    dialog,
    findingSource,
    researchError,
    onSource,
    onDialog,
    onSelect,
    onFinding,
    onResearch: (question) => void startResearch(question),
    onAssessment: () => void startResearch(undefined, { mode: 'independent', project: true }),
    onDecisions: () => showPanel('idea-decisions', 'Decisions'),
    onClose: () => setDialog(null),
    onOverview: () => showPanel('idea-overview', 'Overview')
  }
}

export default function IdeaView(props: IdeaViewProps): React.JSX.Element {
  const panels = useIdeaPanels(props.onSections)
  const { idea, state, projects } = props
  const workspace = useIdeaWorkspace(props)
  const [focusComposer, setFocusComposer] = useTabValue(ideaTabKeys.focusComposer, savedFlag, false)
  const { conversations, conversationId, discovery, onSource, onDialog } = workspace
  const onSpecification = (): void => workspace.setMode('specification')
  return (
    <main className="flex h-full min-h-0 flex-col gap-3">
      <IdeaHeader
        {...props}
        conversations={conversations}
        onDialog={onDialog}
        onOverview={workspace.onOverview}
      />
      {state.error && !workspace.dialog && <Text role="alert">{state.error}</Text>}
      {workspace.researchError && <Text role="alert">{workspace.researchError}</Text>}
      <IdeaEditor
        delivery={
          <IdeaDelivery
            {...props}
            conversations={conversations}
            conversationId={conversationId}
            onSource={onSource}
          />
        }
        mode={workspace.mode}
        onDiscussion={() => workspace.setMode('discussion')}
        specification={
          <IdeaSpecification
            onQuestion={(id) => {
              workspace.onOverview()
              requestAnimationFrame(() => {
                const question = panels[0].querySelector<HTMLDetailsElement>(
                  `[data-question="${id}"]`
                )
                if (!question) return
                question.open = true
                question.scrollIntoView({ block: 'center' })
                question.querySelector('summary')?.focus()
              })
            }}
            {...{ idea, state, conversations, conversationId, onSource }}
            active={workspace.mode === 'specification'}
          />
        }
        discussion={
          <Discussion
            {...{ idea, state, conversations, conversationId, onSpecification }}
            focusComposer={focusComposer && workspace.mode === 'discussion'}
            onComposerFocused={() => setFocusComposer(false)}
            onSelect={workspace.onSelect}
            onFinding={workspace.onFinding}
            onResearch={() => workspace.onResearch()}
            onAssessment={workspace.onAssessment}
          />
        }
      />
      {createPortal(
        <IdeaOverview
          {...{ idea, state, projects, conversations, conversationId, discovery }}
          {...{ onSource, onDialog, onSpecification }}
          onCreateProject={props.onCreateProject}
          onResearchQuestion={workspace.onResearch}
        />,
        panels[0]
      )}
      {createPortal(
        <IdeaDecisions {...{ idea, state, conversations, discovery, onSource, onDialog }} />,
        panels[1]
      )}
      <IdeaDialogs
        {...{ idea, state, projects, conversations, discovery, onSource }}
        dialog={workspace.dialog}
        source={workspace.findingSource}
        onFindingSaved={workspace.onDecisions}
        onClose={workspace.onClose}
      />
    </main>
  )
}
