import { Button, Stack, Text, Title } from '@mantine/core'
import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ideaDiscussionBytes } from '../../../../shared/ideas/ideaDiscussionSize'
import type { Idea } from '../../../../shared/ideas/ideas'
import { buttonClass } from '../controlClasses'
import { IdeaDiscussionLimitNotice } from './IdeaDiscussionLimitNotice'
import { SpecificationComparison } from './SpecificationComparison'
import { SpecificationDocument } from './SpecificationDocument'
import { SpecificationDraftActions, SpecificationProblems } from './SpecificationDraftActions'
import { SpecificationEditor } from './SpecificationEditor'
import { SpecificationHeader } from './SpecificationHeader'
import { includedDiscussions } from '../../../../shared/ideas/specificationSources'
import { SpecificationSources } from './SpecificationSources'
import { SpecificationReview } from './SpecificationReview'
import {
  useSpecificationDraft,
  type SpecificationDraftControls,
  type SpecificationDraftProps,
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
}: SpecificationDraftProps & { draft: SpecificationDraftControls }): React.JSX.Element {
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
}: SpecificationDraftProps & { draft: SpecificationDraftControls }): React.JSX.Element {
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

function SpecificationDraft(props: SpecificationDraftProps): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null)
  const draft = useSpecificationDraft(props)
  const focusField = (field: string): void => {
    // The field exists only in the Structured view.
    flushSync(() => draft.setView('structured'))
    root.current?.querySelector<HTMLElement>(`[data-specification-field="${field}"]`)?.focus()
  }
  return (
    <div ref={root}>
      <SpecificationHeader draft={draft} idea={props.idea} />
      <SpecificationSources
        idea={props.idea}
        state={props.state}
        conversations={props.conversations}
        draft={draft}
      />
      <IdeaDiscussionLimitNotice
        bytes={ideaDiscussionBytes(includedDiscussions(props.idea, props.conversations))}
      />
      <SpecificationDraftBody {...props} draft={draft} />
      <SpecificationStaleNotice idea={props.idea} draft={draft} />
      {draft.error && (
        <Text role="alert" mt="sm">
          {draft.error}
        </Text>
      )}
      <SpecificationProblems problems={draft.problems} onField={focusField} />
      <SpecificationDraftActions archived={props.idea.archived} draft={draft} />
    </div>
  )
}

export function IdeaSpecification(
  props: SpecificationProps & { onQuestion: (id: string) => void }
): React.JSX.Element {
  const [dirty, setDirty] = useState(false)
  const [revisionId, setRevisionId] = useState<string | null>(
    () => props.idea.revisions.at(-1)?.id ?? null
  )
  return (
    <Stack component="section">
      <Title order={2}>Specification</Title>
      <SpecificationDraft {...props} onDirty={setDirty} onRevision={setRevisionId} />
      <SpecificationReview {...props} dirty={dirty} revisionId={revisionId} />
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
