import { StageSuggestion } from './StageSuggestion'
import { useTaskSource } from './taskSourceContext'
import {
  Badge,
  Button,
  Checkbox,
  Group,
  MultiSelect,
  Select,
  Stack,
  Text,
  TextInput,
  Tooltip
} from '@mantine/core'
import {
  ArrowRightIcon,
  BookBookmarkIcon,
  FlagIcon,
  InfoIcon,
  ListChecksIcon,
  RecordIcon,
  UserIcon,
  type Icon
} from '@phosphor-icons/react'
import { useRef, useState, type ComponentType, type ReactNode, type RefObject } from 'react'
import type {
  LinkPreview,
  PublicationPreview
} from '../../../../shared/integrations/taskSources/publication'
import { buttonClass, inputClasses, secondaryClass } from '../../components/controlClasses'
import type { TaskSourceSnapshot } from '../../../../shared/integrations/taskSources/contracts'
import { useTaskSourceControls, type TaskSourceControls } from './useTaskSourceControls'

/** What a control for the publication or link of one Work Item needs. */
export interface WorkItemLinkProps {
  projectId: string
  workItemId: string
  controls: TaskSourceControls
}

function PreviewText({
  name,
  description,
  metadata,
  header
}: {
  name: string
  description: string
  metadata?: ReactNode
  header?: ReactNode
}): React.JSX.Element {
  return (
    <Stack gap="xs" className="border border-foreground-secondary/30 rounded p-3">
      {header}
      <Text fw={600}>{name}</Text>
      {metadata}
      <Text
        component="pre"
        size="sm"
        className="whitespace-pre-wrap break-words max-h-72 overflow-auto"
      >
        {description}
      </Text>
    </Stack>
  )
}

function PublishReview({
  previews,
  controls,
  onClose
}: {
  previews: PublicationPreview[]
  controls: TaskSourceControls
  onClose: () => void
}): React.JSX.Element {
  const { label } = useTaskSource()
  return (
    <Stack gap="sm" aria-label={`${label} publication preview`}>
      {previews.map((preview) => (
        <Stack key={preview.workItemId} gap="xs">
          <Text size="sm">
            Account {preview.accountId} → {preview.listName} ({preview.listId}); parent:{' '}
            {preview.parentId ?? 'none'}
          </Text>
          <PreviewText name={preview.name} description={preview.description} />
        </Stack>
      ))}
      <Text size="sm">
        {label} will own the linked title, assignees and external metadata. Cubit keeps accepted
        scope and execution. Assignees and watchers may be notified.
      </Text>
      <Group>
        <Button
          className={buttonClass}
          disabled={controls.busy}
          onClick={() =>
            void controls.run({ action: 'publish', previews }).then((reply) => {
              if (reply.ok) onClose()
            })
          }
        >
          Publish reviewed tasks
        </Button>
        <Button className={secondaryClass} disabled={controls.busy} onClick={onClose}>
          Cancel
        </Button>
      </Group>
    </Stack>
  )
}

function LocalWorkItemSelection({
  projectId,
  snapshot,
  selected,
  setSelected
}: {
  projectId: string
  snapshot: TaskSourceSnapshot | null
  selected: string[]
  setSelected: (value: string[]) => void
}): React.JSX.Element {
  return (
    <MultiSelect
      label="Local Work Items to publish"
      classNames={inputClasses}
      value={selected}
      onChange={setSelected}
      data={(snapshot?.localItems ?? [])
        .filter((item) => item.projectId === projectId)
        .map((item) => ({ value: item.id, label: item.name }))}
    />
  )
}

function PublicationDestination({
  lists,
  listId,
  setListId,
  parentRef
}: {
  lists: { id: string; name: string }[]
  listId: string | null
  setListId: (value: string | null) => void
  parentRef: RefObject<HTMLInputElement | null>
}): React.JSX.Element {
  const { vendor } = useTaskSource()
  return (
    <>
      <Select
        label="Publication destination"
        classNames={inputClasses}
        value={listId}
        onChange={setListId}
        data={lists.map((list) => ({ value: list.id, label: `${list.name} (${list.id})` }))}
      />
      {vendor === 'clickup' && (
        <TextInput
          spellCheck={false}
          label="Parent task ID (optional, same List)"
          classNames={inputClasses}
          defaultValue=""
          ref={parentRef}
        />
      )}
    </>
  )
}

export function PublishForm({
  projectId,
  workItemId,
  controls,
  initialSelection = []
}: Pick<WorkItemLinkProps, 'projectId' | 'controls'> & {
  /** Leaves the choice of Work Items to the user if it is absent. */
  workItemId?: string
  initialSelection?: string[]
}): React.JSX.Element {
  const lists =
    controls.snapshot?.projects.find((project) => project.id === projectId)?.binding?.lists ?? []
  const [listId, setListId] = useState<string | null>(lists[0]?.id ?? null)
  const parentRef = useRef<HTMLInputElement>(null)
  const [selected, setSelected] = useState<string[]>(initialSelection)
  const [previews, setPreviews] = useState<PublicationPreview[]>([])
  const ids = workItemId ? [workItemId] : selected
  const preview = async (): Promise<void> => {
    if (!listId) return
    const reply = await controls.run({
      action: 'previewPublish',
      projectId,
      listId,
      workItemIds: ids,
      parentId: parentRef.current?.value.trim() || null
    })
    if (reply.ok) setPreviews(reply.publicationPreviews)
  }
  if (previews.length)
    return <PublishReview previews={previews} controls={controls} onClose={() => setPreviews([])} />
  return (
    <Stack gap="xs">
      {!workItemId && (
        <LocalWorkItemSelection
          projectId={projectId}
          snapshot={controls.snapshot}
          selected={selected}
          setSelected={setSelected}
        />
      )}
      <PublicationDestination {...{ lists, listId, setListId, parentRef }} />
      <Button
        className={secondaryClass}
        disabled={controls.busy || !listId || !ids.length}
        onClick={() => void preview()}
      >
        Preview publication
      </Button>
    </Stack>
  )
}

function PreviewMetadataField({
  icon: Icon,
  label,
  children
}: {
  icon: Icon
  label: string
  children: ReactNode
}): React.JSX.Element {
  return (
    <Group gap={6} wrap="nowrap" className="min-w-0">
      <Tooltip label={label} classNames={{ tooltip: '!bg-background-secondary !text-foreground' }}>
        <span
          role="img"
          aria-label={label}
          tabIndex={0}
          className="inline-flex shrink-0 text-foreground-secondary"
        >
          <Icon size={18} aria-hidden />
        </span>
      </Tooltip>
      <Text size="sm">{children}</Text>
    </Group>
  )
}

function PreviewMetadata({ preview }: { preview: LinkPreview }): React.JSX.Element {
  const { statusLabel } = useTaskSource()
  return (
    <Stack gap="xs">
      <Group gap="md">
        <PreviewMetadataField icon={ListChecksIcon} label={statusLabel}>
          {preview.status}
        </PreviewMetadataField>
        {!preview.labels && (
          <PreviewMetadataField icon={FlagIcon} label="Priority">
            {preview.priority ?? 'none'}
          </PreviewMetadataField>
        )}
        <PreviewMetadataField icon={UserIcon} label="Assigned">
          {preview.assignees.map((user) => user.name).join(', ') || 'nobody'}
        </PreviewMetadataField>
      </Group>
      {!!preview.labels?.length && (
        <Group gap="xs" aria-label="Labels">
          {preview.labels.map((label) => (
            <Badge key={label} className="!bg-background-secondary !text-foreground !normal-case">
              {label}
            </Badge>
          ))}
        </Group>
      )}
    </Stack>
  )
}

function LinkSummary({
  preview,
  account
}: {
  preview: LinkPreview
  account: TaskSourceSnapshot['account']
}): React.JSX.Element {
  const { vendor } = useTaskSource()
  if (vendor === 'github') {
    const accountName = account?.id === preview.accountId ? account.name : 'Account unavailable'
    const issueNumber = preview.taskId.split('_')[1]
    return (
      <>
        <Group gap="xs" aria-label="Import source">
          <PreviewMetadataField icon={UserIcon} label="GitHub account">
            {accountName}
          </PreviewMetadataField>
          <ArrowRightIcon size={16} aria-hidden className="text-foreground-secondary" />
          <PreviewMetadataField icon={BookBookmarkIcon} label="Repository">
            {preview.listName}
          </PreviewMetadataField>
        </Group>
        <PreviewText
          name={preview.name}
          description={preview.description}
          header={
            <PreviewMetadataField icon={RecordIcon} label="GitHub Issue">
              #{issueNumber}
            </PreviewMetadataField>
          }
          metadata={<PreviewMetadata preview={preview} />}
        />
      </>
    )
  }
  return (
    <>
      <Text size="sm">
        Account {preview.accountId} → {preview.listName} ({preview.listId}) · Task {preview.taskId}
      </Text>
      <PreviewText
        name={preview.name}
        description={preview.description}
        metadata={<PreviewMetadata preview={preview} />}
      />
    </>
  )
}

export function LinkReview({
  preview,
  controls,
  onClose
}: {
  preview: LinkPreview
  controls: TaskSourceControls
  onClose: () => void
}): React.JSX.Element {
  const { label } = useTaskSource()
  const [approved, setApproved] = useState(false)
  return (
    <Stack gap="xs" aria-label={`${label} linking preview`}>
      <LinkSummary preview={preview} account={controls.snapshot?.account ?? null} />
      {!preview.workItemId && (
        <StageSuggestion
          key={JSON.stringify([label, preview.projectId, preview.taskId])}
          projectId={preview.projectId}
          taskId={preview.taskId}
        />
      )}
      <Checkbox
        classNames={{
          input: 'checked:!bg-foreground checked:!border-foreground',
          icon: '!text-background',
          label: '!text-foreground'
        }}
        label={`${label} owns title, assignees and external metadata. Cubit keeps accepted scope and execution.`}
        checked={approved}
        onChange={(event) => setApproved(event.currentTarget.checked)}
      />
      <Group gap="xs" wrap="nowrap" align="start" className="text-foreground-secondary">
        <InfoIcon size={16} aria-hidden className="shrink-0 mt-0.5" />
        <Text size="xs" className="!text-foreground-secondary">
          {preview.workItemId
            ? 'The existing local accepted description will be preserved.'
            : 'The reviewed description becomes the new draft Work Item’s initial scope. No agent will start.'}
        </Text>
      </Group>
      <Group>
        <Button
          className={buttonClass}
          disabled={controls.busy || !approved}
          onClick={() =>
            void controls.run({ action: 'link', preview }).then((reply) => {
              if (reply.ok) onClose()
            })
          }
        >
          {preview.workItemId ? 'Link reviewed task' : 'Import reviewed task'}
        </Button>
        <Button className={secondaryClass} onClick={onClose} disabled={controls.busy}>
          Cancel
        </Button>
      </Group>
    </Stack>
  )
}

function PublicationReconciliation({
  workItemId,
  controls
}: {
  workItemId: string
  controls: TaskSourceControls
}): React.JSX.Element {
  const [taskId, setTaskId] = useState('')
  return (
    <Stack gap="xs">
      <Button
        className={secondaryClass}
        disabled={controls.busy}
        onClick={() => void controls.run({ action: 'reconcilePublication', workItemId })}
      >
        Reconcile publication
      </Button>
      <Text size="xs">
        If no matching task exists, create it manually with the reviewed content below, then enter
        its ID. Cubit will not retry an uncertain create.
      </Text>
      <TextInput
        spellCheck={false}
        label="Verified remote task ID for manual reconciliation"
        classNames={inputClasses}
        value={taskId}
        onChange={(event) => setTaskId(event.currentTarget.value)}
      />
      <Button
        className={buttonClass}
        disabled={controls.busy || !taskId.trim()}
        onClick={() =>
          void controls.run({ action: 'reconcilePublication', workItemId, taskId: taskId.trim() })
        }
      >
        Use verified existing task
      </Button>
    </Stack>
  )
}

export function PublicationOutcomeCard({
  workItemId,
  outcome,
  controls,
  bordered = true
}: TaskSourceSnapshot['publications'][number] & {
  controls: TaskSourceControls
  bordered?: boolean
}): React.JSX.Element {
  return (
    <Stack
      gap="xs"
      className={bordered ? 'border border-foreground-secondary/30 rounded p-3' : undefined}
    >
      <Text>
        {outcome.preview.name}: {outcome.state}
        {outcome.taskId ? ` (${outcome.taskId})` : ''}
      </Text>
      {outcome.error && <Text role="status">{outcome.error}</Text>}
      {outcome.state === 'uncertain' && (
        <>
          <PublicationReconciliation workItemId={workItemId} controls={controls} />
          <PreviewText name={outcome.preview.name} description={outcome.preview.description} />
        </>
      )}
    </Stack>
  )
}

function PublicationOutcomes({
  projectId,
  workItemId,
  snapshot,
  controls
}: WorkItemLinkProps & { snapshot: TaskSourceSnapshot }): React.JSX.Element {
  const outcomes = snapshot.publications.filter(
    (item) => item.outcome.preview.projectId === projectId && item.workItemId === workItemId
  )
  return (
    <Stack gap="xs">
      {outcomes.map((item) => (
        <PublicationOutcomeCard key={item.workItemId} {...item} controls={controls} />
      ))}
    </Stack>
  )
}

export function PublicationControls({
  LinkForm,
  ...props
}: Omit<WorkItemLinkProps, 'controls'> & {
  /** Links an existing task by reference, for trackers without a task browser. */
  LinkForm?: ComponentType<WorkItemLinkProps>
}): React.JSX.Element | null {
  const controls = useTaskSourceControls()
  const { label } = useTaskSource()
  const snapshot = controls.snapshot
  if (!snapshot) return null
  const connected =
    snapshot.account &&
    snapshot.projects.find((project) => project.id === props.projectId)?.binding?.accountId ===
      snapshot.account.id
  const outcomes = snapshot.publications.some((item) => item.workItemId === props.workItemId)
  const uncertain = snapshot.publications.some(
    (item) => item.workItemId === props.workItemId && item.outcome.state === 'uncertain'
  )
  return (
    <Stack component="section" aria-label={`${label} publication and linking`} gap="sm">
      <PublicationOutcomes {...props} snapshot={snapshot} controls={controls} />
      {snapshot.history
        .filter((item) => item.workItemId === props.workItemId)
        .map((item, index) => (
          <Text key={index} size="xs">
            Previously linked: task {item.task.id}, account {item.task.accountId}, List{' '}
            {item.task.listId}. Historical metadata and pending commands are retained.
          </Text>
        ))}
      {connected && !uncertain && (
        <>
          {!outcomes && <PublishForm {...props} controls={controls} />}
          {LinkForm && <LinkForm {...props} controls={controls} />}
        </>
      )}
      {!connected && (
        <Text size="sm">
          Connect the original {label} account and select a Project destination to publish, link, or
          reconcile.
        </Text>
      )}
      {controls.error && <Text role="alert">{controls.error}</Text>}
    </Stack>
  )
}
