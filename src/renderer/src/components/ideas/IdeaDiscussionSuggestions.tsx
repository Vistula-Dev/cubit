import {
  ArrowClockwiseIcon,
  DotsThreeIcon,
  LockSimpleIcon,
  PencilSimpleIcon,
  PlusIcon,
  XIcon
} from '@phosphor-icons/react'
import { useRef, useState } from 'react'
import { Button, Checkbox, Group, Menu, Stack, Text, Textarea, Tooltip } from '@mantine/core'
import type {
  IdeaSource,
  SuggestedFinding as SuggestedFindingRecord,
  SuggestedQuestion as SuggestedQuestionRecord,
  SuggestionProvenance
} from '../../../../shared/ideas/ideas'
import type { IdeaSidebarProps, IdeaSourceProps, IdeaSuggestionProps } from './ideaViewProps'
import {
  useSelectedSuggestion,
  useSuggestionDraft,
  type SuggestionDraftEdit
} from './useIdeaDiscussion'
import { SourceLinks } from './IdeaSources'
import { IconButton } from '../IconButton'
import { StageModelSelect } from './StageModelSelect'
import { SuggestionModelLabel, SuggestionStatus } from './SuggestionStatus'
import { inputClasses } from '../controlClasses'

type SuggestionsProps = IdeaSuggestionProps & Pick<IdeaSidebarProps, 'discovery'>

function suggestionCardClass(selected: boolean): string {
  return selected
    ? 'rounded-md border border-foreground-secondary/50 bg-foreground/5 p-2'
    : 'border-b border-foreground-secondary/20 pb-3'
}

function ExtractionControls({
  disabled,
  onExtract,
  onReanalyze
}: {
  disabled: boolean
  onExtract: () => void
  onReanalyze: () => void
}): React.JSX.Element {
  return (
    <Group gap={2} wrap="nowrap">
      <IconButton
        label="Extract new suggestions"
        icon={<ArrowClockwiseIcon aria-hidden size={16} />}
        className="!text-foreground"
        disabled={disabled}
        onClick={onExtract}
      />
      <Menu position="bottom-end">
        <Menu.Target>
          <IconButton
            label="More extraction actions"
            icon={<DotsThreeIcon aria-hidden size={16} />}
            className="!text-foreground"
            disabled={disabled}
          />
        </Menu.Target>
        <Menu.Dropdown className="!border-foreground-secondary/20 !bg-background-secondary">
          <Menu.Item
            className="!text-foreground hover:!bg-foreground/10"
            disabled={disabled}
            onClick={onReanalyze}
          >
            Reanalyze everything
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </Group>
  )
}

export function DiscussionRefresh({
  discovery,
  idea
}: Pick<IdeaSidebarProps, 'discovery' | 'idea'>): React.JSX.Element {
  const pickerRef = useRef<HTMLButtonElement>(null)
  const extractDisabled = idea.archived || discovery.pending || discovery.active
  return (
    <Stack gap="xs">
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <Text size="sm" fw={600}>
          From discussion
        </Text>
        <StageModelSelect
          stage={discovery.stage}
          disabled={idea.archived || discovery.pending}
          triggerRef={pickerRef}
        />
        <ExtractionControls
          disabled={extractDisabled}
          onExtract={() => void discovery.extract('incremental')}
          onReanalyze={() => void discovery.extract('full')}
        />
      </Group>
      <SuggestionStatus
        idea={idea}
        discovery={discovery}
        onChangeModel={() => {
          pickerRef.current?.focus()
          pickerRef.current?.click()
        }}
      />
    </Stack>
  )
}

function SuggestionCard({
  id,
  label,
  heading,
  provenance,
  sources,
  selected,
  onSelect,
  discovery,
  conversations,
  onSource,
  children,
  footer
}: IdeaSourceProps &
  Pick<IdeaSidebarProps, 'discovery'> & {
    id: string
    label?: string
    heading?: string
    provenance: SuggestionProvenance
    sources: IdeaSource[]
    selected: boolean
    onSelect: () => void
    children: React.ReactNode
    footer?: React.ReactNode
  }): React.JSX.Element {
  return (
    <Stack
      role={label ? 'group' : undefined}
      aria-label={label}
      aria-current={selected ? 'true' : undefined}
      data-suggestion-id={id}
      data-selected={selected || undefined}
      gap="xs"
      className={suggestionCardClass(selected)}
      onClick={onSelect}
    >
      {heading ? (
        <Group justify="space-between" gap="xs">
          <Text size="xs" className="!text-foreground-secondary">
            {heading}
          </Text>
          <SuggestionModelLabel provenance={provenance} currentTarget={discovery.stage.target} />
        </Group>
      ) : (
        <SuggestionModelLabel provenance={provenance} currentTarget={discovery.stage.target} />
      )}
      {children}
      <SourceLinks sources={sources} conversations={conversations} onSource={onSource} />
      {footer}
    </Stack>
  )
}

function SuggestionTextDraft({
  label,
  value,
  disabled,
  onChange,
  onCancel,
  children
}: {
  label: string
  value: string
  disabled: boolean
  onChange: (value: string) => void
  onCancel: () => void
  children?: React.ReactNode
}): React.JSX.Element {
  return (
    <Stack gap="xs" className="min-w-0 flex-1" onClick={(event) => event.stopPropagation()}>
      <Textarea
        aria-label={label}
        classNames={inputClasses}
        value={value}
        disabled={disabled}
        autosize
        minRows={2}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
      {children}
      <Group gap="xs">
        <Button
          variant="subtle"
          size="compact-xs"
          className="!text-foreground hover:!bg-foreground/10"
          onClick={onCancel}
        >
          Cancel edit
        </Button>
      </Group>
    </Stack>
  )
}

function SuggestedFindingActions({
  disabled,
  canKeep,
  onEdit,
  onKeep
}: {
  disabled: boolean
  canKeep: boolean
  onEdit: () => void
  onKeep: () => void
}): React.JSX.Element {
  return (
    <Group gap={2} wrap="nowrap" onClick={(event) => event.stopPropagation()}>
      <IconButton
        label="Edit suggested finding"
        icon={<PencilSimpleIcon aria-hidden size={16} />}
        disabled={disabled}
        onClick={onEdit}
      />
      <IconButton
        label="Keep finding"
        icon={<PlusIcon aria-hidden size={16} />}
        disabled={disabled || !canKeep}
        onClick={onKeep}
      />
    </Group>
  )
}

function useFindingKeep(
  finding: SuggestedFindingRecord,
  ideaId: string,
  state: IdeaSidebarProps['state'],
  onSettled: () => void
): { pending: boolean; keep: (text: string) => Promise<void> } {
  const [pending, setPending] = useState(false)
  const keep = async (text: string): Promise<void> => {
    setPending(true)
    return await (async () => {
      const reply = await state.request({
        action: 'propose',
        ideaId,
        text: text.trim(),
        sources: finding.sources,
        suggestionId: finding.id
      })
      if (reply) onSettled()
    })().finally(() => setPending(false))
  }
  return { pending, keep }
}

function SuggestedFinding({
  finding,
  idea,
  state,
  conversations,
  discovery,
  onSource
}: SuggestionsProps & {
  finding: SuggestedFindingRecord
}): React.JSX.Element {
  const [selectedId, selectSuggestion] = useSelectedSuggestion()
  const [draft, setDraft] = useSuggestionDraft(finding.id)
  const [manualEditing, setManualEditing] = useState(false)
  const selected = selectedId === finding.id
  const editing = manualEditing || draft?.text !== undefined
  const draftText = draft?.text ?? finding.text
  const { pending, keep } = useFindingKeep(finding, idea.id, state, () => {
    setManualEditing(false)
    setDraft(null)
    if (selected) selectSuggestion(null)
  })
  return (
    <SuggestionCard
      id={finding.id}
      label={finding.text}
      heading="Suggested finding"
      provenance={finding}
      sources={finding.sources}
      selected={selected}
      onSelect={() => selectSuggestion(finding.id)}
      discovery={discovery}
      conversations={conversations}
      onSource={onSource}
    >
      <Group justify="space-between" align="start" wrap="nowrap">
        {editing ? (
          <SuggestionTextDraft
            label="Edit suggested finding"
            value={draftText}
            disabled={idea.archived || pending}
            onChange={(value) => setDraft({ text: value })}
            onCancel={() => {
              setManualEditing(false)
              setDraft(null)
            }}
          />
        ) : (
          <Text size="sm" className="min-w-0 break-words">
            {finding.text}
          </Text>
        )}
        <SuggestedFindingActions
          disabled={idea.archived || pending}
          canKeep={Boolean(draftText.trim())}
          onEdit={() => {
            selectSuggestion(finding.id)
            setManualEditing(true)
          }}
          onKeep={() => void keep(draftText)}
        />
      </Group>
    </SuggestionCard>
  )
}

export function SuggestedFindings({ discovery, ...props }: SuggestionsProps): React.JSX.Element {
  const findings =
    discovery.suggestions?.findings.filter(
      (candidate) => !props.idea.findings.some((finding) => finding.text === candidate.text)
    ) ?? []
  return (
    <Stack gap="sm">
      {findings.map((finding) => (
        <SuggestedFinding key={finding.id} finding={finding} discovery={discovery} {...props} />
      ))}
    </Stack>
  )
}

function SuggestedQuestionTitle({
  question
}: {
  question: SuggestedQuestionRecord
}): React.JSX.Element {
  return (
    <Group gap={4} wrap="nowrap" className="min-w-0 flex-1">
      <Text size="sm" className="min-w-0 break-words">
        {question.text}
      </Text>
      {question.blocking && (
        <Tooltip
          label="Suggested review blocker"
          classNames={{ tooltip: '!bg-background-secondary !text-foreground' }}
        >
          <span
            role="img"
            aria-label="Suggested review blocker"
            className="inline-flex shrink-0 text-foreground-secondary"
          >
            <LockSimpleIcon aria-hidden size={14} />
          </span>
        </Tooltip>
      )}
    </Group>
  )
}

function QuestionEditFields({
  text,
  blocking,
  disabled,
  onChange,
  onCancel
}: {
  text: string
  blocking: boolean
  disabled: boolean
  onChange: (edit: SuggestionDraftEdit) => void
  onCancel: () => void
}): React.JSX.Element {
  return (
    <SuggestionTextDraft
      label="Edit suggested question"
      value={text}
      disabled={disabled}
      onChange={(nextText) => onChange({ text: nextText, blocking })}
      onCancel={onCancel}
    >
      <Checkbox
        classNames={{
          label: '!text-foreground',
          input: '!bg-background !border-foreground-secondary',
          icon: '!text-foreground'
        }}
        size="xs"
        label="Blocks specification review"
        checked={blocking}
        disabled={disabled}
        onChange={(event) => onChange({ text, blocking: event.currentTarget.checked })}
      />
    </SuggestionTextDraft>
  )
}

function SuggestedQuestionActions({
  disabled,
  canTrack,
  onEdit,
  onTrack,
  onDiscard
}: {
  disabled: boolean
  canTrack: boolean
  onEdit: () => void
  onTrack: () => void
  onDiscard: () => void
}): React.JSX.Element {
  return (
    <Group gap={2} wrap="nowrap" onClick={(event) => event.stopPropagation()}>
      <IconButton
        label="Edit suggested question"
        icon={<PencilSimpleIcon aria-hidden size={16} />}
        disabled={disabled}
        onClick={onEdit}
      />
      <IconButton
        label="Track question"
        icon={<PlusIcon aria-hidden size={16} />}
        disabled={disabled || !canTrack}
        onClick={onTrack}
      />
      <IconButton
        label="Discard suggested question"
        icon={<XIcon aria-hidden size={16} />}
        disabled={disabled}
        onClick={onDiscard}
      />
    </Group>
  )
}

function useQuestionAction(
  question: SuggestedQuestionRecord,
  ideaId: string,
  state: IdeaSidebarProps['state'],
  onSettled: () => void
): {
  pending: boolean
  track: (text: string, blocking: boolean) => Promise<void>
  discard: () => Promise<void>
} {
  const [pending, setPending] = useState(false)
  const run = async (
    request: Parameters<IdeaSidebarProps['state']['request']>[0]
  ): Promise<void> => {
    setPending(true)
    return await (async () => {
      if (await state.request(request)) onSettled()
    })().finally(() => setPending(false))
  }
  return {
    pending,
    track: (text, blocking) =>
      run({
        action: 'addQuestion',
        ideaId,
        text: text.trim(),
        blocking,
        suggestionId: question.id
      }),
    discard: () =>
      run({ action: 'dismissQuestion', ideaId, text: question.text, suggestionId: question.id })
  }
}

function SuggestedQuestion({
  question,
  idea,
  state,
  conversations,
  discovery,
  onSource
}: SuggestionsProps & {
  question: SuggestedQuestionRecord
}): React.JSX.Element {
  const [selectedId, selectSuggestion] = useSelectedSuggestion()
  const [draft, setDraft] = useSuggestionDraft(question.id)
  const [manualEditing, setManualEditing] = useState(false)
  const selected = selectedId === question.id
  const editing = manualEditing || draft?.text !== undefined || draft?.blocking !== undefined
  const draftText = draft?.text ?? question.text
  const draftBlocking = draft?.blocking ?? question.blocking
  const { pending, track, discard } = useQuestionAction(question, idea.id, state, () => {
    setManualEditing(false)
    setDraft(null)
    if (selected) selectSuggestion(null)
  })
  return (
    <SuggestionCard
      id={question.id}
      label={question.text}
      provenance={question}
      sources={question.sources}
      selected={selected}
      onSelect={() => selectSuggestion(question.id)}
      discovery={discovery}
      conversations={conversations}
      onSource={onSource}
    >
      <Group justify="space-between" align="start" wrap="nowrap">
        {editing ? (
          <QuestionEditFields
            text={draftText}
            blocking={draftBlocking}
            disabled={idea.archived || pending}
            onChange={(next) => setDraft(next)}
            onCancel={() => {
              setManualEditing(false)
              setDraft(null)
            }}
          />
        ) : (
          <SuggestedQuestionTitle question={question} />
        )}
        <SuggestedQuestionActions
          disabled={idea.archived || pending}
          canTrack={Boolean(draftText.trim())}
          onEdit={() => {
            selectSuggestion(question.id)
            setManualEditing(true)
          }}
          onTrack={() => void track(draftText, draftBlocking)}
          onDiscard={() => void discard()}
        />
      </Group>
    </SuggestionCard>
  )
}

export function SuggestedQuestions({
  discovery,
  ...props
}: SuggestionsProps): React.JSX.Element | null {
  const questions =
    discovery.suggestions?.questions.filter(
      (candidate) =>
        !props.idea.questions.some((question) => question.text === candidate.text) &&
        !props.idea.dismissedQuestions?.includes(candidate.text)
    ) ?? []
  if (!questions.length) return null
  return (
    <Stack gap="sm">
      <Text size="xs" className="!text-foreground-secondary">
        Suggested questions
      </Text>
      {questions.map((question) => (
        <SuggestedQuestion key={question.id} {...props} discovery={discovery} question={question} />
      ))}
    </Stack>
  )
}
