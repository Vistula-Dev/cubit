import { Group, Stack, Text, Title } from '@mantine/core'
import {
  ArrowCounterClockwiseIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckCircleIcon,
  FloppyDiskIcon,
  ListPlusIcon,
  MagicWandIcon,
  PencilSimpleIcon,
  PlusIcon,
  StopIcon
} from '@phosphor-icons/react'
import { useContext, useRef, useState } from 'react'
import {
  breakdownContentSchema,
  breakdownIssues,
  type BreakdownContent
} from '../../../../shared/ideas/ideaDelivery'
import type { Idea, IdeaRequest, SpecificationRevision } from '../../../../shared/ideas/ideas'
import { activeExclusions, withoutExcludedScope } from '../../../../shared/ideas/scopeExclusions'
import { breakdownChanges, mergeTickets, readBreakdown } from './breakdownForms'
import { discardedRevisionNote } from './ideaForms'
import { projectStore } from '../workbench/entityStores'
import { TabContext, useTabGuard } from '../workbench/tabContext'
import { breakdownDraftKey, keptBreakdownSchema } from './keptIdeaDrafts'
import type { IdeaState } from './useIdeas'
import { BreakdownCoverage, TicketFields } from './BreakdownFields'
import { ExcludedScope } from './ScopeExclusions'
import { IconButton } from '../IconButton'
import type { Conversation } from '../../../../shared/conversations'
import { useStageTarget } from './useStageTarget'
import { StageModelSelect } from './StageModelSelect'

interface BreakdownProps {
  idea: Idea
  state: IdeaState
  conversationId: string
  conversations: Conversation[]
  onOpenWorkItem: (id: string) => void
}
function useBreakdownRequest(props: BreakdownProps): {
  pending: boolean
  request: (request: IdeaRequest) => Promise<boolean>
} {
  const [pending, setPending] = useState(false)
  const request = async (input: IdeaRequest): Promise<boolean> => {
    setPending(true)
    return await (async () => {
      return Boolean(await props.state.request(input))
    })().finally(() => {
      setPending(false)
    })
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
  icon,
  disabled,
  input,
  request
}: {
  label: string
  icon: React.ReactNode
  disabled: boolean
  input: IdeaRequest
  request: (input: IdeaRequest) => Promise<boolean>
}): React.JSX.Element {
  return (
    <IconButton label={label} icon={icon} disabled={disabled} onClick={() => void request(input)} />
  )
}
function BreakdownReviewActions({
  workspace,
  revision,
  current,
  dirty,
  pending,
  request,
  errors
}: BreakdownActionProps & { errors: string[] }): React.JSX.Element | null {
  const breakdown = current?.at(-1)
  if (!breakdown) return null
  const blocked =
    pending || workspace.idea.archived || dirty || !revision.reviewedAt || errors.length > 0
  return (
    <>
      <BreakdownCommand
        label="Mark breakdown reviewed"
        icon={<CheckCircleIcon aria-hidden size={18} />}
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
        icon={<ListPlusIcon aria-hidden size={18} />}
        disabled={blocked || !breakdown.reviewedAt || !workspace.idea.projectId}
        input={{
          action: 'createBatch',
          ideaId: workspace.idea.id,
          breakdownId: breakdown.id,
          conversationId: workspace.conversationId
        }}
        request={request}
      />
    </>
  )
}
function BreakdownActions({
  children,
  ...options
}: BreakdownActionProps & { children: React.ReactNode }): React.JSX.Element {
  const { workspace, revision, current, dirty, pending, request, save } = options
  const breakdown = current?.at(-1)
  const blocked = pending || workspace.idea.archived || Boolean(breakdown?.batch)
  const stage = useStageTarget(
    'ideas.breakdownTarget',
    workspace.conversations.find(({ id }) => id === workspace.conversationId)?.target
  )
  const errors = breakdown
    ? breakdownIssues(
        breakdown.content,
        revision.content.requirements.map(({ id }) => id),
        revision.decisions.map(({ id }) => id),
        true
      )
    : []
  return (
    <Stack gap="xs">
      <Group>
        <StageModelSelect stage={stage} disabled={blocked || dirty || !revision.reviewedAt} />
      </Group>
      <Group
        gap={2}
        wrap="nowrap"
        className="overflow-x-auto"
        role="group"
        aria-label="Task breakdown controls"
      >
        <BreakdownCommand
          label="Generate task breakdown"
          icon={<MagicWandIcon aria-hidden size={18} />}
          disabled={blocked || dirty || !revision.reviewedAt}
          input={{
            action: 'generateBreakdown',
            ideaId: workspace.idea.id,
            conversationId: workspace.conversationId,
            revisionId: revision.id,
            baseBreakdownId: current?.at(-1)?.id ?? null,
            target: stage.target ?? undefined
          }}
          request={request}
        />
        {pending && (
          <IconButton
            label="Cancel generation"
            icon={<StopIcon aria-hidden size={18} />}
            onClick={() =>
              void workspace.state.request({
                action: 'cancelGeneration',
                ideaId: workspace.idea.id
              })
            }
          />
        )}
        <IconButton
          label="Save breakdown draft"
          icon={<FloppyDiskIcon aria-hidden size={18} />}
          disabled={blocked || !dirty}
          onClick={() => void save()}
        />
        <BreakdownReviewActions {...options} errors={errors} />
        {children}
      </Group>
      {errors.map((error) => (
        <Text key={error} role="alert">
          {error}
        </Text>
      ))}
      {!workspace.idea.projectId && (
        <Text size="sm">
          Attach this Idea to one Project in Idea overview before creating work.
        </Text>
      )}
    </Stack>
  )
}
interface BreakdownTicketsProps {
  content: BreakdownContent
  revision: SpecificationRevision
  editing: boolean
  dirty: boolean
  change: (content: BreakdownContent) => void
  snapshot: (content: BreakdownContent) => void
  read: () => BreakdownContent
  onDirty: () => void
  index: number
  setIndex: (index: number) => void
}

function AddTicketButton({
  content,
  editing,
  read,
  change,
  setIndex
}: Pick<
  BreakdownTicketsProps,
  'content' | 'editing' | 'read' | 'change' | 'setIndex'
>): React.JSX.Element {
  const count = content.tickets.length
  return (
    <IconButton
      label="Add ticket"
      icon={<PlusIcon aria-hidden size={18} />}
      disabled={!editing || count >= 100}
      onClick={() => {
        const current = read()
        change({
          ...current,
          tickets: [
            ...current.tickets,
            {
              id: crypto.randomUUID(),
              title: '',
              objective: '',
              exclusions: '',
              acceptanceCriteria: [],
              requirementIds: [],
              decisionIds: [],
              blockers: []
            }
          ]
        })
        setIndex(count)
      }}
    />
  )
}

function TicketCarouselControls({
  content,
  editing,
  change,
  read,
  index,
  setIndex,
  dirty,
  snapshot
}: BreakdownTicketsProps): React.JSX.Element {
  const count = content.tickets.length
  const navigate = (next: number): void => {
    if (editing && dirty) snapshot(read())
    setIndex(next)
  }
  return (
    <Group justify="space-between" wrap="nowrap">
      <Group gap={2} wrap="nowrap" aria-label="Ticket navigation">
        <IconButton
          label="Previous ticket"
          icon={<ArrowLeftIcon aria-hidden size={18} />}
          disabled={index <= 0}
          onClick={() => navigate(index - 1)}
        />
        <Text aria-live="polite" size="sm">
          {count ? index + 1 : 0} of {count}
        </Text>
        <IconButton
          label="Next ticket"
          icon={<ArrowRightIcon aria-hidden size={18} />}
          disabled={index >= count - 1}
          onClick={() => navigate(index + 1)}
        />
      </Group>
      <AddTicketButton
        content={content}
        editing={editing}
        read={read}
        change={change}
        setIndex={setIndex}
      />
    </Group>
  )
}

function BreakdownTickets(props: BreakdownTicketsProps): React.JSX.Element {
  const { content, revision, change, read, editing, index, setIndex, onDirty } = props
  return (
    <section aria-label="Tickets" className="min-w-0">
      <Stack gap="xs">
        <TicketCarouselControls {...props} />
        {content.tickets.map((ticket, position) => (
          <div key={ticket.id} hidden={position !== index}>
            <TicketFields
              ticket={ticket}
              content={content}
              revision={revision}
              editing={editing}
              onChange={onDirty}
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
                setIndex(current.tickets.length)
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
                setIndex(Math.min(index, current.tickets.length - 2))
              }}
              onMerge={(target) => {
                const merged = mergeTickets(read(), ticket.id, target)
                change(merged)
                setIndex(merged.tickets.findIndex(({ id }) => id === target))
              }}
            />
          </div>
        ))}
      </Stack>
    </section>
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
  snapshot: (content: BreakdownContent) => void
  markDirty: () => void
  save: () => Promise<string | null>
  read: () => BreakdownContent
  discard: () => void
} {
  const latest = props.idea.breakdowns
    ?.filter((item) => item.specificationRevisionId === revision.id)
    .at(-1)
  const tab = useContext(TabContext)
  const keptKey = breakdownDraftKey(props.idea.id)
  const [kept] = useState(() => keptBreakdownSchema.safeParse(tab?.getValue(keptKey)).data)
  const [edited, setEdited] = useState<BreakdownContent | null>(kept?.content ?? null)
  const [dirty, setDirty] = useState(!!kept)
  const [base, setBase] = useState(() =>
    // The Specification may have a newer revision than the one these edits began from.
    kept
      ? props.idea.breakdowns?.find(
          ({ id, specificationRevisionId }) =>
            id === kept.baseId && specificationRevisionId === revision.id
        )
      : latest
  )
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
    setVersion((value) => value + 1)
  }
  const discard = (): void => {
    tab?.setValue(keptKey, undefined)
    setEdited(null)
    setDirty(false)
    setVersion((value) => value + 1)
    setError(null)
  }
  const saveIssue = (next: BreakdownContent): string | null => {
    const schema = breakdownContentSchema.safeParse(next)
    const errors = breakdownIssues(
      next,
      revision.content.requirements.map(({ id }) => id),
      revision.decisions.map(({ id }) => id),
      false
    )
    return (
      (schema.success
        ? errors.join(' ')
        : schema.error.issues.map((issue) => issue.message).join(' ')) || null
    )
  }
  const save = async (): Promise<string | null> => {
    const next = read()
    const message = saveIssue(next)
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
  useTabGuard(`breakdown:${props.idea.id}`, {
    dirty,
    describe: () => ({
      id: `breakdown:${props.idea.id}`,
      name: props.idea.title,
      type: 'Task breakdown',
      project: projectStore.get(props.idea.projectId ?? '')?.name,
      changes: breakdownChanges(current?.content ?? { tickets: [], deferrals: [] }, read()),
      discardNote: discardedRevisionNote('task breakdown', latest?.number)
    }),
    transferError: dirty
      ? 'Save or discard the breakdown draft before opening a floating window.'
      : undefined,
    save,
    saveIssue: () => (saveIssue(read()) ? 'Complete every ticket and coverage field.' : null),
    keep: () => {
      tab?.setValue(keptKey, { baseId: current?.id ?? null, content: read() })
      return null
    },
    discard
  })
  return {
    form,
    content,
    dirty,
    error,
    version,
    baseId: current?.id,
    change,
    snapshot: setEdited,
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
  editing
}: {
  form: React.RefObject<HTMLFormElement | null>
  editor: BreakdownEditorState
  revision: SpecificationRevision
  editing: boolean
}): React.JSX.Element {
  const [index, setIndex] = useState(0)
  const selected = Math.min(index, Math.max(0, editor.content.tickets.length - 1))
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
      <Stack>
        <BreakdownTickets
          content={editor.content}
          revision={revision}
          change={editor.change}
          snapshot={editor.snapshot}
          read={editor.read}
          editing={editing}
          dirty={editor.dirty}
          onDirty={editor.markDirty}
          index={selected}
          setIndex={setIndex}
        />
        {editor.content.tickets.length > 0 && (
          <BreakdownCoverage
            revision={revision}
            content={editor.content}
            editing={editing}
            onChange={editor.markDirty}
            onRefresh={() => {
              if (editor.dirty) editor.snapshot(editor.read())
            }}
          />
        )}
      </Stack>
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
      {editor.error && <Text role="alert">{editor.error}</Text>}
    </>
  )
}
function BreakdownEditor({
  revision,
  ...props
}: BreakdownProps & { revision: SpecificationRevision }): React.JSX.Element {
  const { pending, request } = useBreakdownRequest(props)
  const [editing, setEditing] = useState(false)
  const { form, ...editor } = useBreakdownEditor(props, revision, request)
  const current = props.idea.breakdowns?.filter(
    (item) => item.specificationRevisionId === revision.id
  )
  const breakdown = current?.at(-1)
  const disabled = pending || props.idea.archived || Boolean(breakdown?.batch)
  return (
    <Stack>
      <BreakdownEditorStatus revision={revision} breakdown={breakdown} editor={editor} />
      <ExcludedScope exclusions={activeExclusions(props.idea, revision)} />
      <BreakdownActions
        workspace={props}
        revision={revision}
        current={current}
        dirty={editor.dirty}
        pending={pending}
        request={request}
        save={editor.save}
      >
        <IconButton
          label={editing && !disabled ? 'Finish editing breakdown' : 'Edit breakdown'}
          icon={<PencilSimpleIcon aria-hidden size={18} />}
          disabled={disabled}
          onClick={() => {
            if (editing && editor.dirty) editor.snapshot(editor.read())
            setEditing(!editing)
          }}
        />
        <IconButton
          label="Discard breakdown edits"
          icon={<ArrowCounterClockwiseIcon aria-hidden size={18} />}
          disabled={pending || !editor.dirty}
          onClick={editor.discard}
        />
      </BreakdownActions>
      <BreakdownForm
        form={form}
        editor={editor}
        revision={revision}
        editing={editing && !disabled}
      />
    </Stack>
  )
}
export function IdeaBreakdown(props: BreakdownProps): React.JSX.Element | null {
  const revision = props.idea.revisions.at(-1)
  return revision ? (
    <BreakdownEditor
      key={revision.id}
      {...props}
      revision={withoutExcludedScope(props.idea, revision)}
    />
  ) : null
}
