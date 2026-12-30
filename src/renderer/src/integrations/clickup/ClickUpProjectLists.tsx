import { Button, Group, Modal, Stack, Table, Text } from '@mantine/core'
import { PlusIcon, TrashIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type {
  TaskSourceBinding,
  TaskSourceList
} from '../../../../shared/integrations/taskSources/externalTask'
import { ClickUpListConnect } from './ClickUpListConnect'
import { buttonClass, secondaryClass } from '../../components/controlClasses'
import type { ProjectBindingProps } from '../taskSources/ListSyncFields'
import { IconButton } from '../../components/IconButton'

async function addLists(
  ids: string[],
  { projectId, snapshot, run }: ProjectBindingProps
): Promise<string | null> {
  if (!snapshot.account) return 'Connect your ClickUp account before adding a List.'
  const saved = snapshot.projects.find(({ id }) => id === projectId)?.binding
  if (new Set([...(saved?.lists.map(({ id }) => id) ?? []), ...ids]).size > 50)
    return 'Connect up to 50 Lists per Project.'
  const loaded = await run({ action: 'lists', ids })
  if (!loaded.ok) return loaded.error
  const lists = new Map(saved?.lists.map((list) => [list.id, list]))
  for (const list of loaded.lists) if (!lists.has(list.id)) lists.set(list.id, list)
  const binding: TaskSourceBinding = {
    vendor: 'clickup',
    accountId: snapshot.account.id,
    lists: [...lists.values()],
    commentFallback: saved?.commentFallback ?? false,
    stageUpdates: saved?.stageUpdates
  }
  const result = await run({ action: 'bind', projectId, binding })
  if (!result.ok) return result.error
  const refreshed = await run({ action: 'refresh', projectId })
  return refreshed.ok ? null : refreshed.error
}

function AddList(props: ProjectBindingProps): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  return (
    <>
      <Button
        className={`${buttonClass} self-start`}
        leftSection={<PlusIcon size={16} />}
        disabled={props.busy}
        onClick={() => setOpened(true)}
      >
        Add list
      </Button>
      <Modal
        centered
        opened={opened}
        title="Add ClickUp list"
        onClose={() => {
          if (!props.busy) setOpened(false)
        }}
        closeOnEscape={!props.busy}
        closeOnClickOutside={!props.busy}
        withCloseButton={!props.busy}
      >
        <ClickUpListConnect
          key={String(opened)}
          busy={props.busy}
          onConnect={async (ids) => {
            const error = await addLists(ids, props)
            if (!error) setOpened(false)
            return error
          }}
        />
      </Modal>
    </>
  )
}

interface RemoveListModalProps {
  name: string
  opened: boolean
  busy: boolean
  error: string | null
  onClose: () => void
  onRemove: () => void
}

function RemoveListModal({
  name,
  opened,
  busy,
  error,
  onClose,
  onRemove
}: RemoveListModalProps): React.JSX.Element {
  return (
    <Modal
      centered
      opened={opened}
      title={`Remove ${name}?`}
      onClose={() => {
        if (!busy) onClose()
      }}
      closeOnEscape={!busy}
      closeOnClickOutside={!busy}
      withCloseButton={!busy}
    >
      <Stack gap="sm">
        <Text>
          Disconnect this List from the Project? Imported Work Items and their development history
          will be kept.
        </Text>
        {error && <Text role="alert">{error}</Text>}
        <Group justify="flex-end">
          <Button className={secondaryClass} disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button
            className="!bg-danger !text-foreground"
            loading={busy}
            disabled={busy}
            onClick={onRemove}
          >
            Remove list
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}

function RemoveList({
  list,
  ...props
}: ProjectBindingProps & { list: TaskSourceList }): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const remove = async (): Promise<void> => {
    const saved = props.snapshot.projects.find(({ id }) => id === props.projectId)?.binding
    if (!saved) return
    const lists = saved.lists.filter(({ id }) => id !== list.id)
    const result = await props.run({
      action: 'bind',
      projectId: props.projectId,
      reviewedLinkedChanges: true,
      binding: lists.length ? { ...saved, lists } : null
    })
    if (result.ok) setOpened(false)
    else setError(result.error)
  }
  return (
    <>
      <IconButton
        label={`Remove ${list.name}`}
        icon={<TrashIcon size={18} />}
        className={secondaryClass}
        disabled={props.busy}
        onClick={() => {
          setError(null)
          setOpened(true)
        }}
      />
      <RemoveListModal
        name={list.name}
        opened={opened}
        busy={props.busy}
        error={error}
        onClose={() => setOpened(false)}
        onRemove={() => void remove()}
      />
    </>
  )
}

function ListRow({
  list,
  ...props
}: ProjectBindingProps & { list: TaskSourceList }): React.JSX.Element {
  const count = props.snapshot.items.filter(
    (item) => item.projectId === props.projectId && item.task.listId === list.id && !item.archivedAt
  ).length
  return (
    <Table.Tr>
      <Table.Td>{list.name}</Table.Td>
      <Table.Td>{list.id}</Table.Td>
      <Table.Td>{count}</Table.Td>
      <Table.Td className="text-right">
        <RemoveList {...props} list={list} />
      </Table.Td>
    </Table.Tr>
  )
}

export function ClickUpProjectLists(props: ProjectBindingProps): React.JSX.Element {
  const lists =
    props.snapshot.projects.find(({ id }) => id === props.projectId)?.binding?.lists ?? []
  return (
    <Stack gap="sm">
      <Table.ScrollContainer minWidth={480}>
        <Table
          aria-label="Connected ClickUp lists"
          className="!text-foreground"
          classNames={{
            table: '!border-foreground-secondary/20',
            tr: '!border-foreground-secondary/20'
          }}
        >
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Name</Table.Th>
              <Table.Th>ClickUp ID</Table.Th>
              <Table.Th>Imported tasks</Table.Th>
              <Table.Th>
                <span className="sr-only">Actions</span>
              </Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {lists.map((list) => (
              <ListRow key={list.id} {...props} list={list} />
            ))}
            {!lists.length && (
              <Table.Tr>
                <Table.Td colSpan={4}>
                  <Text size="sm" className="!text-foreground-secondary">
                    No Lists connected.
                  </Text>
                </Table.Td>
              </Table.Tr>
            )}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      <AddList {...props} />
    </Stack>
  )
}
