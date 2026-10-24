import { Button, Group, Select, Stack, Table, Text, Textarea, Title } from '@mantine/core'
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
  idea,
  revision,
  conversations,
  onReload,
  onDirty,
  generated,
  resetKey
}: Pick<SpecificationProps, 'idea' | 'conversations'> & {
  revision?: SpecificationRevision
  generated: { id: string; content: SpecificationContent } | null
  resetKey: number
  onReload: () => void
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
      <Button className={ideaButtonClass} type="submit" disabled={idea.archived}>
        Save specification draft
      </Button>
      {(idea.revisions.at(-1)?.id ?? null) !== (revision?.id ?? null) && (
        <Stack>
          <Text>
            The saved specification changed. Your draft is retained; compare revisions before
            reloading.
          </Text>
          <Button
            className={ideaButtonClass}
            onClick={() => {
              onReload()
            }}
          >
            Discard draft and reload current revision
          </Button>
        </Stack>
      )}
    </Stack>
  )
}

interface SpecificationDraftProps extends SpecificationProps {
  onDirty: (dirty: boolean) => void
}

function useSpecificationDraft({
  idea,
  state,
  onDirty,
  active,
  conversationId,
  conversations
}: SpecificationDraftProps): {
  revision?: SpecificationRevision
  generated: { id: string; content: SpecificationContent } | null
  resetKey: number
  pending: boolean
  dirty: boolean
  error: string | null
  generate: () => Promise<void>
  form: React.RefObject<HTMLFormElement | null>
  save: () => Promise<string | null>
  markDirty: () => void
  reload: () => void
} {
  const [revision, setRevision] = useState(() => idea.revisions.at(-1))
  const form = useRef<HTMLFormElement>(null)
  const [generated, setGenerated] = useState<{ id: string; content: SpecificationContent } | null>(
    null
  )
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [resetKey, setResetKey] = useState(0)
  const attempted = useRef(false)
  const [dirty, setDirty] = useState(false)
  const clearDirty = (): void => {
    setDirty(false)
    onDirty(false)
  }
  const save = async (): Promise<string | null> => {
    if (pending) return 'Wait for the specification draft to finish.'
    if (!form.current?.reportValidity()) return 'Complete the required specification fields.'
    const reply = await state.request({
      action: 'draft',
      ideaId: idea.id,
      baseRevisionId: revision?.id ?? null,
      content: readSpecification(form.current, idea)
    })
    if (!reply)
      return 'The specification could not be saved. Reload and compare the current revision.'
    clearDirty()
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
  const markDirty = (): void => {
    setDirty(true)
    onDirty(true)
  }
  const reload = (): void => {
    setResetKey((current) => current + 1)
    setRevision(idea.revisions.at(-1))
    setGenerated(null)
    setError(null)
    clearDirty()
  }
  const generate = useCallback(async (): Promise<void> => {
    if (dirty || pending || idea.archived) return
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
      setGenerated({ id: crypto.randomUUID(), content: reply.generatedContent })
      setDirty(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Specification generation failed.')
      onDirty(false)
    } finally {
      setPending(false)
    }
  }, [dirty, pending, idea.archived, idea.id, conversationId, revision, onDirty])
  const discussed = conversations.some((conversation) =>
    conversation.turns.some((turn) => turn.status === 'completed')
  )
  useEffect(() => {
    if (!active || revision || !discussed || idea.archived || attempted.current) return
    const timer = setTimeout(() => {
      attempted.current = true
      void generate()
    }, 0)
    return () => clearTimeout(timer)
  }, [active, revision, discussed, idea.archived, generate])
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
    reload
  }
}

function DraftGenerationControls({
  draft,
  archived
}: {
  draft: ReturnType<typeof useSpecificationDraft>
  archived: boolean
}): React.JSX.Element {
  return (
    <Stack gap="xs" mb="sm">
      <Group>
        <Button
          className={ideaButtonClass}
          loading={draft.pending}
          disabled={archived || draft.dirty}
          onClick={() => void draft.generate()}
        >
          {draft.pending ? 'Drafting from discussion…' : 'Draft from discussion'}
        </Button>
        {draft.dirty && (
          <Button variant="subtle" className="!text-foreground" onClick={draft.reload}>
            Discard edits
          </Button>
        )}
      </Group>
      {draft.dirty && (
        <Text size="sm">
          Check this draft and save it when ready. Save or discard edits before regenerating.
        </Text>
      )}
      {draft.error && <Text role="alert">{draft.error}</Text>}
    </Stack>
  )
}

function SpecificationDraft(props: SpecificationDraftProps): React.JSX.Element {
  const { idea, conversations } = props
  const draft = useSpecificationDraft(props)
  const { revision, generated, pending, form, save, markDirty, reload } = draft
  return (
    <form
      ref={form}
      onChange={markDirty}
      onSubmit={async (event) => {
        event.preventDefault()
        await save()
      }}
    >
      <DraftGenerationControls draft={draft} archived={idea.archived} />
      <fieldset disabled={pending} className="m-0 min-w-0 border-0 p-0">
        <DraftFields
          idea={idea}
          revision={revision}
          generated={generated}
          resetKey={draft.resetKey}
          conversations={conversations}
          onReload={reload}
          onDirty={markDirty}
        />
      </fieldset>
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

export default function IdeaSpecification(props: SpecificationProps): React.JSX.Element {
  const [dirty, setDirty] = useState(false)
  const revision = props.idea.revisions.at(-1)
  const blocking = props.idea.questions.some((question) => question.blocking && !question.answer)
  return (
    <Stack>
      <Title order={2}>Specification</Title>
      <SpecificationDraft {...props} onDirty={setDirty} />
      {revision && (
        <Group>
          <Text>
            Current: revision {revision.number} · {revision.reviewedAt ? 'Reviewed' : 'Draft'}
          </Text>
          <Button
            className={ideaButtonClass}
            disabled={dirty || props.idea.archived || Boolean(revision.reviewedAt) || blocking}
            onClick={() =>
              void props.state.request({
                action: 'review',
                ideaId: props.idea.id,
                revisionId: revision.id
              })
            }
          >
            Review revision {revision.number}
          </Button>
        </Group>
      )}
      {blocking && <Text>Unresolved blocking questions prevent specification review.</Text>}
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
