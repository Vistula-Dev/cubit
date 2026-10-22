import { Anchor, Button, Group, Select, Stack, Text, Textarea, TextInput } from '@mantine/core'
import { useState } from 'react'
import { useTabGuard, useTabValue } from '../../components/tabContext'
import { ClickUpTaskNotice } from './ClickUpNotices'
import {
  buttonClass,
  secondaryClass,
  inputClasses,
  useClickUp,
  type ClickUpSnapshot
} from './useClickUp'

type TaskItem = ClickUpSnapshot['items'][number]
interface SharedContent {
  name: string
  description: string
}
function SharedContentField({
  field,
  initial,
  onChange
}: {
  field: keyof SharedContent
  initial: string
  onChange: (value: string) => void
}): React.JSX.Element {
  const [value, setValue] = useState(initial)
  const change = (value: string): void => {
    setValue(value)
    onChange(value)
  }
  return field === 'name' ? (
    <TextInput
      classNames={inputClasses}
      label="ClickUp task title"
      value={value}
      onChange={(event) => change(event.currentTarget.value)}
    />
  ) : (
    <Textarea
      classNames={inputClasses}
      label="ClickUp description (Markdown)"
      autosize
      minRows={4}
      maxRows={20}
      value={value}
      onChange={(event) => change(event.currentTarget.value)}
    />
  )
}

function ContentActions({
  changed,
  busy,
  dirty,
  save,
  reload
}: {
  changed: boolean
  busy: boolean
  dirty: boolean
  save: () => Promise<string | null>
  reload: () => void
}): React.JSX.Element {
  return (
    <>
      {changed && (
        <Text role="status">
          ClickUp content changed. Reload current content before saving over it.
        </Text>
      )}
      <Group>
        <Button className={buttonClass} disabled={busy || !dirty} onClick={() => void save()}>
          Save to ClickUp
        </Button>
        <Button className={secondaryClass} disabled={busy} onClick={reload}>
          Reload current content / discard draft
        </Button>
      </Group>
    </>
  )
}

function SharedContentEditor({
  item,
  run,
  busy
}: {
  item: TaskItem
  run: ReturnType<typeof useClickUp>['run']
  busy: boolean
}): React.JSX.Element {
  const [baseline, setBaseline] = useTabValue<SharedContent>('clickup-baseline', {
    name: item.name,
    description: item.description
  })
  const [draft, setDraft] = useTabValue<SharedContent>('clickup-draft', { ...baseline })
  const dirty = draft.name !== baseline.name || draft.description !== baseline.description
  const [version, setVersion] = useState(0)
  const reload = (): void => {
    const current = { name: item.name, description: item.description }
    setBaseline(current)
    setDraft(current)
    setVersion((value) => value + 1)
  }
  const save = async (): Promise<string | null> => {
    const reply = await run({ action: 'edit', workItemId: item.id, baseline, ...draft })
    if (!reply.ok) return reply.error
    setBaseline({ ...draft })
    return null
  }
  useTabGuard('clickup-content', { dirty, save, discard: reload })
  return (
    <Stack gap="sm">
      {(['name', 'description'] as const).map((field) => (
        <SharedContentField
          key={`${field}:${version}`}
          field={field}
          initial={draft[field]}
          onChange={(value) => setDraft((current) => ({ ...current, [field]: value }))}
        />
      ))}
      <ContentActions
        changed={item.name !== baseline.name || item.description !== baseline.description}
        {...{ busy, dirty, save, reload }}
      />
    </Stack>
  )
}

function ExternalStatus({
  item,
  snapshot,
  run,
  busy
}: {
  item: TaskItem
  snapshot: ClickUpSnapshot
  run: ReturnType<typeof useClickUp>['run']
  busy: boolean
}): React.JSX.Element {
  const statuses =
    snapshot.projects
      .find(({ id }) => id === item.projectId)
      ?.binding?.lists.find(({ id }) => id === item.task.listId)?.statuses ?? []
  const [status, setStatus] = useState<string | null>(null)
  return (
    <Group align="end">
      <Select
        className="grow"
        classNames={inputClasses}
        label="ClickUp status (separate from development stage)"
        data={[...new Set([item.task.status, ...statuses])]}
        value={status ?? item.task.status}
        onChange={setStatus}
      />
      <Button
        className={buttonClass}
        disabled={busy || !status || status === item.task.status}
        onClick={() =>
          void run({ action: 'status', workItemId: item.id, status: status! }).then((reply) => {
            if (reply.ok) setStatus(null)
          })
        }
      >
        Update status
      </Button>
    </Group>
  )
}

function TaskDetails({
  item,
  busy,
  run
}: {
  item: TaskItem
  busy: boolean
  run: ReturnType<typeof useClickUp>['run']
}): React.JSX.Element {
  return (
    <>
      <Group>
        <Anchor
          className="!text-foreground underline"
          href={item.task.url}
          target="_blank"
          rel="noreferrer"
        >
          Open task in ClickUp
        </Anchor>
        <Button
          className={secondaryClass}
          disabled={busy}
          onClick={() => void run({ action: 'refresh', workItemId: item.id })}
        >
          Refresh task
        </Button>
      </Group>
      <Text size="sm">
        Assigned: {item.task.assignees.map(({ name }) => name).join(', ') || 'Nobody'} · Priority:{' '}
        {item.task.priority ?? 'None'} · Due:{' '}
        {item.task.dueDate && Number.isFinite(Number(item.task.dueDate))
          ? new Date(Number(item.task.dueDate)).toLocaleDateString()
          : 'None'}
      </Text>
    </>
  )
}

export function ClickUpWorkItem({ workItemId }: { workItemId: string }): React.JSX.Element | null {
  const { snapshot, busy, error, run } = useClickUp()
  const item = snapshot?.items.find(({ id }) => id === workItemId)
  if (!snapshot || !item) return null
  return (
    <Stack component="section" aria-label="Linked ClickUp task" gap="sm">
      <TaskDetails {...{ item, busy, run }} />
      <Text size="xs">
        Last refreshed: {new Date(item.task.syncedAt).toLocaleString()}. Native PR association is
        managed by ClickUp; it is not verified here.
      </Text>
      <ClickUpTaskNotice {...{ item, snapshot, run, busy }} />
      <SharedContentEditor key={item.id} {...{ item, run, busy }} />
      <ExternalStatus {...{ item, snapshot, run, busy }} />
      {error && <Text role="alert">{error}</Text>}
    </Stack>
  )
}
