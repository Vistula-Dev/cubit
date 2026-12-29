import { ActionIcon, Button, Group, Menu, Modal, Stack, Text, UnstyledButton } from '@mantine/core'
import { ArchiveIcon, DotsThreeIcon } from '@phosphor-icons/react'
import { useContext, useState } from 'react'
import { replyError } from '../../../../shared/actionReply'
import { getKanbanColumn } from '../../models/kanban'
import type { WorkItem } from '../../models/WorkItem'
import { useUndo } from '../undo/useUndo'
import { conversationStore } from '../workbench/entityStores'
import { unavailableMessage } from '../../utils/useTrackedRequest'

import { ArchiveConversationContext } from './archiveConversationContext'

const button = '!bg-background-secondary !text-foreground'
function restore(workItemId: string, undo = false): Promise<string | null> {
  return window.api.projects
    .request({ action: 'restoreWorkItem', workItemId, undo })
    .then(replyError)
    .catch(() => unavailableMessage)
}

export function RestoreButton({ item }: { item: WorkItem }): React.JSX.Element {
  const [error, setError] = useState<string | null>(null)
  return (
    <>
      <Button className={button} onClick={() => void restore(item.id).then(setError)}>
        Restore
      </Button>
      {error && <Text role="alert">{error}</Text>}
    </>
  )
}

interface ArchiveMenuState {
  opened: boolean
  onChange: (opened: boolean) => void
}

function ArchiveMenu({
  archive,
  opened,
  onChange
}: ArchiveMenuState & { archive: () => void }): React.JSX.Element {
  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <Menu
        opened={opened}
        onChange={onChange}
        position="bottom-end"
        classNames={{
          dropdown: '!bg-background !border-foreground-secondary',
          item: '!text-foreground hover:!bg-background-secondary'
        }}
      >
        <Menu.Target>
          <ActionIcon aria-label="Work Item actions" className="!bg-background !text-foreground">
            <DotsThreeIcon weight="bold" />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item leftSection={<ArchiveIcon />} onClick={archive}>
            Archive
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </div>
  )
}

function ArchiveFailure({
  item,
  error,
  close
}: {
  item: WorkItem
  error: string
  close: () => void
}): React.JSX.Element {
  const open = useContext(ArchiveConversationContext)
  const linked = conversationStore
    .getSnapshot()
    .filter((conversation) => conversation.workItemId === item.id)
  const conversation =
    linked.find((c) => c.status === 'active' || c.status === 'starting') ??
    linked.find((c) => c.purpose === 'review') ??
    linked.at(-1)
  return (
    <Modal
      opened
      onClose={close}
      title={error}
      classNames={{
        content: '!bg-background !text-foreground',
        header: '!bg-background !text-foreground'
      }}
    >
      {conversation && open && (
        <Button
          className={button}
          onClick={() => {
            close()
            open(conversation.id)
          }}
        >
          Open conversation
        </Button>
      )}
    </Modal>
  )
}

export function ArchiveControl({
  item,
  menu,
  save
}: {
  item: WorkItem
  menu?: ArchiveMenuState
  save?: () => Promise<string | null>
}): React.JSX.Element {
  const perform = useUndo()
  const [error, setError] = useState<string | null>(null)
  const archive = async (): Promise<void> => {
    if (await save?.()) return
    setError(
      await perform({
        message: 'Work Item archived',
        run: () =>
          window.api.projects
            .request({ action: 'archiveWorkItem', workItemId: item.id })
            .then(replyError)
            .catch(() => unavailableMessage),
        undo: () => restore(item.id, true)
      })
    )
  }
  return (
    <>
      {menu ? (
        <ArchiveMenu {...menu} archive={() => void archive()} />
      ) : (
        <Button className={button} leftSection={<ArchiveIcon />} onClick={() => void archive()}>
          Archive
        </Button>
      )}
      {error && <ArchiveFailure item={item} error={error} close={() => setError(null)} />}
    </>
  )
}

export function ArchivedWorkItems({
  items,
  onOpen
}: {
  items: WorkItem[]
  onOpen: (item: WorkItem) => void
}): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  if (opened && !items.length) setOpened(false)
  return (
    <>
      <Button className={button} disabled={!items.length} onClick={() => setOpened(true)}>
        Archived ({items.length})
      </Button>
      <Modal
        opened={opened}
        onClose={() => setOpened(false)}
        title="Archived Work Items"
        classNames={{
          content: '!bg-background !text-foreground',
          header: '!bg-background !text-foreground'
        }}
      >
        <Stack>
          {items.map((item) => (
            <Group key={item.id} wrap="nowrap">
              <UnstyledButton
                className="min-w-0 flex-1 !text-foreground hover:underline"
                onClick={() => {
                  setOpened(false)
                  onOpen(item)
                }}
              >
                <Text className="break-words">{item.name}</Text>
                <Text size="sm" className="!text-foreground-secondary">
                  {getKanbanColumn(item.lifecycleState).name} &middot;{' '}
                  {item.archivedAt && new Date(item.archivedAt).toLocaleDateString()}
                </Text>
              </UnstyledButton>
              <RestoreButton item={item} />
            </Group>
          ))}
        </Stack>
      </Modal>
    </>
  )
}
