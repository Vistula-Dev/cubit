import { Button, Stack, Text, Title } from '@mantine/core'
import { useRef } from 'react'
import { flushSync } from 'react-dom'
import { ideaDiscussionBytes } from '../../../../shared/ideas/ideaDiscussionSize'
import type { Idea } from '../../../../shared/ideas/ideas'
import {
  specificationReadiness,
  type SpecificationReadiness
} from '../../../../shared/ideas/specificationReadiness'
import { buttonClass } from '../controlClasses'
import { FieldProblemsContext } from './fieldProblems'
import { IdeaDiscussionLimitNotice } from './IdeaDiscussionLimitNotice'
import { SpecificationComparison } from './SpecificationComparison'
import { SpecificationDocument } from './SpecificationDocument'
import { SpecificationDraftActions } from './SpecificationDraftActions'
import { SpecificationEditor } from './SpecificationEditor'
import { SpecificationHeader } from './SpecificationHeader'
import { SpecificationReview } from './SpecificationReview'
import {
  useSpecificationDraft,
  type SpecificationDraftControls,
  type SpecificationProps
} from './useSpecificationDraft'

function SpecificationStaleNotice({
  idea,
  draft
}: {
  idea: Idea
  draft: SpecificationDraftControls
}): React.JSX.Element | null {
  if (draft.discussionChanged)
    return (
      <Text size="sm" mt="sm">
        New discussion is available. Your edits are retained. Save or discard them before drafting
        from the latest discussion.
      </Text>
    )
  if ((idea.revisions.at(-1)?.id ?? null) === (draft.revision?.id ?? null)) return null
  return (
    <Stack gap="xs" mt="sm">
      <Text>
        {draft.dirty
          ? 'The saved specification changed. Your draft is retained; compare revisions before reloading.'
          : 'A newer specification revision is available. Load it before reviewing.'}
      </Text>
      <Button
        className={buttonClass}
        data-load-revision
        disabled={draft.pending}
        onClick={draft.reload}
      >
        {draft.dirty ? 'Discard draft and reload current revision' : 'Load current revision'}
      </Button>
    </Stack>
  )
}

function DraftDocument({
  draft,
  idea,
  conversations,
  onSource
}: SpecificationProps & { draft: SpecificationDraftControls }): React.JSX.Element {
  const { content, dirty, revision } = draft
  const decisions = (
    dirty
      ? idea.findings.filter((finding) => finding.status === 'adopted')
      : (revision?.decisions ?? [])
  ).filter((decision) => content?.decisionIds.includes(decision.id))
  return (
    <SpecificationDocument
      content={content}
      questions={dirty ? idea.questions : (revision?.questions ?? idea.questions)}
      decisions={decisions}
      conversations={conversations}
      onSource={onSource}
    />
  )
}

function SpecificationDraftBody({
  draft,
  ...props
}: SpecificationProps & { draft: SpecificationDraftControls }): React.JSX.Element {
  const structured = draft.view === 'structured'
  return (
    <>
      {draft.pending && <Text role="status">Drafting from discussion…</Text>}
      {!draft.pending && !structured && <DraftDocument {...props} draft={draft} />}
      {structured && (
        <fieldset
          disabled={draft.pending || props.idea.archived}
          className="m-0 min-w-0 border-0 p-0"
        >
          <SpecificationEditor
            store={draft.store}
            idea={props.idea}
            conversations={props.conversations}
            pending={draft.pending || draft.autoDrafting}
          />
        </fieldset>
      )}
    </>
  )
}

/** What is wrong at each field, for the text on screen. */
function fieldProblems({ conditions }: SpecificationReadiness): Map<string, string> {
  const problems = new Map<string, string>()
  for (const { kind, field, message } of conditions)
    if (kind === 'check' && field)
      problems.set(field, [problems.get(field), message].filter(Boolean).join('\n'))
  return problems
}

function focusWithin(root: HTMLElement | null, selector: string): void {
  const found = root?.querySelector<HTMLElement>(selector)
  const control = found?.matches('textarea, button') ? found : found?.querySelector('input')
  control?.focus()
}

interface IdeaSpecificationProps extends SpecificationProps {
  onQuestion: (id: string) => void
  onDecision: (id: string) => void
}

/** The review of the draft on screen. Its entries lead to fields and controls inside `root`. */
function DraftReview({
  root,
  draft,
  readiness,
  ...props
}: IdeaSpecificationProps & {
  root: React.RefObject<HTMLDivElement | null>
  draft: SpecificationDraftControls
  readiness: SpecificationReadiness
}): React.JSX.Element {
  const { store } = draft
  const focusField = (field: string): void => {
    // The field exists only in the Structured view.
    flushSync(() => draft.setView('structured'))
    focusWithin(root.current, `[data-specification-field="${field}"]`)
  }
  const cover = (decisionId: string, requirementId: string): void => {
    const requirement = store.getValue().requirements.find(({ id }) => id === requirementId)
    if (requirement)
      store.setRequirement(requirementId, {
        decisionIds: [...new Set([...requirement.decisionIds, decisionId])]
      })
  }
  return (
    <SpecificationReview
      idea={props.idea}
      state={props.state}
      readiness={readiness}
      actions={{
        requirements: draft.settled.requirements,
        canCover: !draft.pending && !props.idea.archived,
        onField: focusField,
        onSave: () => focusWithin(root.current, '[data-save-specification]'),
        onLoad: () => focusWithin(root.current, '[data-load-revision]'),
        onQuestion: props.onQuestion,
        onDecision: props.onDecision,
        onCover: cover
      }}
    />
  )
}

function SpecificationDraft(props: IdeaSpecificationProps): React.JSX.Element {
  const { idea, conversations } = props
  const root = useRef<HTMLDivElement>(null)
  const draft = useSpecificationDraft(props)
  const readiness = specificationReadiness(idea, idea.revisions.at(-1), {
    displayedId: draft.revision?.id ?? null,
    unsaved: draft.textDirty,
    // Nothing is on screen yet, so the newest revision is what there is to check.
    draft: draft.content && draft.settled,
    conversations
  })
  const started = !!draft.content || idea.revisions.length > 0
  return (
    <div ref={root}>
      <SpecificationHeader draft={draft} idea={idea} />
      <IdeaDiscussionLimitNotice bytes={ideaDiscussionBytes(conversations)} />
      <FieldProblemsContext value={started ? fieldProblems(readiness) : new Map()}>
        <SpecificationDraftBody {...props} draft={draft} />
      </FieldProblemsContext>
      <SpecificationStaleNotice idea={idea} draft={draft} />
      {draft.error && (
        <Text role="alert" mt="sm">
          {draft.error}
        </Text>
      )}
      <SpecificationDraftActions archived={idea.archived} draft={draft} />
      {started && <DraftReview {...props} root={root} draft={draft} readiness={readiness} />}
    </div>
  )
}

export function IdeaSpecification(props: IdeaSpecificationProps): React.JSX.Element {
  return (
    <Stack component="section">
      <Title order={2}>Specification</Title>
      <SpecificationDraft {...props} />
      {props.idea.revisions.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm text-foreground-secondary">
            Compare saved revisions
          </summary>
          <SpecificationComparison {...props} />
        </details>
      )}
    </Stack>
  )
}
