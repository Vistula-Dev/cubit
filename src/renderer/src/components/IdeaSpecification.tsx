import { DotsThreeIcon, PencilSimpleIcon } from '@phosphor-icons/react'
import { ConversationActionGroup } from './ConversationActionGroup'
import { specificationHasChanges } from '../../../shared/specificationChanges'
import SpecificationDocument from './SpecificationDocument'
import {
  ActionIcon,
  Badge,
  Button,
  Group,
  Menu,
  Select,
  Stack,
  Table,
  Text,
  Textarea,
  Title
} from '@mantine/core'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Conversation } from '../../../shared/conversations'
import type {
  Idea,
  IdeaSource,
  SpecificationContent,
  SpecificationRevision
} from '../../../shared/ideas'
import type { IdeaState } from '../utils/useIdeas'
import { useTabGuard } from './tabContext'
import { ideaButtonClass, ideaInputClasses, readSources } from '../utils/ideaForms'
import { SourceLinks, SourceSelect } from './IdeaSources'

interface SpecificationProps {
  active: boolean
  conversationId: string
  idea: Idea
  state: IdeaState
  conversations: Conversation[]
  onSource: (source: IdeaSource) => void
}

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
      classNames={ideaInputClasses}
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
          classNames={ideaInputClasses}
          label={`Requirement ${index + 1}`}
          name={`${id}:text`}
          defaultValue={requirement?.text}
          required
        />
        <Textarea
          classNames={ideaInputClasses}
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
        <Button className={ideaButtonClass} onClick={onRemove} disabled={!canRemove}>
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
        className={ideaButtonClass}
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

function readSpecification(form: HTMLFormElement, idea: Idea): SpecificationContent {
  const data = new FormData(form)
  return {
    problem: String(data.get('problem')),
    intendedBehavior: String(data.get('intendedBehavior')),
    constraints: String(data.get('constraints')),
    nonGoals: String(data.get('nonGoals')),
    sources: readSources(data, 'sources'),
    decisionIds: idea.findings
      .filter((finding) => finding.status === 'adopted')
      .map((finding) => finding.id),
    requirements: String(data.get('requirementIds'))
      .split(',')
      .map((id) => ({
        id,
        text: String(data.get(`${id}:text`)),
        acceptanceCriteria: String(data.get(`${id}:criteria`))
          .split('\n')
          .map((text) => text.trim())
          .filter(Boolean),
        sources: readSources(data, `${id}:sources`)
      }))
  }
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

interface SpecificationProposal {
  id: string
  content: SpecificationContent
  discussionKey: string
}

interface SpecificationDraftProps extends SpecificationProps {
  onDirty: (dirty: boolean) => void
  onRevision: (id: string | null) => void
}

function useSpecificationDraft({
  idea,
  state,
  onDirty,
  onRevision,
  active,
  conversationId,
  conversations
}: SpecificationDraftProps): {
  revision?: SpecificationRevision
  generated: SpecificationProposal | null
  resetKey: number
  pending: boolean
  dirty: boolean
  error: string | null
  generate: () => Promise<void>
  form: React.RefObject<HTMLFormElement | null>
  save: () => Promise<string | null>
  markDirty: () => void
  editing: boolean
  content?: SpecificationContent
  toggleEdit: () => void
  reload: () => void
  discussionChanged: boolean
} {
  const [revision, setRevision] = useState(() => idea.revisions.at(-1))
  useEffect(() => onRevision(revision?.id ?? null), [revision?.id, onRevision])
  const form = useRef<HTMLFormElement>(null)
  const changeFrame = useRef(0)
  useEffect(() => () => cancelAnimationFrame(changeFrame.current), [])
  const [generated, setGenerated] = useState<SpecificationProposal | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [resetKey, setResetKey] = useState(0)
  const [editing, setEditing] = useState(false)
  const [preview, setPreview] = useState<{ key: string; content: SpecificationContent } | null>(
    null
  )
  const key = `${generated?.id ?? revision?.id ?? 'new'}:${resetKey}`
  const content = preview?.key === key ? preview.content : (generated?.content ?? revision?.content)
  const attempted = useRef('')
  const [manuallyEdited, setManuallyEdited] = useState(false)
  const [dirty, setDirty] = useState(false)
  const clearDirty = (): void => {
    setDirty(false)
    setManuallyEdited(false)
    onDirty(false)
  }
  const save = async (): Promise<string | null> => {
    if (pending) return 'Wait for the specification draft to finish.'
    if (!form.current?.reportValidity()) return 'Complete the required specification fields.'
    const updated = readSpecification(form.current, idea)
    if (!specificationHasChanges(updated, idea, revision)) {
      clearDirty()
      return null
    }
    const reply = await state.request({
      action: 'draft',
      ideaId: idea.id,
      baseRevisionId: revision?.id ?? null,
      content: updated
    })
    if (!reply)
      return 'The specification could not be saved. Reload and compare the current revision.'
    clearDirty()
    setEditing(false)
    setGenerated(null)
    setRevision(reply.find((record) => record.id === idea.id)?.revisions.at(-1))
    return null
  }
  useTabGuard(`specification:${idea.id}`, {
    dirty: dirty || pending,
    transferError: pending
      ? 'Wait for specification generation before opening a floating window.'
      : dirty
        ? 'Save or discard the specification draft before opening a floating window.'
        : undefined,
    save,
    discard: clearDirty
  })
  const toggleEdit = (): void => {
    if (editing && form.current) {
      if (!form.current.reportValidity()) return
      setPreview({ key, content: readSpecification(form.current, idea) })
    }
    setEditing(!editing)
  }
  const markDirty = (): void => {
    setManuallyEdited(true)
    cancelAnimationFrame(changeFrame.current)
    // Child controls must commit their hidden fields before comparing the form.
    changeFrame.current = requestAnimationFrame(() => {
      if (!form.current) return
      const changed = specificationHasChanges(readSpecification(form.current, idea), idea, revision)
      setManuallyEdited(changed)
      setDirty(changed)
      onDirty(changed)
    })
  }
  useEffect(() => {
    cancelAnimationFrame(changeFrame.current)
    if (pending || idea.archived || !content || !form.current) return
    const changed = specificationHasChanges(readSpecification(form.current, idea), idea, revision)
    setDirty(changed)
    onDirty(changed)
  }, [content, idea, revision, pending, onDirty])
  const reload = (): void => {
    setResetKey((current) => current + 1)
    setRevision(idea.revisions.at(-1))
    setGenerated(null)
    setError(null)
    clearDirty()
  }
  const discussionKey = conversations
    .flatMap((conversation) =>
      conversation.turns.filter((turn) => turn.status === 'completed').map((turn) => turn.id)
    )
    .sort()
    .join(':')
  const discussing = conversations.some(
    (conversation) => conversation.status === 'starting' || conversation.status === 'active'
  )
  const generate = useCallback(async (): Promise<void> => {
    if ((dirty && manuallyEdited) || pending || idea.archived) return
    attempted.current = discussionKey
    setPending(true)
    setError(null)
    onDirty(true)
    try {
      const reply = await window.api.ideas.request({
        action: 'generate',
        ideaId: idea.id,
        conversationId,
        baseRevisionId: revision?.id ?? null
      })
      if (!reply.ok) throw new Error(reply.error)
      if (!reply.generatedContent) throw new Error('The agent returned no specification draft.')
      setGenerated({ id: crypto.randomUUID(), content: reply.generatedContent, discussionKey })
      setDirty(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Specification generation failed.')
      onDirty(dirty)
    } finally {
      setPending(false)
    }
  }, [
    dirty,
    manuallyEdited,
    pending,
    idea.archived,
    idea.id,
    conversationId,
    revision,
    onDirty,
    discussionKey
  ])
  useEffect(() => {
    if (
      !active ||
      (revision && !generated) ||
      !discussionKey ||
      discussing ||
      manuallyEdited ||
      pending ||
      idea.archived ||
      attempted.current === discussionKey
    )
      return
    const timer = setTimeout(() => {
      void generate()
    }, 0)
    return () => clearTimeout(timer)
  }, [
    active,
    revision,
    generated,
    discussionKey,
    discussing,
    manuallyEdited,
    pending,
    idea.archived,
    generate
  ])
  return {
    revision,
    generated,
    resetKey,
    pending,
    dirty,
    error,
    generate,
    form,
    save,
    markDirty,
    editing,
    content,
    toggleEdit,
    reload,
    discussionChanged: Boolean(generated && generated.discussionKey !== discussionKey)
  }
}

type SpecificationDraftControls = Omit<ReturnType<typeof useSpecificationDraft>, 'form'>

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
          disabled={archived || draft.dirty || draft.pending}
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
        {draft.pending && (
          <Button
            className={ideaButtonClass}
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
          className={ideaButtonClass}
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
      <Button className={ideaButtonClass} disabled={draft.pending} onClick={draft.reload}>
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
  const { form, ...draft } = useSpecificationDraft(props)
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

function RevisionRequirements({
  requirements,
  conversations,
  onSource
}: Pick<SpecificationProps, 'conversations' | 'onSource'> & {
  requirements: SpecificationContent['requirements']
}): React.JSX.Element {
  return (
    <>
      {requirements.map((requirement) => (
        <Stack key={requirement.id} gap={2}>
          <Text fw={600}>{requirement.text}</Text>
          {requirement.acceptanceCriteria.map((criterion, index) => (
            <Text key={index}>• {criterion}</Text>
          ))}
          <SourceLinks
            sources={requirement.sources}
            conversations={conversations}
            onSource={onSource}
          />
        </Stack>
      ))}
    </>
  )
}

function RevisionDecisions({
  revision,
  conversations,
  onSource
}: { revision: SpecificationRevision } & Pick<
  SpecificationProps,
  'conversations' | 'onSource'
>): React.JSX.Element {
  return (
    <>
      <Text fw={600}>Decisions</Text>
      {revision.decisions.map((decision) => (
        <Stack key={decision.id} gap={2}>
          <Text>{decision.text}</Text>
          <SourceLinks
            sources={decision.sources}
            conversations={conversations}
            onSource={onSource}
          />
        </Stack>
      ))}
      <Text fw={600}>Questions at this revision</Text>
      {revision.questions.map((question) => (
        <Text key={question.id}>
          {question.text} ·{' '}
          {question.answer ?? (question.blocking ? 'Unresolved — blocking' : 'Unresolved')}
        </Text>
      ))}
    </>
  )
}

function RevisionContent({
  revision,
  conversations,
  onSource
}: { revision: SpecificationRevision } & Pick<
  SpecificationProps,
  'conversations' | 'onSource'
>): React.JSX.Element {
  return (
    <Stack gap="xs">
      <Title order={4}>
        Revision {revision.number} · {revision.reviewedAt ? 'Reviewed' : 'Draft'}
      </Title>
      <Text fw={600}>Problem</Text>
      <Text className="whitespace-pre-wrap">{revision.content.problem}</Text>
      <Text fw={600}>Intended behavior</Text>
      <Text className="whitespace-pre-wrap">{revision.content.intendedBehavior}</Text>
      <RevisionRequirements
        requirements={revision.content.requirements}
        conversations={conversations}
        onSource={onSource}
      />
      <Text fw={600}>Constraints</Text>
      <Text className="whitespace-pre-wrap">{revision.content.constraints || 'None'}</Text>
      <Text fw={600}>Non-goals</Text>
      <Text className="whitespace-pre-wrap">{revision.content.nonGoals || 'None'}</Text>
      <RevisionDecisions revision={revision} conversations={conversations} onSource={onSource} />
      <SourceLinks
        sources={revision.content.sources}
        conversations={conversations}
        onSource={onSource}
      />
    </Stack>
  )
}

function RevisionPair({
  before,
  after,
  conversations,
  onSource
}: Pick<SpecificationProps, 'conversations' | 'onSource'> & {
  before: SpecificationRevision
  after: SpecificationRevision
}): React.JSX.Element {
  return (
    <Table className="table-fixed" withColumnBorders>
      <Table.Tbody>
        <Table.Tr>
          <Table.Td className="align-top">
            <RevisionContent revision={before} conversations={conversations} onSource={onSource} />
          </Table.Td>
          <Table.Td className="align-top">
            <RevisionContent revision={after} conversations={conversations} onSource={onSource} />
          </Table.Td>
        </Table.Tr>
      </Table.Tbody>
    </Table>
  )
}

function RevisionComparison({
  idea,
  conversations,
  onSource
}: SpecificationProps): React.JSX.Element | null {
  const [beforeId, setBeforeId] = useState<string | null>(null)
  const [afterId, setAfterId] = useState<string | null>(null)
  if (!idea.revisions.length) return null
  const before =
    idea.revisions.find((revision) => revision.id === beforeId) ??
    idea.revisions.at(-2) ??
    idea.revisions[0]
  const after = idea.revisions.find((revision) => revision.id === afterId) ?? idea.revisions.at(-1)!
  const data = idea.revisions.map((revision) => ({
    value: revision.id,
    label: `Revision ${revision.number}${revision.reviewedAt ? ' · Reviewed' : ' · Draft'}`
  }))
  return (
    <Stack>
      <Title order={3}>Compare revisions</Title>
      <Group grow>
        <Select
          classNames={ideaInputClasses}
          label="Earlier revision"
          data={data}
          value={before.id}
          onChange={setBeforeId}
        />
        <Select
          classNames={ideaInputClasses}
          label="Later revision"
          data={data}
          value={after.id}
          onChange={setAfterId}
        />
      </Group>
      <RevisionPair
        before={before}
        after={after}
        conversations={conversations}
        onSource={onSource}
      />
    </Stack>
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
        className={ideaButtonClass}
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
          void state.request({ action: 'review', ideaId: idea.id, revisionId: revision.id })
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

export default function IdeaSpecification(props: SpecificationProps): React.JSX.Element {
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
          <RevisionComparison {...props} />
        </details>
      )}
    </Stack>
  )
}
