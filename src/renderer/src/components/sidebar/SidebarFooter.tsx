import { ActionIcon, Group, Popover, Tooltip } from '@mantine/core'
import { BellIcon, CoinsIcon, UserCircleIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import { startWorkspaceDrag } from '../../models/workspaceDrag'
import { AppUpdateButton } from '../settings/AppUpdateButton'
import { ProviderSettings } from '../settings/ProviderSettings'
import { UsagePanel } from '../settings/UsagePanel'

export interface SidebarFooterProps {
  inboxSelected: boolean
  onOpenInbox: (permanent?: boolean) => void
}

function UsageButton(): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  return (
    <Popover onChange={setOpened} opened={opened} position="top-start" shadow="md" withArrow>
      <Tooltip label="Usage">
        <Popover.Target>
          <ActionIcon
            aria-label="Usage"
            aria-pressed={opened}
            className="sidebar-button"
            onClick={() => setOpened((open) => !open)}
            size="lg"
            variant="subtle"
          >
            <CoinsIcon aria-hidden size={20} />
          </ActionIcon>
        </Popover.Target>
      </Tooltip>
      <Popover.Dropdown className="!border-foreground-secondary/20 !bg-background-secondary !text-foreground">
        <UsagePanel opened={opened} />
      </Popover.Dropdown>
    </Popover>
  )
}

function InboxButton({ inboxSelected, onOpenInbox }: SidebarFooterProps): React.JSX.Element {
  return (
    <Tooltip label="Inbox">
      <ActionIcon
        aria-label="Inbox"
        draggable
        onDragStart={(event) =>
          startWorkspaceDrag(event.dataTransfer, { content: { kind: 'inbox' } })
        }
        aria-pressed={inboxSelected}
        className="sidebar-button"
        onClick={() => onOpenInbox(false)}
        onDoubleClick={() => onOpenInbox(true)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          if (!event.repeat) onOpenInbox(event.key === 'Enter')
        }}
        size="lg"
        variant="subtle"
      >
        <BellIcon aria-hidden size={20} />
      </ActionIcon>
    </Tooltip>
  )
}

export function SidebarFooter(props: SidebarFooterProps): React.JSX.Element {
  return (
    <Group
      className="shrink-0 border-t border-foreground-secondary/20 pt-2"
      gap={2}
      justify="space-between"
      wrap="nowrap"
    >
      <Group gap={2} wrap="nowrap">
        <ProviderSettings compact />
        <UsageButton />
        <AppUpdateButton />
      </Group>
      <Group gap={2} wrap="nowrap">
        <InboxButton {...props} />
        <ActionIcon
          aria-label="Account (coming soon)"
          className="sidebar-button"
          disabled
          size="lg"
          variant="subtle"
        >
          <UserCircleIcon aria-hidden size={20} />
        </ActionIcon>
      </Group>
    </Group>
  )
}
