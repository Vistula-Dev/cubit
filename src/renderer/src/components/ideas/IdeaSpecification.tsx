import { DotsThreeIcon, PencilSimpleIcon } from '@phosphor-icons/react'
import { ConversationActionGroup } from '../conversations/stages/ConversationActionGroup'
import { ideaDiscussionBytes } from '../../../../shared/ideas/ideaDiscussionSize'
import { IdeaDiscussionLimitNotice } from './IdeaDiscussionLimitNotice'
import { SpecificationDocument } from './SpecificationDocument'
import { SpecificationComparison } from './SpecificationComparison'
import { ActionIcon, Badge, Button, Group, Menu, Stack, Text, Textarea, Title } from '@mantine/core'
import { useState } from 'react'
import type { Conversation } from '../../../../shared/conversations'
import type {
  Idea,
  SpecificationContent,
  SpecificationRevision
} from '../../../../shared/ideas/ideas'
import {
  useSpecificationDraft,
  type SpecificationDraftControls,
  type SpecificationDraftProps,
  type SpecificationProps
} from './useSpecificationDraft'
import type { SpecificationProposal } from './useSpecificationGeneration'
import { SourceSelect } from './IdeaSources'
import { StageModelSelect } from './StageModelSelect'
import { buttonClass, inputClasses } from '../controlClasses'

function SpecificationTextField({
  label,
  name,
  value,
  required = false
}: {
  label: string
  name: string
  value?: string
  required?: boolean
}): React.JSX.Element {
  return (
    <Textarea
      classNames={inputClasses}
      label={label}
      name={name}
      defaultValue={value}
      required={required}
      autosize
    />
  )
}

function RequirementFields({
  id,
  index,
  content,
  conversations,
  onRemove,
  canRemove,
  onDirty
}: {
  id: string
  index: number
  content?: SpecificationContent
  conversations: Conversation[]
  onRemove: () => void
  canRemove: boolean
  onDirty: () => void
}): React.JSX.Element {
  const requirement = content?.requirements.find((requirement) => requirement.id === id)
  return (
    <fieldset className="rounded border border-foreground-secondary/40 p-2">
      <legend>Requirement {index + 1}</legend>
      <Stack gap="xs">
        <Textarea
          classNames={inputClasses}
          label={`Requirement ${index + 1}`}
          name={`${id}:text`}
          defaultValue={requirement?.text}
          required
        />
        <Textarea
          classNames={inputClasses}
          label={`Acceptance criteria ${index + 1} (one per line)`}
          name={`${id}:criteria`}
          defaultValue={requirement?.acceptanceCriteria.join('\n')}
          required
        />
        <SourceSelect
          conversations={conversations}
          sources={requirement?.sources}
          name={`${id}:sources`}
          onChange={onDirty}
        />
        <Button className={buttonClass} onClick={onRemove} disabled={!canRemove}>
          Remove requirement {index + 1}
        </Button>
      </Stack>
    </fieldset>
  )
}

interface SpecificationFieldProps {
  content?: SpecificationContent
  conversations: Conversation[]
  onDirty: () => void
}

function RequirementList({
  content,
  conversations,
  onDirty
}: SpecificationFieldProps): React.JSX.Element {
  const [ids, setIds] = useState(
    () => content?.requirements.map((requirement) => requirement.id) ?? [crypto.randomUUID()]
  )
  return (
    <>
      {ids.map((id, index) => (
        <RequirementFields
          key={id}
          id={id}
          index={index}
          content={content}
          conversations={conversations}
          canRemove={ids.length > 1}
          onDirty={onDirty}
          onRemove={() => {
            if (ids.length > 1) {
              setIds((current) => current.filter((value) => value !== id))
              onDirty()
            }
          }}
        />
      ))}
      <input type="hidden" name="requirementIds" value={ids.join(',')} />
      <Button
        className={buttonClass}
        onClick={() => {
          setIds((current) => [...current, crypto.randomUUID()])
          onDirty()
        }}
      >
        Add requirement
      </Button>
    </>
  )
}

function SpecificationFields({
  content,
  onDirty,
  conversations
}: {
  content?: SpecificationContent
  onDirty: () => void
  conversations: Conversation[]
}): React.JSX.Element {
  return (
    <Stack gap="xs">
      <SpecificationTextField label="Problem" name="problem" value={content?.problem} required />
      <SpecificationTextField
        label="Intended behavior"
        name="intendedBehavior"
        value={content?.intendedBehavior}
        required
      />
      <RequirementList content={content} conversations={conversations} onDirty={onDirty} />
      <SpecificationTextField label="Constraints" name="constraints" value={content?.constraints} />
      <SpecificationTextField label="Non-goals" name="nonGoals" value={content?.nonGoals} />
      <SourceSelect
        conversations={conversations}
        name="sources"
        sources={content?.sources}
        onChange={onDirty}
      />
    </Stack>
  )
}

function DraftFields({
  revision,
  conversations,
  onDirty,
  generated,
  resetKey
}: Pick<SpecificationProps, 'conversations'> & {
  revision?: SpecificationRevision
  generated: SpecificationProposal | null
  resetKey: number
  onDirty: () => void
}): React.JSX.Element {
  return (
    <Stack>
      <Text size="sm">
        This draft comes from your discussion. Check it, edit anything that needs changing, then
        save and mark the agreed revision reviewed. Unresolved questions remain open.
      </Text>
      <SpecificationFields
        key={`${generated?.id ?? revision?.id ?? 'new'}:${resetKey}`}
        content={generated?.content ?? revision?.content}
        onDirty={onDirty}
        conversations={conversations}
      />
    </Stack>
  )
}

function SpecificationDraftMenu({
  draft,
  archived
}: {
  draft: SpecificationDraftControls
  archived: boolean
}): React.JSX.Element {
  return (
    <Menu>
      <Menu.Target>
        <ActionIcon
          aria-label="Specification actions"
          variant="subtle"
          className="!text-foreground"
        >
          <DotsThreeIcon aria-hidden size={18} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown className="!bg-background-secondary !text-foreground">
        <Menu.Item
          className="!text-foreground"
          disabled={archived || draft.dirty || draft.pending || draft.discussionTooLong}
          onClick={() => void draft.generate()}
        >
          Draft from discussion
        </Menu.Item>
        <Menu.Item
          className="!text-foreground"
          disabled={draft.pending || !draft.dirty}
          onClick={draft.reload}
        >
          Discard edits
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  )
}

function DraftGenerationControls({
  draft,
  idea
}: {
  draft: SpecificationDraftControls
  idea: Idea
}): React.JSX.Element {
  const archived = idea.archived
  const reviewed = idea.revisions.find((revision) => revision.id === draft.revision?.id)?.reviewedAt
  return (
    <Group justify="space-between" mb="sm">
      <Badge
        role="status"
        aria-label="Specification status"
        className="!bg-foreground !text-background !normal-case"
        size="lg"
      >
        {draft.pending
          ? 'Preparing specification'
          : draft.dirty
            ? 'Proposal · unsaved'
            : draft.revision
              ? `Revision ${draft.revision.number}${reviewed ? ' · Reviewed' : ' · Draft'}`
              : 'No specification yet'}
      </Badge>
      <Group>
        <StageModelSelect stage={draft.stage} disabled={archived || draft.pending} />
        {draft.pending && (
          <Button
            className={buttonClass}
            onClick={() =>
              void window.api.ideas.request({ action: 'cancelGeneration', ideaId: idea.id })
            }
          >
            Cancel generation
          </Button>
        )}
        <SpecificationDraftMenu draft={draft} archived={archived} />
      </Group>
    </Group>
  )
}

function SpecificationDraftActions({
  archived,
  draft
}: {
  archived: boolean
  draft: SpecificationDraftControls
}): React.JSX.Element {
  const { editing, content, toggleEdit } = draft
  return (
    <Group justify="center" mt="md">
      <ConversationActionGroup label="Specification draft actions">
        <Button
          radius="xl"
          className="!bg-background-secondary !text-foreground hover:!bg-foreground/10"
          leftSection={<PencilSimpleIcon aria-hidden size={16} />}
          disabled={draft.pending || archived}
          onClick={toggleEdit}
        >
          {editing ? 'Preview specification' : 'Edit specification'}
        </Button>
        <Button
          radius="xl"
          className={buttonClass}
          aria-label="Save specification draft"
          type="submit"
          disabled={draft.pending || archived || !draft.dirty || (!content && !editing)}
        >
          Save draft
        </Button>
      </ConversationActionGroup>
    </Group>
  )
}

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
      <Button className={buttonClass} disabled={draft.pending} onClick={draft.reload}>
        {draft.dirty ? 'Discard draft and reload current revision' : 'Load current revision'}
      </Button>
    </Stack>
  )
}

function SpecificationDraftBody({
  draft,
  ...props
}: SpecificationDraftProps & {
  draft: SpecificationDraftControls
}): React.JSX.Element {
  const { editing, content } = draft
  const decisions = (
    draft.dirty
      ? props.idea.findings.filter((finding) => finding.status === 'adopted')
      : (draft.revision?.decisions ?? [])
  ).filter((decision) => content?.decisionIds.includes(decision.id))
  return (
    <>
      {draft.pending ? (
        <Text role="status">Drafting from discussion…</Text>
      ) : (
        !editing && (
          <SpecificationDocument
            content={content}
            questions={
              draft.dirty
                ? props.idea.questions
                : (draft.revision?.questions ?? props.idea.questions)
            }
            decisions={decisions}
            conversations={props.conversations}
            onSource={props.onSource}
          />
        )
      )}
      <fieldset
        hidden={!editing}
        disabled={draft.pending || props.idea.archived}
        className="m-0 min-w-0 border-0 p-0"
      >
        <DraftFields
          revision={draft.revision}
          generated={draft.generated}
          resetKey={draft.resetKey}
          conversations={props.conversations}
          onDirty={draft.markDirty}
        />
      </fieldset>
    </>
  )
}

function SpecificationDraft(props: SpecificationDraftProps): React.JSX.Element {
  const { form, draft } = useSpecificationDraft(props)
  return (
    <form
      ref={form}
      onChange={draft.markDirty}
      onSubmit={async (event) => {
        event.preventDefault()
        await draft.save()
      }}
    >
      <DraftGenerationControls draft={draft} idea={props.idea} />
      <IdeaDiscussionLimitNotice bytes={ideaDiscussionBytes(props.conversations)} />
      <SpecificationDraftBody {...props} draft={draft} />
      <SpecificationStaleNotice idea={props.idea} draft={draft} />
      {draft.error && (
        <Text role="alert" mt="sm">
          {draft.error}
        </Text>
      )}
      <SpecificationDraftActions archived={props.idea.archived} draft={draft} />
    </form>
  )
}

function SpecificationReview({
  idea,
  state,
  dirty,
  revisionId
}: Pick<SpecificationProps, 'idea' | 'state'> & {
  dirty: boolean
  revisionId: string | null
}): React.JSX.Element | null {
  const revision = idea.revisions.at(-1)
  if (!revision) return null
  const blocking = idea.questions.some((question) => question.blocking && !question.answer)
  const contextChanged = JSON.stringify(revision.questions) !== JSON.stringify(idea.questions)
  return (
    <Stack gap="xs" align="center">
      <Button
        radius="xl"
        className={buttonClass}
        aria-label={`Review revision ${revision.number}`}
        disabled={
          dirty ||
          idea.archived ||
          Boolean(revision.reviewedAt) ||
          blocking ||
          contextChanged ||
          revision.id !== revisionId
        }
        onClick={() =>
          void state.request({
            action: 'reviewSpecification',
            ideaId: idea.id,
            revisionId: revision.id
          })
        }
      >
        Mark reviewed
      </Button>
      {blocking && (
        <Text size="sm">
          Resolve the blocking questions before marking this specification reviewed.
        </Text>
      )}
      {!blocking && contextChanged && (
        <Text size="sm">Questions changed. Save an updated draft before marking it reviewed.</Text>
      )}
    </Stack>
  )
}

export function IdeaSpecification(props: SpecificationProps): React.JSX.Element {
  const [dirty, setDirty] = useState(false)
  const [revisionId, setRevisionId] = useState<string | null>(
    () => props.idea.revisions.at(-1)?.id ?? null
  )
  return (
    <Stack>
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
