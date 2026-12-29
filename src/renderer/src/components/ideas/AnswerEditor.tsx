import { Button, Group, Modal, Stack, Text, Textarea } from '@mantine/core'
import { ArrowsInSimpleIcon, ArrowsOutSimpleIcon, XIcon } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import type { Idea, IdeaSource } from '../../../../shared/ideas/ideas'
import { isMac } from '../../utils/platform'
import { AssistantMarkdown } from '../AssistantMarkdown'
import { buttonClass, inputClasses, secondaryClass } from '../controlClasses'
import type { DurableDraftResult } from '../drafts/useDurableDraft'
import { IconButton } from '../IconButton'
import { ideaStore } from '../workbench/entityStores'
import {
  defaultAnswerShortcuts,
  flushOrClearDraft,
  hasConcurrentAnswerConflict,
  matchesAnswerShortcut,
  questionAnswerDraftSchema,
  resolveDraftBaseAnswer,
  type AnswerEditorShortcuts,
  type QuestionAnswerDraft
} from './answerEditorModel'
import { QuotedEvidence } from './IdeaSources'
import type { IdeaSuggestionProps } from './ideaViewProps'

export interface AnswerEditorProps extends IdeaSuggestionProps {
  question: Idea['questions'][number]
  draft: DurableDraftResult<QuestionAnswerDraft>
  hasNextUnanswered: boolean
  autoFocusNonce: number
  suggestedAnswer?: React.ReactNode
  shortcuts?: AnswerEditorShortcuts
  onLeave: () => void
  onSaved: () => void
  onSavedAndNext: () => void
}

function DraftEvidence({
  sources,
  conversations,
  onSource,
  onClear,
  disabled
}: Pick<AnswerEditorProps, 'conversations' | 'onSource'> & {
  sources: IdeaSource[]
  onClear: () => void
  disabled: boolean
}): React.JSX.Element {
  return (
    <Stack gap={4} className="rounded border border-foreground-secondary/20 p-2">
      <Group justify="space-between" gap="xs">
        <Text size="xs" className="!text-foreground-secondary">
          Evidence from your messages
        </Text>
        <IconButton
          label="Remove evidence"
          icon={<XIcon aria-hidden size={14} />}
          disabled={disabled}
          onClick={onClear}
        />
      </Group>
      <QuotedEvidence sources={sources} conversations={conversations} onSource={onSource} />
    </Stack>
  )
}

function ConflictAnswerBlock({ label, text }: { label: string; text: string }): React.JSX.Element {
  return (
    <Stack gap={2}>
      <Text size="xs" className="!text-foreground-secondary">
        {label}
      </Text>
      <Text size="sm" className="whitespace-pre-wrap break-words">
        {text}
      </Text>
    </Stack>
  )
}

function ConcurrentAnswerConflict({
  savedAnswer,
  draftText,
  disabled,
  pending,
  onUseSaved,
  onSaveMine
}: {
  savedAnswer: string
  draftText: string
  disabled: boolean
  pending: boolean
  onUseSaved: () => void
  onSaveMine: () => void
}): React.JSX.Element {
  return (
    <Stack
      role="alert"
      gap="xs"
      className="rounded border border-foreground-secondary/40 bg-background-secondary/60 p-2"
    >
      <Text size="xs" fw={600}>
        This question was answered in another window. Compare both answers before saving.
      </Text>
      <ConflictAnswerBlock label="Saved answer" text={savedAnswer} />
      <ConflictAnswerBlock label="Your draft" text={draftText} />
      <Group gap="xs" wrap="wrap">
        <Button
          className={buttonClass}
          size="xs"
          disabled={disabled || pending || !draftText.trim()}
          loading={pending}
          loaderProps={{ color: 'var(--color-background)' }}
          onClick={onSaveMine}
        >
          Save my answer
        </Button>
        <Button className={secondaryClass} size="xs" disabled={pending} onClick={onUseSaved}>
          Use saved answer
        </Button>
      </Group>
    </Stack>
  )
}

function DraftConflictNotice({
  otherText,
  onUseOther
}: {
  otherText: string
  onUseOther: () => void
}): React.JSX.Element {
  return (
    <Stack
      role="alert"
      gap="xs"
      className="rounded border border-foreground-secondary/40 bg-background-secondary/60 p-2"
    >
      <Text size="xs" fw={600}>
        A newer draft was saved in another window. Your current text is preserved.
      </Text>
      <ConflictAnswerBlock label="Other window draft" text={otherText} />
      <Group gap="xs">
        <Button className={secondaryClass} size="xs" type="button" onClick={onUseOther}>
          Use other window draft
        </Button>
      </Group>
    </Stack>
  )
}

function AnswerActions({
  blocked,
  pending,
  hasNextUnanswered,
  expanded,
  onSaveAndNext,
  onToggleExpand
}: {
  blocked: boolean
  pending: boolean
  hasNextUnanswered: boolean
  expanded: boolean
  onSaveAndNext: () => void
  onToggleExpand: () => void
}): React.JSX.Element {
  const ExpandIcon = expanded ? ArrowsInSimpleIcon : ArrowsOutSimpleIcon
  return (
    <Group justify="space-between" gap="xs" wrap="wrap">
      <Group gap="xs" wrap="wrap">
        <Button
          className={buttonClass}
          size="xs"
          type="submit"
          disabled={blocked}
          loading={pending}
          loaderProps={{ color: 'var(--color-background)' }}
        >
          Save answer
        </Button>
        <Button
          className={secondaryClass}
          size="xs"
          type="button"
          disabled={blocked || !hasNextUnanswered}
          onClick={onSaveAndNext}
        >
          Save &amp; next
        </Button>
      </Group>
      <Button
        variant="subtle"
        className="!text-foreground hover:!bg-background-secondary disabled:!opacity-50"
        size="xs"
        type="button"
        leftSection={<ExpandIcon aria-hidden size={14} />}
        onClick={onToggleExpand}
      >
        {expanded ? 'Collapse' : 'Expand'}
      </Button>
    </Group>
  )
}

function MarkdownModeSwitch({
  mode,
  onChange
}: {
  mode: 'write' | 'preview'
  onChange: (mode: 'write' | 'preview') => void
}): React.JSX.Element {
  return (
    <Group gap="xs">
      <Button
        size="xs"
        type="button"
        className={mode === 'write' ? buttonClass : secondaryClass}
        onClick={() => onChange('write')}
      >
        Write
      </Button>
      <Button
        size="xs"
        type="button"
        className={mode === 'preview' ? buttonClass : secondaryClass}
        onClick={() => onChange('preview')}
      >
        Preview
      </Button>
    </Group>
  )
}

function ExpandedMarkdownField({
  mode,
  text,
  inputRef,
  onChange
}: {
  mode: 'write' | 'preview'
  text: string
  inputRef: React.RefObject<HTMLTextAreaElement | null>
  onChange: (next: string) => void
}): React.JSX.Element {
  if (mode === 'preview') {
    return (
      <div className="min-h-48 rounded border border-foreground-secondary/30 bg-background-secondary/30 p-3 text-sm">
        <AssistantMarkdown content={text.trim() ? text : '_Nothing written yet._'} />
      </div>
    )
  }
  return (
    <Textarea
      ref={inputRef}
      classNames={inputClasses}
      label="Human answer"
      name="answer"
      value={text}
      autosize
      minRows={10}
      maxRows={20}
      onChange={(event) => onChange(event.currentTarget.value)}
    />
  )
}

function ExpandedMarkdownModal({
  opened,
  question,
  text,
  inputRef,
  suggestedAnswer,
  onChange,
  onKeyDown,
  onSubmit,
  onClose,
  children
}: {
  opened: boolean
  question: Idea['questions'][number]
  text: string
  inputRef: React.RefObject<HTMLTextAreaElement | null>
  suggestedAnswer?: React.ReactNode
  onChange: (next: string) => void
  onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void
  onClose: () => void
  children: React.ReactNode
}): React.JSX.Element {
  const [mode, setMode] = useState<'write' | 'preview'>('write')
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      closeOnEscape={false}
      title={question.text}
      size="xl"
      centered
      classNames={{
        content: '!bg-background !text-foreground',
        header: '!bg-background !text-foreground',
        title: '!text-foreground',
        close: 'sidebar-button'
      }}
    >
      <form onSubmit={onSubmit} onKeyDown={onKeyDown}>
        <Stack gap="sm">
          <MarkdownModeSwitch mode={mode} onChange={setMode} />
          <ExpandedMarkdownField mode={mode} text={text} inputRef={inputRef} onChange={onChange} />
          {children}
          {suggestedAnswer}
        </Stack>
      </form>
    </Modal>
  )
}

interface AnswerEditorController {
  pending: boolean
  error: string | null
  expanded: boolean
  text: string
  sources: IdeaSource[]
  conflict: boolean
  otherDraftText: string | null
  updateText: (nextText: string) => void
  clearSources: () => void
  save: (advance: boolean, expectedOverride?: string | null) => Promise<void>
  handleKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void
  handleSubmit: (event: React.FormEvent<HTMLFormElement>) => void
  closeExpanded: () => void
  toggleExpanded: () => void
  useSaved: () => void
  useOtherDraft: () => void
}

function AnswerEditorBody({
  editor,
  controller
}: {
  editor: AnswerEditorProps
  controller: AnswerEditorController
}): React.JSX.Element {
  const blocked =
    editor.idea.archived || controller.pending || !controller.text.trim() || controller.conflict
  return (
    <>
      {controller.sources.length > 0 && (
        <DraftEvidence
          sources={controller.sources}
          conversations={editor.conversations}
          onSource={editor.onSource}
          onClear={controller.clearSources}
          disabled={editor.idea.archived || controller.pending}
        />
      )}
      {controller.conflict && editor.question.answer !== null && (
        <ConcurrentAnswerConflict
          savedAnswer={editor.question.answer}
          draftText={controller.text}
          disabled={editor.idea.archived}
          pending={controller.pending}
          onUseSaved={controller.useSaved}
          onSaveMine={() => void controller.save(false, editor.question.answer)}
        />
      )}
      {!controller.conflict && controller.otherDraftText !== null && (
        <DraftConflictNotice
          otherText={controller.otherDraftText}
          onUseOther={controller.useOtherDraft}
        />
      )}
      {controller.error && (
        <Text role="alert" size="sm">
          {controller.error}
        </Text>
      )}
      <AnswerActions
        blocked={blocked}
        pending={controller.pending}
        hasNextUnanswered={editor.hasNextUnanswered}
        expanded={controller.expanded}
        onSaveAndNext={() => void controller.save(true)}
        onToggleExpand={controller.toggleExpanded}
      />
    </>
  )
}

function useAnswerEditorController(
  {
    question,
    idea,
    state,
    draft,
    autoFocusNonce,
    shortcuts = defaultAnswerShortcuts,
    onLeave,
    onSaved,
    onSavedAndNext
  }: AnswerEditorProps,
  inlineInput: React.RefObject<HTMLTextAreaElement | null>,
  expandedInput: React.RefObject<HTMLTextAreaElement | null>
): AnswerEditorController {
  const [pending, setPending] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [preservedDraft, setPreservedDraft] = useState<QuestionAnswerDraft | null>(null)

  const hasSharedDraft = draft.value.baseAnswer !== undefined || draft.value.text.length > 0
  const activeDraft = hasSharedDraft ? draft.value : preservedDraft
  const text = activeDraft ? activeDraft.text : (question.answer ?? '')
  const sources = activeDraft ? (activeDraft.sources ?? []) : (question.answerSources ?? [])
  const conflict = activeDraft ? hasConcurrentAnswerConflict(activeDraft, question.answer) : false
  const parsedConflict = draft.conflict
    ? questionAnswerDraftSchema.safeParse(draft.conflict.value)
    : null
  const otherDraftText = parsedConflict?.success ? parsedConflict.data.text : null

  useEffect(() => {
    const target = expanded ? expandedInput.current : inlineInput.current
    target?.focus()
  }, [autoFocusNonce, expanded, inlineInput, expandedInput])

  const focusField = (): void => {
    const target = expanded ? expandedInput.current : inlineInput.current
    target?.focus()
    requestAnimationFrame(() => {
      ;(expanded ? expandedInput.current : inlineInput.current)?.focus()
    })
  }

  const updateText = (nextText: string): void => {
    setSaveFailed(false)
    const baseAnswer = resolveDraftBaseAnswer(activeDraft ?? draft.value, question.answer)
    if (!nextText.trim() && !question.answer && !sources.length) {
      setPreservedDraft(null)
      void draft.clear()
      return
    }
    if (nextText === question.answer && baseAnswer === question.answer && !sources.length) {
      setPreservedDraft(null)
      void draft.clear()
      return
    }
    const nextDraft: QuestionAnswerDraft = {
      text: nextText,
      baseAnswer,
      ...(sources.length ? { sources } : {})
    }
    setPreservedDraft(nextDraft)
    draft.setValue(nextDraft)
  }

  const clearSources = (): void => {
    const baseAnswer = resolveDraftBaseAnswer(activeDraft ?? draft.value, question.answer)
    const nextDraft: QuestionAnswerDraft = { text, baseAnswer }
    setPreservedDraft(nextDraft)
    draft.setValue(nextDraft)
  }

  const leave = (): void => {
    flushOrClearDraft(draft, text)
    onLeave()
  }

  const save = async (advance: boolean, expectedOverride?: string | null): Promise<void> => {
    const trimmed = text.trim()
    if (!trimmed || idea.archived || pending) return
    const expectedAnswer =
      expectedOverride !== undefined
        ? expectedOverride
        : resolveDraftBaseAnswer(activeDraft ?? draft.value, question.answer)
    setPending(true)
    setSaveFailed(false)
    const reply = await state
      .request({
        action: 'answer',
        ideaId: idea.id,
        questionId: question.id,
        answer: trimmed,
        expectedAnswer,
        ...(sources.length ? { sources } : {})
      })
      .finally(() => {
        setPending(false)
      })
    if (reply) {
      setExpanded(false)
      setPreservedDraft(null)
      await draft.clear()
      if (advance) onSavedAndNext()
      else onSaved()
      return
    }
    setSaveFailed(true)
    void window.api.ideas
      .request({ action: 'state' })
      .then((latest) => {
        if (latest.ok) ideaStore.replace(latest.ideas)
      })
      .catch(() => undefined)
    focusField()
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>): void => {
    if (matchesAnswerShortcut(event, shortcuts.save, isMac)) {
      event.preventDefault()
      event.stopPropagation()
      if (!conflict) void save(false)
      return
    }
    if (matchesAnswerShortcut(event, shortcuts.leave, isMac)) {
      event.preventDefault()
      event.stopPropagation()
      if (expanded) {
        void draft.flush()
        setExpanded(false)
      } else {
        leave()
      }
    }
  }

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    event.stopPropagation()
    if (!conflict) void save(false)
  }

  return {
    pending,
    error: saveFailed ? (state.error ?? 'Could not save answer.') : null,
    expanded,
    text,
    sources,
    conflict,
    otherDraftText,
    updateText,
    clearSources,
    save,
    handleKeyDown,
    handleSubmit,
    closeExpanded: () => {
      void draft.flush()
      setExpanded(false)
    },
    toggleExpanded: () => {
      void draft.flush()
      setExpanded((current) => !current)
    },
    useSaved: () => {
      setPreservedDraft(null)
      void draft.clear()
      setExpanded(false)
      onLeave()
    },
    useOtherDraft: () => {
      if (!parsedConflict?.success) return
      setPreservedDraft(parsedConflict.data)
      draft.setValue(parsedConflict.data)
    }
  }
}

export function AnswerEditor(props: AnswerEditorProps): React.JSX.Element {
  const inlineInput = useRef<HTMLTextAreaElement>(null)
  const expandedInput = useRef<HTMLTextAreaElement>(null)
  const controller = useAnswerEditorController(props, inlineInput, expandedInput)
  const body = <AnswerEditorBody editor={props} controller={controller} />
  return (
    <>
      {!controller.expanded && (
        <form onSubmit={controller.handleSubmit}>
          <Stack gap="xs" mt="xs">
            <Textarea
              ref={inlineInput}
              classNames={inputClasses}
              label="Human answer"
              name="answer"
              value={controller.text}
              autosize
              minRows={3}
              onChange={(event) => controller.updateText(event.currentTarget.value)}
              onKeyDown={controller.handleKeyDown}
            />
            {body}
          </Stack>
        </form>
      )}
      {!controller.expanded && props.suggestedAnswer}
      <ExpandedMarkdownModal
        opened={controller.expanded}
        question={props.question}
        text={controller.text}
        inputRef={expandedInput}
        suggestedAnswer={props.suggestedAnswer}
        onChange={controller.updateText}
        onKeyDown={controller.handleKeyDown}
        onSubmit={controller.handleSubmit}
        onClose={controller.closeExpanded}
      >
        {body}
      </ExpandedMarkdownModal>
    </>
  )
}
