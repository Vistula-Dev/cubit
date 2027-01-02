import { describeSources } from './describeSources'
import { ReviewSources } from './ReviewSources'
import { useSpecificationSources } from './useSpecificationSources'
import { includedDiscussions } from '../../../../shared/ideas/specificationSources'
import { useMemo, useState } from 'react'
import { Button, Group, Menu, Stack, Text, Title } from '@mantine/core'
import {
  ArrowCounterClockwiseIcon,
  CheckIcon,
  DotsThreeIcon,
  FolderSimpleIcon,
  MagnifyingGlassIcon,
  PencilSimpleIcon,
  PlusIcon,
  XIcon
} from '@phosphor-icons/react'
import type { IdeaSidebarProps } from './ideaViewProps'
import { isSuggestedAnswerDismissed, type Idea } from '../../../../shared/ideas/ideas'
import {
  DiscussionRefresh,
  SuggestedFindings,
  SuggestedQuestions
} from './IdeaDiscussionSuggestions'
import { AnswerEditor } from './AnswerEditor'
import { SuggestedAnswer, type SuggestedAnswerCandidate } from './SuggestedAnswer'
import {
  emptyQuestionAnswerDraft,
  findNextUnansweredQuestionId,
  flushOrClearDraft,
  hasQuestionAnswerDraft,
  questionAnswerDraftKey,
  questionAnswerDraftSchema,
  type QuestionAnswerDraft
} from './answerEditorModel'
import { useSelectedSuggestion } from './useIdeaDiscussion'
import { SourceLinks } from './IdeaSources'
import { FindingSources } from './ResearchBaseline'
import { IconButton } from '../IconButton'
import { IdeaProjectCreator } from './IdeaProjectCreator'
import {
  ideaDiscussionBytes,
  ideaDiscussionMaxBytes
} from '../../../../shared/ideas/ideaDiscussionSize'
import { IdeaDiscussionLimitNotice } from './IdeaDiscussionLimitNotice'
import { buttonClass, secondaryClass } from '../controlClasses'
import { useDurableDraft, type DurableDraftResult } from '../drafts/useDurableDraft'

function QuestionDraftPreview({
  text,
  sources,
  conversations,
  onSource
}: Pick<IdeaSidebarProps, 'conversations' | 'onSource'> & {
  text: string
  sources: Idea['questions'][number]['answerSources']
}): React.JSX.Element {
  return (
    <Stack gap={4} mt="xs" className="rounded border border-foreground-secondary/20 p-2">
      <Text size="xs" className="!text-foreground-secondary">
        Draft answer
      </Text>
      <Text size="sm" className="whitespace-pre-wrap break-words">
        {text}
      </Text>
      {sources && sources.length > 0 && (
        <SourceLinks sources={sources} conversations={conversations} onSource={onSource} />
      )}
    </Stack>
  )
}

function QuestionActionRow({
  question,
  archived,
  onStartEdit,
  onResearchQuestion
}: {
  question: Idea['questions'][number]
  archived: boolean
  onStartEdit: () => void
  onResearchQuestion: (question: Idea['questions'][number]) => void
}): React.JSX.Element {
  return (
    <Group gap="xs" mt="xs">
      <Button className={secondaryClass} size="xs" disabled={archived} onClick={onStartEdit}>
        {question.answer ? 'Edit answer' : 'Answer'}
      </Button>
      <IconButton
        label="Research this question"
        icon={<MagnifyingGlassIcon aria-hidden size={16} />}
        disabled={archived}
        onClick={() => onResearchQuestion(question)}
      />
    </Group>
  )
}

function QuestionSavedAnswer({
  question,
  conversations,
  onSource
}: Pick<IdeaSidebarProps, 'conversations' | 'onSource'> & {
  question: Idea['questions'][number]
}): React.JSX.Element | null {
  if (!question.answer) return null
  return (
    <Stack gap={4} mt="xs">
      <Text size="sm" className="whitespace-pre-wrap break-words">
        Answer: {question.answer}
      </Text>
      {question.answerSources && question.answerSources.length > 0 && (
        <SourceLinks
          sources={question.answerSources}
          conversations={conversations}
          onSource={onSource}
        />
      )}
    </Stack>
  )
}

interface QuestionAnswerProps extends Pick<
  IdeaSidebarProps,
  'idea' | 'state' | 'conversations' | 'discovery' | 'onSource' | 'onResearchQuestion'
> {
  question: Idea['questions'][number]
  editing: boolean
  focusNonce: number
  hasNextUnanswered: boolean
  onStartEdit: () => void
  onLeaveEdit: () => void
  onSavedAndNext: () => void
}

interface QuestionAnswerView {
  draft: DurableDraftResult<QuestionAnswerDraft>
  hasDraft: boolean
  isOpen: boolean
  candidate: SuggestedAnswerCandidate | undefined
  toggleSummary: (event: React.MouseEvent<HTMLElement>) => void
  markOpened: () => void
  startEdit: () => void
  finishSave: () => void
  finishSaveAndNext: () => void
  editSuggested: (suggested: SuggestedAnswerCandidate) => void
  confirmSuggested: () => Promise<void>
}

function useQuestionAnswerState({
  question,
  idea,
  discovery,
  editing,
  onStartEdit,
  onLeaveEdit,
  onSavedAndNext
}: QuestionAnswerProps): QuestionAnswerView {
  const [openPreference, setOpenPreference] = useState<boolean | null>(null)
  const draftOwner = useMemo(
    () => ({
      kind: 'idea' as const,
      title: question.text.slice(0, 500),
      ideaId: idea.id,
      ...(idea.projectId ? { projectId: idea.projectId } : {})
    }),
    [idea.id, idea.projectId, question.text]
  )
  const draft = useDurableDraft(
    questionAnswerDraftKey(idea.id, question.id),
    questionAnswerDraftSchema,
    emptyQuestionAnswerDraft,
    draftOwner
  )
  const [selectedId] = useSelectedSuggestion()
  const candidate = !question.answer
    ? discovery.suggestions?.answers.find(
        (answer) => answer.questionId === question.id && !isSuggestedAnswerDismissed(idea, answer)
      )
    : undefined
  const hasDraft = hasQuestionAnswerDraft(draft.value, question.answer)
  const isOpen =
    editing || (openPreference ?? (hasDraft || Boolean(candidate && selectedId === candidate.id)))

  return {
    draft,
    hasDraft,
    isOpen,
    candidate,
    toggleSummary: (event: React.MouseEvent<HTMLElement>) => {
      event.preventDefault()
      if (editing) {
        flushOrClearDraft(draft, draft.value.text)
        onLeaveEdit()
        setOpenPreference(false)
        return
      }
      setOpenPreference(!isOpen)
    },
    markOpened: () => setOpenPreference(true),
    startEdit: () => {
      setOpenPreference(true)
      onStartEdit()
    },
    finishSave: () => {
      setOpenPreference(true)
      onLeaveEdit()
    },
    finishSaveAndNext: () => {
      setOpenPreference(true)
      onSavedAndNext()
    },
    editSuggested: (suggested: SuggestedAnswerCandidate) => {
      draft.setValue({
        text: suggested.answer,
        baseAnswer: question.answer,
        sources: suggested.sources
      })
      setOpenPreference(true)
      onStartEdit()
    },
    confirmSuggested: async () => {
      await draft.clear()
      onLeaveEdit()
    }
  }
}

function QuestionReadView({
  entry,
  view,
  suggested
}: {
  entry: QuestionAnswerProps
  view: QuestionAnswerView
  suggested: React.ReactNode
}): React.JSX.Element {
  return (
    <>
      <QuestionSavedAnswer
        question={entry.question}
        conversations={entry.conversations}
        onSource={entry.onSource}
      />
      {view.hasDraft && (
        <QuestionDraftPreview
          text={view.draft.value.text}
          sources={view.draft.value.sources}
          conversations={entry.conversations}
          onSource={entry.onSource}
        />
      )}
      {suggested}
      <QuestionActionRow
        question={entry.question}
        archived={entry.idea.archived}
        onStartEdit={view.startEdit}
        onResearchQuestion={entry.onResearchQuestion}
      />
    </>
  )
}

function QuestionAnswer(props: QuestionAnswerProps): React.JSX.Element {
  const { question, idea, state, conversations, onSource, editing } = props
  const view = useQuestionAnswerState(props)
  const suggested = view.candidate ? (
    <SuggestedAnswer
      answer={view.candidate}
      currentTarget={props.discovery.stage.target}
      idea={idea}
      state={state}
      conversations={conversations}
      onSource={onSource}
      onEdit={view.editSuggested}
      onConfirmed={view.confirmSuggested}
    />
  ) : null
  return (
    <details
      data-question={question.id}
      open={view.isOpen}
      onToggle={(event) => {
        if (event.currentTarget.open && !view.isOpen) view.markOpened()
      }}
      className="border-b border-foreground-secondary/20 pb-3"
    >
      <summary className="cursor-pointer text-sm" onClick={view.toggleSummary}>
        {question.text}
        {question.blocking && !question.answer ? ' · Blocks review' : ''}
        {view.hasDraft ? ' · Draft answer' : ''}
      </summary>
      {editing ? (
        <AnswerEditor
          question={question}
          idea={idea}
          state={state}
          conversations={conversations}
          onSource={onSource}
          draft={view.draft}
          hasNextUnanswered={props.hasNextUnanswered}
          autoFocusNonce={props.focusNonce}
          suggestedAnswer={suggested}
          onLeave={props.onLeaveEdit}
          onSaved={view.finishSave}
          onSavedAndNext={view.finishSaveAndNext}
        />
      ) : (
        <QuestionReadView entry={props} view={view} suggested={suggested} />
      )}
    </details>
  )
}

function QuestionListHeader({
  archived,
  onAdd
}: {
  archived: boolean
  onAdd: () => void
}): React.JSX.Element {
  return (
    <Group justify="space-between">
      <Title order={3} size="h5">
        Open questions
      </Title>
      <IconButton
        label="Add question"
        icon={<PlusIcon aria-hidden size={16} />}
        disabled={archived}
        onClick={onAdd}
      />
    </Group>
  )
}

function QuestionList(
  props: Pick<
    IdeaSidebarProps,
    | 'idea'
    | 'state'
    | 'conversations'
    | 'discovery'
    | 'onSource'
    | 'onDialog'
    | 'onResearchQuestion'
  >
): React.JSX.Element {
  const { idea, state, conversations, discovery, onSource } = props
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null)
  const [focusNonce, setFocusNonce] = useState(0)
  const suggestion = { idea, state, conversations, discovery, onSource }
  const startEditing = (questionId: string): void => {
    setEditingQuestionId(questionId)
    setFocusNonce((current) => current + 1)
  }
  const stopEditing = (questionId: string): void => {
    setEditingQuestionId((current) => (current === questionId ? null : current))
  }
  const advance = (questionId: string): void => {
    const target = findNextUnansweredQuestionId(idea.questions, questionId)
    setEditingQuestionId(target)
    if (target) setFocusNonce((current) => current + 1)
  }
  return (
    <Stack gap="sm">
      <QuestionListHeader archived={idea.archived} onAdd={() => props.onDialog('question')} />
      {!idea.questions.length && (
        <Text size="sm" className="!text-foreground-secondary">
          No tracked questions yet.
        </Text>
      )}
      {idea.questions.map((question) => (
        <QuestionAnswer
          key={question.id}
          question={question}
          {...suggestion}
          editing={editingQuestionId === question.id}
          focusNonce={editingQuestionId === question.id ? focusNonce : 0}
          hasNextUnanswered={findNextUnansweredQuestionId(idea.questions, question.id) !== null}
          onStartEdit={() => startEditing(question.id)}
          onLeaveEdit={() => stopEditing(question.id)}
          onSavedAndNext={() => advance(question.id)}
          onResearchQuestion={props.onResearchQuestion}
        />
      ))}
      <SuggestedQuestions {...suggestion} />
    </Stack>
  )
}

/** Shows before the first draft what it would be generated from, and lets the user change it. */
function NextDraftSources(
  props: Pick<IdeaSidebarProps, 'idea' | 'state' | 'conversations'>
): React.JSX.Element {
  const reply = useSpecificationSources(props.idea, props.conversations)
  return (
    <>
      {reply?.ok && !props.idea.revisions.length && (
        <Text size="xs" className="!text-foreground-secondary">
          {describeSources(reply.specificationSources)}
        </Text>
      )}
      <ReviewSources {...props} />
    </>
  )
}

function IdeaNextStep({
  idea,
  state,
  conversations,
  onSpecification
}: Pick<
  IdeaSidebarProps,
  'idea' | 'state' | 'conversations' | 'onSpecification'
>): React.JSX.Element {
  const revision = idea.revisions.at(-1)
  const blocking = idea.questions.filter((question) => question.blocking && !question.answer).length
  const discussed = conversations.some((conversation) =>
    conversation.turns.some((turn) => turn.status === 'completed')
  )
  const discussionBytes = ideaDiscussionBytes(includedDiscussions(idea, conversations))
  return (
    <Stack gap="xs">
      <Title order={3} size="h5">
        Specification
      </Title>
      <Text size="sm" className="!text-foreground-secondary">
        {revision
          ? `Revision ${revision.number} · ${revision.reviewedAt ? 'Reviewed' : 'Draft'}`
          : discussed
            ? 'No saved specification yet.'
            : 'Start with a conversation about your idea.'}
      </Text>
      <IdeaDiscussionLimitNotice bytes={discussionBytes} />
      {blocking > 0 && (
        <Text size="xs">
          {blocking} open question{blocking === 1 ? '' : 's'} block review.
        </Text>
      )}
      {(!idea.archived || revision) && (
        <Button
          radius="xl"
          className="!bg-background !text-foreground hover:!bg-foreground/10 disabled:!opacity-50"
          disabled={!revision && (!discussed || discussionBytes > ideaDiscussionMaxBytes)}
          onClick={onSpecification}
        >
          {revision ? 'Open specification' : 'Draft specification'}
        </Button>
      )}
      {discussed && !idea.archived && (
        <NextDraftSources idea={idea} state={state} conversations={conversations} />
      )}
    </Stack>
  )
}

function IdeaIdentity({
  idea,
  projects,
  conversations,
  conversationId,
  discovery,
  onDialog,
  onCreateProject
}: Pick<
  IdeaSidebarProps,
  | 'idea'
  | 'projects'
  | 'conversations'
  | 'conversationId'
  | 'discovery'
  | 'onDialog'
  | 'onCreateProject'
>): React.JSX.Element {
  const project = projects.find((project) => project.id === idea.projectId)
  return (
    <>
      <Stack gap={4}>
        <Group justify="space-between">
          <Title order={3} size="h5">
            Objective
          </Title>
          <IconButton
            label="Edit objective"
            icon={<PencilSimpleIcon aria-hidden size={16} />}
            disabled={idea.archived}
            onClick={() => onDialog('edit')}
          />
        </Group>
        <Text size="sm">{idea.objective}</Text>
      </Stack>
      <Stack gap={4}>
        <Group justify="space-between">
          <Title order={3} size="h5">
            Project
          </Title>
          <IconButton
            label={project ? 'Change Project' : 'Attach Project'}
            icon={<FolderSimpleIcon aria-hidden size={16} />}
            disabled={idea.archived || !projects.length}
            onClick={() => onDialog('project')}
          />
        </Group>
        <Text size="sm">{project?.name ?? 'No project attached'}</Text>
        {!idea.projectId && (
          <IdeaProjectCreator
            idea={idea}
            conversations={conversations}
            conversationId={conversationId}
            discovery={discovery}
            onCreateProject={onCreateProject}
          />
        )}
      </Stack>
    </>
  )
}

export function IdeaOverview(props: IdeaSidebarProps): React.JSX.Element {
  const { idea, state, conversations, discovery, onSource } = props
  return (
    <Stack gap="lg" aria-label="Idea overview">
      <IdeaNextStep
        idea={idea}
        state={state}
        conversations={conversations}
        onSpecification={props.onSpecification}
      />
      <DiscussionRefresh discovery={discovery} idea={idea} />
      <IdeaIdentity
        idea={idea}
        projects={props.projects}
        conversations={conversations}
        conversationId={props.conversationId}
        discovery={discovery}
        onDialog={props.onDialog}
        onCreateProject={props.onCreateProject}
      />
      <QuestionList
        idea={idea}
        state={state}
        conversations={conversations}
        discovery={discovery}
        onSource={onSource}
        onDialog={props.onDialog}
        onResearchQuestion={props.onResearchQuestion}
      />
    </Stack>
  )
}

function FindingStatusMenu({
  finding,
  disabled,
  onDecide
}: {
  finding: Idea['findings'][number]
  disabled: boolean
  onDecide: (status: Idea['findings'][number]['status']) => void
}): React.JSX.Element {
  return (
    <Menu>
      <Menu.Target>
        <Button
          variant="subtle"
          className="!text-foreground self-start hover:!bg-background-secondary"
          size="compact-xs"
          disabled={disabled}
          rightSection={<DotsThreeIcon size={14} />}
        >
          Change status
        </Button>
      </Menu.Target>
      <Menu.Dropdown className="!bg-background-secondary !border-foreground-secondary/20">
        <Menu.Item
          className="!text-foreground hover:!bg-background-secondary"
          onClick={() => onDecide('proposed')}
        >
          Leave unresolved
        </Menu.Item>
        <Menu.Item
          className="!text-foreground hover:!bg-background-secondary"
          onClick={() => onDecide(finding.status === 'adopted' ? 'rejected' : 'adopted')}
        >
          {finding.status === 'adopted' ? 'Reject finding' : 'Adopt decision'}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  )
}

function FindingActions({
  finding,
  idea,
  state
}: { finding: Idea['findings'][number] } & Pick<
  IdeaSidebarProps,
  'idea' | 'state'
>): React.JSX.Element {
  const decide = (status: Idea['findings'][number]['status']): void => {
    void state.request({ action: 'decide', ideaId: idea.id, findingId: finding.id, status })
  }
  return finding.status === 'proposed' ? (
    <Group gap="xs">
      <Button
        className={buttonClass}
        size="xs"
        disabled={idea.archived}
        onClick={() => decide('adopted')}
        leftSection={<CheckIcon aria-hidden size={14} />}
      >
        Adopt decision
      </Button>
      <Button
        variant="subtle"
        className="!text-foreground hover:!bg-background-secondary"
        size="xs"
        disabled={idea.archived}
        onClick={() => decide('rejected')}
        leftSection={<XIcon aria-hidden size={14} />}
      >
        Reject
      </Button>
    </Group>
  ) : finding.status === 'adopted' ? (
    <Group gap={2}>
      <IconButton
        label="Leave unresolved"
        icon={<ArrowCounterClockwiseIcon aria-hidden size={16} />}
        disabled={idea.archived}
        onClick={() => decide('proposed')}
      />
      <IconButton
        label="Reject finding"
        icon={<XIcon aria-hidden size={16} />}
        disabled={idea.archived}
        onClick={() => decide('rejected')}
      />
    </Group>
  ) : (
    <FindingStatusMenu finding={finding} disabled={idea.archived} onDecide={decide} />
  )
}

type FindingProps = Pick<IdeaSidebarProps, 'idea' | 'state' | 'conversations' | 'onSource'>

function FindingCard({
  finding,
  idea,
  state,
  conversations,
  onSource
}: { finding: Idea['findings'][number] } & FindingProps): React.JSX.Element {
  return (
    <Stack gap="xs" className="border-b border-foreground-secondary/20 pb-4">
      <Text className="whitespace-pre-wrap" size="sm">
        {finding.text}
      </Text>
      <FindingSources sources={finding.sources} conversations={conversations} onSource={onSource} />
      <FindingActions finding={finding} idea={idea} state={state} />
    </Stack>
  )
}

function FindingGroup({
  status,
  title,
  ...props
}: {
  status: Idea['findings'][number]['status']
  title: string
} & FindingProps): React.JSX.Element | null {
  const findings = props.idea.findings.filter((finding) => finding.status === status)
  return findings.length ? (
    <Stack gap="sm">
      <Title order={3} size="h5">
        {title}
      </Title>
      {findings.map((finding) => (
        <FindingCard key={finding.id} finding={finding} {...props} />
      ))}
    </Stack>
  ) : null
}

export function IdeaDecisions({
  idea,
  state,
  conversations,
  discovery,
  onSource,
  onDialog
}: FindingProps & Pick<IdeaSidebarProps, 'discovery' | 'onDialog'>): React.JSX.Element {
  const finding = { idea, state, conversations, onSource }
  return (
    <Stack gap="lg" aria-label="Idea decisions">
      <DiscussionRefresh discovery={discovery} idea={idea} />
      {!idea.findings.length && (
        <Text size="sm">
          Findings from your discussion appear here. Keep what matters, then adopt decisions you
          agree with.
        </Text>
      )}
      <FindingGroup {...finding} status="adopted" title="Decisions" />
      <FindingGroup {...finding} status="proposed" title="Findings to review" />
      <SuggestedFindings {...finding} discovery={discovery} />
      {idea.findings.some((finding) => finding.status === 'rejected') && (
        <details>
          <summary className="cursor-pointer text-sm text-foreground-secondary">
            Rejected findings (
            {idea.findings.filter((finding) => finding.status === 'rejected').length})
          </summary>
          <FindingGroup {...finding} status="rejected" title="Rejected findings" />
        </details>
      )}
      <Button
        variant="subtle"
        className="!text-foreground self-start hover:!bg-background-secondary"
        disabled={
          idea.archived ||
          !conversations.some((conversation) =>
            conversation.turns.some(
              (turn) =>
                turn.status === 'completed' &&
                turn.messages.some((message) => message.role === 'assistant')
            )
          )
        }
        onClick={() => onDialog('finding')}
        leftSection={<PlusIcon aria-hidden size={16} />}
      >
        Save a reply
      </Button>
    </Stack>
  )
}
