import { ClickUpListConnect } from './ClickUpListConnect'
import { Accordion, Anchor, Button, Checkbox, Group, Select, Stack, Text } from '@mantine/core'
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
        Save sync options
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

async function connectLists(
  ids: string[],
  { projectId, snapshot, run }: BindingProps
): Promise<void> {
  if (!snapshot.account) return
  const loaded = await run({ action: 'lists', ids })
  if (!loaded.ok || !loaded.lists) return
  const saved = snapshot.projects.find(({ id }) => id === projectId)?.binding
  const binding: TaskSourceBinding = {
    vendor: 'clickup',
    accountId: snapshot.account.id,
    lists: loaded.lists.map((list) => ({
      ...list,
      mappings: saved?.lists.find(({ id }) => id === list.id)?.mappings ?? {}
    })),
    commentFallback: saved?.commentFallback ?? false
  }
  const result = await run({ action: 'bind', projectId, binding })
  if (result.ok) await run({ action: 'refresh', projectId })
}

function SyncOptions({ projectId, snapshot, run, busy }: BindingProps): React.JSX.Element {
  const saved = snapshot.projects.find(({ id }) => id === projectId)!.binding!
  const [lists, setLists] = useState(saved.lists)
  const [fallback, setFallback] = useState(saved.commentFallback)
  return (
    <Stack gap="sm">
      <Text size="sm" className="!text-foreground-secondary">
        Task import works without these options. Choose mappings only if you want Cubit to update
        ClickUp statuses automatically.
      </Text>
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
    </Stack>
  )
}

function NativePRHelp(): React.JSX.Element {
  return (
    <Stack gap="xs">
      <Anchor
        size="sm"
        className="!text-foreground underline"
        href="https://help.clickup.com/hc/en-us/articles/6305771568791-GitHub-integration"
        target="_blank"
        rel="noreferrer"
      >
        Set up ClickUp’s native GitHub integration
      </Anchor>
      <Text size="sm">
        Map this repository to the task’s Space in ClickUp. Cubit adds the task reference to new PR
        previews. For an existing PR, use Add GitHub link in the ClickUp task’s GitHub panel. Cubit
        cannot verify native association.
      </Text>
    </Stack>
  )
}

function ConnectedOptions(props: BindingProps): React.JSX.Element {
  return (
    <Accordion
      classNames={{
        item: '!border-foreground-secondary/20',
        control: '!text-foreground hover:!bg-background-secondary',
        content: '!text-foreground',
        chevron: '!text-foreground-secondary'
      }}
    >
      <Accordion.Item value="sync">
        <Accordion.Control>Optional status updates and PR comments</Accordion.Control>
        <Accordion.Panel>
          <SyncOptions {...props} />
        </Accordion.Panel>
      </Accordion.Item>
      <Accordion.Item value="github">
        <Accordion.Control>Native GitHub PR linking</Accordion.Control>
        <Accordion.Panel>
          <NativePRHelp />
        </Accordion.Panel>
      </Accordion.Item>
    </Accordion>
  )
}

function BindingForm(props: BindingProps): React.JSX.Element {
  const { projectId, snapshot, busy } = props
  const saved = snapshot.projects.find(({ id }) => id === projectId)?.binding
  const count = snapshot.items.filter(
    (item) => item.projectId === projectId && !item.task.archived
  ).length
  return (
    <Stack gap="md">
      <Stack gap={4} className="rounded-md border border-foreground-secondary/20 p-3">
        <Text size="sm" fw={600}>
          {saved
            ? `Connected to ${saved.lists.map(({ name }) => name).join(', ')}`
            : 'ClickUp is not connected to this Project yet'}
        </Text>
        <Text size="sm" className="!text-foreground-secondary">
          {saved
            ? `${count} imported tasks. Syncing tasks assigned to ${snapshot.account?.name}.`
            : `Signed in as ${snapshot.account?.name}. Choose a List below to bring your assigned tasks into this board.`}
        </Text>
      </Stack>
      <ClickUpListConnect
        initialIds={saved?.lists.map(({ id }) => id) ?? []}
        connected={Boolean(saved)}
        busy={busy}
        onConnect={(ids) => connectLists(ids, props)}
      />
      {saved && <ConnectedOptions {...props} />}
    </Stack>
  )
}

export function ClickUpProjectSettings({ projectId }: { projectId: string }): React.JSX.Element {
  const { snapshot, busy, error, run } = useClickUp()
  return (
    <Stack component="section" aria-label="Project task source" gap="sm">
      <Text fw={600}>ClickUp task sync</Text>
      {snapshot?.account ? (
        <BindingForm
          key={`${projectId}:${snapshot.account.id}:${JSON.stringify(snapshot.projects.find(({ id }) => id === projectId)?.binding)}`}
          {...{ projectId, snapshot, run, busy }}
        />
      ) : (
        <Text size="sm">
          Connect your ClickUp account under Settings → Integrations, then return here to choose a
          List for this Project.
        </Text>
      )}
      {error && <Text role="alert">{error}</Text>}
      {snapshot?.error && <Text role="alert">{snapshot.error}</Text>}
    </Stack>
  )
}
