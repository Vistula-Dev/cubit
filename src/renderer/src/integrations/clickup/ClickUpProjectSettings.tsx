import { Anchor, Button, Checkbox, Group, Select, Stack, Text, TextInput } from '@mantine/core'
import { useState } from 'react'
import { taskSyncEvents, type TaskSourceBinding } from '../../../../shared/taskSources'
import {
  buttonClass,
  secondaryClass,
  inputClasses,
  useClickUp,
  type ClickUpSnapshot
} from './useClickUp'

type ListBinding = TaskSourceBinding['lists'][number]
function ListPicker({
  busy,
  onLoad
}: {
  busy: boolean
  onLoad: (ids: string[]) => void
}): React.JSX.Element {
  const [value, setValue] = useState('')
  const ids = value.split(/[\s,]+/).filter(Boolean)
  return (
    <Stack gap="xs">
      <TextInput
        label="ClickUp List IDs"
        description="Enter numeric List IDs separated by commas. Open a List in ClickUp and copy its ID from its URL."
        classNames={inputClasses}
        value={value}
        onChange={(event) => setValue(event.currentTarget.value)}
      />
      <Button
        className={secondaryClass}
        disabled={busy || !ids.length || ids.some((id) => !/^\d+$/.test(id))}
        onClick={() => onLoad(ids)}
      >
        Load Lists and statuses
      </Button>
    </Stack>
  )
}

function ListMapping({
  list,
  onChange
}: {
  list: ListBinding
  onChange: (list: ListBinding) => void
}): React.JSX.Element {
  return (
    <Stack gap="xs" className="border-t border-foreground-secondary/20 pt-3">
      <Text fw={600}>{list.name}</Text>
      {taskSyncEvents.map((event) => (
        <Select
          key={event}
          label={`${event.replaceAll('_', ' ')} → ClickUp status`}
          description="Selecting a status authorizes automatic updates for this event."
          classNames={inputClasses}
          clearable
          data={list.statuses}
          value={list.mappings[event] ?? null}
          onChange={(status) => {
            const mappings = { ...list.mappings }
            if (status) mappings[event] = status
            else delete mappings[event]
            onChange({ ...list, mappings })
          }}
        />
      ))}
    </Stack>
  )
}

interface BindingProps {
  projectId: string
  snapshot: ClickUpSnapshot
  run: ReturnType<typeof useClickUp>['run']
  busy: boolean
}

function CommentPermission({
  checked,
  onChange
}: {
  checked: boolean
  onChange: (checked: boolean) => void
}): React.JSX.Element {
  return (
    <Checkbox
      classNames={{
        input: '!bg-background !border-foreground-secondary',
        label: '!text-foreground',
        icon: '!text-foreground'
      }}
      label="Post PR links as ClickUp comments (fallback)"
      description="Authorizes automatic comments; task assignees and watchers may be notified. Leave off for native linking."
      checked={checked}
      onChange={(event) => onChange(event.currentTarget.checked)}
    />
  )
}

function BindingActions({
  projectId,
  snapshot,
  run,
  busy,
  lists,
  fallback
}: BindingProps & { lists: ListBinding[]; fallback: boolean }): React.JSX.Element {
  const saved = snapshot.projects.find(({ id }) => id === projectId)?.binding
  return (
    <Group>
      <Button
        className={buttonClass}
        disabled={busy || !lists.length || !snapshot.account}
        onClick={() =>
          void run({
            action: 'bind',
            projectId,
            binding: {
              vendor: 'clickup',
              accountId: snapshot.account!.id,
              lists,
              commentFallback: fallback
            }
          })
        }
      >
        Save task source and sync permissions
      </Button>
      <Button
        className={secondaryClass}
        disabled={busy || !saved}
        onClick={() => void run({ action: 'bind', projectId, binding: null })}
      >
        Disconnect task source
      </Button>
    </Group>
  )
}

function BindingForm({ projectId, snapshot, run, busy }: BindingProps): React.JSX.Element {
  const saved = snapshot.projects.find(({ id }) => id === projectId)?.binding
  const [lists, setLists] = useState(saved?.lists ?? [])
  const [fallback, setFallback] = useState(saved?.commentFallback ?? false)
  return (
    <Stack gap="sm">
      <Text size="sm">
        Task source: ClickUp. Lists import tasks assigned to {snapshot.account?.name}. Local tasks
        and GitHub remain available.
      </Text>
      <ListPicker
        busy={busy}
        onLoad={(ids) =>
          void run({ action: 'lists', ids }).then((reply) => {
            if (reply.ok && reply.lists)
              setLists(
                reply.lists.map((list) => ({
                  ...list,
                  mappings: lists.find(({ id }) => id === list.id)?.mappings ?? {}
                }))
              )
          })
        }
      />
      {lists.map((list) => (
        <ListMapping
          key={list.id}
          list={list}
          onChange={(next) =>
            setLists((current) => current.map((item) => (item.id === next.id ? next : item)))
          }
        />
      ))}
      <CommentPermission checked={fallback} onChange={setFallback} />
      <BindingActions {...{ projectId, snapshot, run, busy, lists, fallback }} />
      <Text size="xs">
        Existing task links and development history are preserved when disconnecting.
      </Text>
    </Stack>
  )
}

export function ClickUpProjectSettings({ projectId }: { projectId: string }): React.JSX.Element {
  const { snapshot, busy, error, run } = useClickUp()
  return (
    <Stack component="section" aria-label="Project task source" gap="sm">
      <Text fw={600}>Task source</Text>
      {snapshot?.account ? (
        <BindingForm
          key={`${projectId}:${snapshot.account.id}:${JSON.stringify(snapshot.projects.find(({ id }) => id === projectId)?.binding)}`}
          {...{ projectId, snapshot, run, busy }}
        />
      ) : (
        <Text size="sm">No active task source. Connect ClickUp under Settings → Integrations.</Text>
      )}
      <Anchor
        className="!text-foreground underline"
        href="https://help.clickup.com/hc/en-us/articles/6305771568791-GitHub-integration"
        target="_blank"
        rel="noreferrer"
      >
        Native PR linking: connect GitHub to ClickUp and map this repository to the task’s Space
      </Anchor>
      <Text size="xs">
        Cubit adds the task reference to new PR previews. For an existing PR, use Add GitHub link in
        the ClickUp task’s GitHub panel. Native association cannot be verified through this API.
      </Text>
      {error && <Text role="alert">{error}</Text>}
    </Stack>
  )
}
