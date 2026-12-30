import { Group, Stack, Text, Tooltip } from '@mantine/core'
import { BookBookmarkIcon, ListBulletsIcon, UserCircleIcon, type Icon } from '@phosphor-icons/react'
import { useEffect, useState, type ReactNode } from 'react'
import { specificationDiff } from '../../components/ideas/specificationDiff'
import { convertHtmlToMarkdown } from '../../utils/convertHtmlToMarkdown'
import { descriptionDiff, listDiff, type DraftDiff, type DraftDiffPart } from './draftDiff'
import type { TaskItem } from './metadataDraft'
import type { TaskDraftChange } from './taskDraftChanges'
import { useTaskSource } from './taskSourceContext'
import type { TaskSourceControls } from './useTaskSourceControls'

interface Props {
  item: TaskItem
  controls: TaskSourceControls
  changes: TaskDraftChange[]
  /** The actions that follow the reviewed changes. */
  children: ReactNode
}

function DestinationDetail({
  label,
  icon: DetailIcon,
  value
}: {
  label: string
  icon: Icon
  value: string
}): React.JSX.Element {
  return (
    <Group gap={4} wrap="nowrap">
      <Tooltip label={label} classNames={{ tooltip: '!bg-background !text-foreground' }}>
        <span role="img" aria-label={label} tabIndex={0} className="inline-flex shrink-0">
          <DetailIcon size={18} aria-hidden />
        </span>
      </Tooltip>
      <Text size="sm">{value}</Text>
    </Group>
  )
}

function Destination({ item, controls }: Pick<Props, 'item' | 'controls'>): React.JSX.Element {
  const snapshot = controls.snapshot
  const list = snapshot?.projects
    .find((project) => project.id === item.projectId)
    ?.binding?.lists.find((list) => list.id === item.task.listId)
  const account = snapshot?.account
  const github = item.task.vendor === 'github'
  return (
    <>
      <Group gap="md">
        <DestinationDetail
          label={github ? 'Repository' : 'List'}
          icon={github ? BookBookmarkIcon : ListBulletsIcon}
          value={list?.name ?? 'Unavailable'}
        />
        <DestinationDetail
          label="Account"
          icon={UserCircleIcon}
          value={account?.id === item.task.accountId ? account.name : 'Disconnected'}
        />
      </Group>
      {list && (
        <Text size="xs" className="!text-foreground-secondary">
          Visible to everyone with access to {list.name}
        </Text>
      )}
    </>
  )
}

const sides = {
  before: { title: 'Before', Change: 'del', highlight: 'bg-danger/40' },
  after: { title: 'After', Change: 'ins', highlight: 'bg-kanban-done/40' }
} as const

function DiffSide({
  side,
  parts
}: {
  side: keyof DraftDiff
  parts: DraftDiffPart[]
}): React.JSX.Element {
  const { title, Change, highlight } = sides[side]
  return (
    <div>
      <span className="text-foreground-secondary">{title}: </span>
      {parts.map((part, index) => {
        if (part.change === 'unchanged') return <span key={index}>{part.text}</span>
        if (part.change === 'omitted')
          return (
            <span key={index} className="my-1 block text-foreground-secondary">
              ⋯ {part.text} ⋯
            </span>
          )
        return (
          <Change key={index} className={`rounded-sm no-underline ${highlight}`}>
            {part.text}
          </Change>
        )
      })}
    </div>
  )
}

function ChangeCard({ label, diff }: { label: string; diff: DraftDiff }): React.JSX.Element {
  return (
    <Stack
      component="section"
      aria-label={label}
      gap={4}
      className="rounded border border-foreground-secondary/30 bg-background p-2 whitespace-pre-wrap [overflow-wrap:anywhere]"
    >
      <Text size="sm" fw={600}>
        {label}
      </Text>
      <DiffSide side="before" parts={diff.before} />
      <DiffSide side="after" parts={diff.after} />
    </Stack>
  )
}

function DescriptionCard({ change }: { change: TaskDraftChange }): React.JSX.Element {
  const { label, oldValue, newValue } = change
  const [diff, setDiff] = useState<DraftDiff>({ before: [], after: [] })
  useEffect(() => {
    let active = true
    const convert = (html: string): Promise<string> =>
      convertHtmlToMarkdown(html)
        .then((markdown) => markdown.trim() || 'None')
        .catch(() => html)
    void Promise.all([convert(oldValue), convert(newValue)]).then(([before, after]) => {
      if (active) setDiff(descriptionDiff(before, after))
    })
    return () => {
      active = false
    }
  }, [oldValue, newValue])
  return <ChangeCard label={label} diff={diff} />
}

function FieldChange({ change }: { change: TaskDraftChange }): React.JSX.Element {
  const { label, oldValue, newValue } = change
  if (change.field === 'description') return <DescriptionCard change={change} />
  const compare =
    change.field === 'assigneeIds' || change.field === 'labels' ? listDiff : specificationDiff
  return <ChangeCard label={label} diff={compare(oldValue, newValue)} />
}

export function TaskDraftReview({ item, controls, changes, children }: Props): React.JSX.Element {
  const { site } = useTaskSource()
  const reference =
    item.task.vendor === 'github' ? '#' + item.task.id.split('_')[1] : 'CU-' + item.task.id
  return (
    <Stack
      component="section"
      aria-label={site + ' changes'}
      gap="xs"
      className="text-sm break-words"
    >
      <Text size="sm">
        {reference} · {item.name}
      </Text>
      <Destination item={item} controls={controls} />
      {changes.map((change) => (
        <FieldChange key={change.label} change={change} />
      ))}
      <Group>{children}</Group>
    </Stack>
  )
}
