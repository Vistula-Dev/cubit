import { Button, Group, Stack, Text, Title } from '@mantine/core'
import { useRef, useState } from 'react'
import {
  breakdownContentSchema,
  validateBreakdown,
  type BreakdownContent
} from '../../../shared/ideaDelivery'
import type { Idea, IdeaRequest, SpecificationRevision } from '../../../shared/ideas'
import { ideaButtonClass } from '../utils/ideaForms'
import { mergeTickets, readBreakdown } from '../utils/breakdownForms'
import { useTabGuard } from './tabContext'
import type { IdeaState } from '../utils/useIdeas'
import { BreakdownCoverage, TicketFields } from './BreakdownFields'

interface BreakdownProps {
  idea: Idea
  state: IdeaState
  conversationId: string
  onOpenWorkItem: (id: string) => void
}
function useBreakdownRequest(props: BreakdownProps): {
  pending: boolean
  request: (request: IdeaRequest) => Promise<boolean>
} {
  const [pending, setPending] = useState(false)
  const request = async (input: IdeaRequest): Promise<boolean> => {
    setPending(true)
    try {
      return Boolean(await props.state.request(input))
    } finally {
      setPending(false)
    }
  }
  return { pending, request }
}
interface BreakdownActionProps {
  workspace: BreakdownProps
  revision: SpecificationRevision
  current: Idea['breakdowns']
  dirty: boolean
  pending: boolean
  request: (input: IdeaRequest) => Promise<boolean>
  save: () => Promise<string | null>
}
function BreakdownCommand({
  label,
  disabled,
  input,
  request
}: {
  label: string
  disabled: boolean
  input: IdeaRequest
  request: (input: IdeaRequest) => Promise<boolean>
}): React.JSX.Element {
  return (
    <Button className={ideaButtonClass} disabled={disabled} onClick={() => void request(input)}>
      {label}
    </Button>
  )
}
function BreakdownReviewActions({
  workspace,
  revision,
  current,
  dirty,
  pending,
  request
}: BreakdownActionProps): React.JSX.Element | null {
  const breakdown = current?.at(-1)
  if (!breakdown) return null
  const errors = validateBreakdown(
    breakdown.content,
    revision.content.requirements.map(({ id }) => id),
    revision.decisions.map(({ id }) => id),
    true
  )
  const blocked =
    pending || workspace.idea.archived || dirty || !revision.reviewedAt || errors.length > 0
  return (
    <>
      <Group>
        <BreakdownCommand
          label="Mark breakdown reviewed"
          disabled={blocked || Boolean(breakdown.reviewedAt)}
          input={{
            action: 'reviewBreakdown',
            ideaId: workspace.idea.id,
            breakdownId: breakdown.id
          }}
          request={request}
        />
        <BreakdownCommand
          label={breakdown.batch ? 'Reconcile local batch' : 'Create local Work Item batch'}
          disabled={blocked || !breakdown.reviewedAt || !workspace.idea.projectId}
          input={{
            action: 'createBatch',
            ideaId: workspace.idea.id,
            breakdownId: breakdown.id,
            conversationId: workspace.conversationId
          }}
          request={request}
        />
      </Group>
      {errors.map((error) => (
        <Text key={error} role="alert">
          {error}
        </Text>
      ))}
    </>
  )
}
function BreakdownActions(options: BreakdownActionProps): React.JSX.Element {
  const { workspace, revision, current, dirty, pending, request, save } = options
  const blocked = pending || workspace.idea.archived || Boolean(current?.at(-1)?.batch)
  return (
    <Stack gap="xs">
      <Group>
        <BreakdownCommand
          label="Generate task breakdown"
          disabled={blocked || dirty || !revision.reviewedAt}
          input={{
            action: 'generateBreakdown',
            ideaId: workspace.idea.id,
            conversationId: workspace.conversationId,
            revisionId: revision.id,
            baseBreakdownId: current?.at(-1)?.id ?? null
          }}
          request={request}
        />
        {pending && (
          <Button
            className={ideaButtonClass}
            onClick={() =>
              void workspace.state.request({
                action: 'cancelGeneration',
                ideaId: workspace.idea.id
              })
            }
          >
            Cancel generation
          </Button>
        )}
        <Button
          className={ideaButtonClass}
          disabled={blocked || !dirty}
          onClick={() => void save()}
        >
          Save breakdown draft
        </Button>
      </Group>
      <BreakdownReviewActions {...options} />
      {!workspace.idea.projectId && (
        <Text size="sm">
          Attach this Idea to one Project in Idea overview before creating work.
        </Text>
      )}
    </Stack>
  )
}
function BreakdownTickets({
  content,
  revision,
  change,
  read
}: {
  content: BreakdownContent
  revision: SpecificationRevision
  change: (content: BreakdownContent) => void
  read: () => BreakdownContent
}): React.JSX.Element {
  return (
    <>
      {content.tickets.map((ticket) => (
        <TicketFields
          key={ticket.id}
          ticket={ticket}
          content={content}
          revision={revision}
          onSplit={() => {
            const current = read()
            const source = current.tickets.find(({ id }) => id === ticket.id)!
            change({
              ...current,
              tickets: [
                ...current.tickets,
                { ...source, id: crypto.randomUUID(), title: `${source.title} (split)` }
              ]
            })
          }}
          onRemove={() => {
            const current = read()
            change({
              ...current,
              tickets: current.tickets
                .filter(({ id }) => id !== ticket.id)
                .map((item) => ({
                  ...item,
                  blockers: item.blockers.filter(({ ticketId }) => ticketId !== ticket.id)
                }))
            })
          }}
          onMerge={(target) => change(mergeTickets(read(), ticket.id, target))}
        />
      ))}
    </>
  )
}
function useBreakdownEditor(
  props: BreakdownProps,
  revision: SpecificationRevision,
  request: (input: IdeaRequest) => Promise<boolean>
): {
  form: React.RefObject<HTMLFormElement | null>
  content: BreakdownContent
  dirty: boolean
  error: string | null
  version: number
  baseId: string | undefined
  change: (content: BreakdownContent) => void
  markDirty: () => void
  save: () => Promise<string | null>
  read: () => BreakdownContent
  discard: () => void
} {
  const latest = props.idea.breakdowns
    ?.filter((item) => item.specificationRevisionId === revision.id)
    .at(-1)
  const [edited, setEdited] = useState<BreakdownContent | null>(null)
  const [dirty, setDirty] = useState(false)
  const [base, setBase] = useState(latest)
  const current = dirty ? base : latest
  const [version, setVersion] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const form = useRef<HTMLFormElement>(null)
  const content = edited ?? current?.content ?? { tickets: [], deferrals: [] }
  const read = (): BreakdownContent =>
    form.current ? readBreakdown(form.current, content, revision) : content
  const markDirty = (): void => {
    if (!dirty) setBase(latest)
    setDirty(true)
  }
  const change = (next: BreakdownContent): void => {
    markDirty()
    setEdited(next)
    setDirty(true)
    setVersion((value) => value + 1)
  }
  const discard = (): void => {
    setEdited(null)
    setDirty(false)
    setVersion((value) => value + 1)
    setError(null)
  }
  const save = async (): Promise<string | null> => {
    if (!form.current?.reportValidity()) return 'Complete all required ticket fields.'
    const next = read()
    const schema = breakdownContentSchema.safeParse(next)
    const errors = validateBreakdown(
      next,
      revision.content.requirements.map(({ id }) => id),
      revision.decisions.map(({ id }) => id),
      false
    )
    const message = !schema.success
      ? schema.error.issues.map((issue) => issue.message).join(' ')
      : errors.join(' ')
    if (message) {
      setError(message)
      return message
    }
    if (
      !(await request({
        action: 'saveBreakdown',
        ideaId: props.idea.id,
        revisionId: revision.id,
        baseBreakdownId: current?.id ?? null,
        content: next
      }))
    )
      return 'Could not save breakdown.'
    discard()
    return null
  }
  useTabGuard(`breakdown:${props.idea.id}`, { dirty, save, discard })
  return {
    form,
    content,
    dirty,
    error,
    version,
    baseId: current?.id,
    change,
    markDirty,
    save,
    read,
    discard
  }
}
type BreakdownEditorState = Omit<ReturnType<typeof useBreakdownEditor>, 'form'>
function BreakdownForm({
  form,
  editor,
  revision,
  disabled
}: {
  form: React.RefObject<HTMLFormElement | null>
  editor: BreakdownEditorState
  revision: SpecificationRevision
  disabled: boolean
}): React.JSX.Element {
  return (
    <form
      ref={form}
      key={`${editor.baseId}:${editor.version}`}
      onChange={editor.markDirty}
      onSubmit={(event) => {
        event.preventDefault()
        void editor.save()
      }}
    >
      <fieldset disabled={disabled} className="min-w-0 border-0 p-0">
        <Stack>
          <BreakdownTickets
            content={editor.content}
            revision={revision}
            change={editor.change}
            read={editor.read}
          />
          {editor.content.tickets.length > 0 && (
            <BreakdownCoverage revision={revision} content={editor.content} />
          )}
        </Stack>
      </fieldset>
    </form>
  )
}
function BreakdownEditorStatus({
  revision,
  breakdown,
  editor
}: {
  revision: SpecificationRevision
  breakdown: NonNullable<Idea['breakdowns']>[number] | undefined
  editor: BreakdownEditorState
}): React.JSX.Element {
  return (
    <>
      <Title order={3}>Task breakdown</Title>
      <Text>
        Specification revision {revision.number} -{' '}
        {editor.dirty
          ? 'Unsaved edits'
          : breakdown
            ? `Breakdown ${breakdown.number} - ${breakdown.reviewedAt ? 'Reviewed' : 'Draft'}`
            : 'No breakdown yet'}
      </Text>
      {editor.dirty && breakdown?.id !== editor.baseId && (
        <Text role="alert">
          A newer breakdown is available. Your edits are retained; discard to reload or compare
          before saving.
        </Text>
      )}
      {breakdown?.batch && (
        <Text size="sm">Review specification impact to change derived work.</Text>
      )}
      {editor.error && <Text role="alert">{editor.error}</Text>}
    </>
  )
}
function BreakdownBatchLinks({
  breakdown,
  onOpen
}: {
  breakdown: NonNullable<Idea['breakdowns']>[number] | undefined
  onOpen: (id: string) => void
}): React.JSX.Element {
  return (
    <>
      {breakdown?.batch?.map(({ workItemId, ticketId }) => (
        <Button key={ticketId} className={ideaButtonClass} onClick={() => onOpen(workItemId)}>
          Open Work Item: {breakdown.content.tickets.find(({ id }) => id === ticketId)?.title}
        </Button>
      ))}
    </>
  )
}
function BreakdownEditor({
  revision,
  ...props
}: BreakdownProps & { revision: SpecificationRevision }): React.JSX.Element {
  const { pending, request } = useBreakdownRequest(props)
  const { form, ...editor } = useBreakdownEditor(props, revision, request)
  const current = props.idea.breakdowns?.filter(
    (item) => item.specificationRevisionId === revision.id
  )
  const breakdown = current?.at(-1)
  const disabled = pending || props.idea.archived || Boolean(breakdown?.batch)
  return (
    <Stack>
      <BreakdownEditorStatus revision={revision} breakdown={breakdown} editor={editor} />
      <BreakdownActions
        workspace={props}
        revision={revision}
        current={current}
        dirty={editor.dirty}
        pending={pending}
        request={request}
        save={editor.save}
      />
      <BreakdownForm form={form} editor={editor} revision={revision} disabled={disabled} />
      {editor.content.tickets.length > 0 && (
        <Button
          className={ideaButtonClass}
          disabled={disabled}
          onClick={() => editor.change(editor.read())}
        >
          Refresh coverage preview
        </Button>
      )}
      {editor.dirty && (
        <Button className={ideaButtonClass} disabled={pending} onClick={editor.discard}>
          Discard breakdown edits
        </Button>
      )}
      <BreakdownBatchLinks breakdown={breakdown} onOpen={props.onOpenWorkItem} />
    </Stack>
  )
}
export default function IdeaBreakdown(props: BreakdownProps): React.JSX.Element | null {
  const revision = props.idea.revisions.at(-1)
  return revision ? <BreakdownEditor key={revision.id} {...props} revision={revision} /> : null
}
