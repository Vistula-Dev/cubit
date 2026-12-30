import { ActionIcon, Menu, Tooltip } from '@mantine/core'
import {
  ArchiveIcon,
  CheckIcon,
  CircleIcon,
  FunnelIcon,
  ShieldWarningIcon,
  WarningCircleIcon,
  XIcon
} from '@phosphor-icons/react'
import {
  conversationFilterOrder,
  conversationStateLabels,
  type ConversationFilter
} from './sidebarState'

export function ConversationStateIcon({
  kind,
  size = 14
}: {
  kind: ConversationFilter
  size?: number
}): React.JSX.Element {
  if (kind === 'waitingForPermission') {
    return <ShieldWarningIcon aria-hidden className="text-proposal-4" size={size} />
  }
  if (kind === 'failed') {
    return <WarningCircleIcon aria-hidden className="text-danger" size={size} />
  }
  if (kind === 'archived') {
    return <ArchiveIcon aria-hidden className="text-foreground" size={size} />
  }
  return (
    <CircleIcon
      aria-hidden
      className="text-foreground"
      size={Math.max(8, size - 4)}
      weight="fill"
    />
  )
}

export interface SidebarConversationFilterProps {
  filter: ConversationFilter | null
  onChange: (filter: ConversationFilter | null) => void
}

function FilterMenuItems({ filter, onChange }: SidebarConversationFilterProps): React.JSX.Element {
  return (
    <>
      {conversationFilterOrder.map((value) => (
        <Menu.Item
          key={value}
          className="sidebar-button"
          leftSection={<ConversationStateIcon kind={value} size={14} />}
          rightSection={filter === value ? <CheckIcon aria-hidden size={14} /> : undefined}
          onClick={() => onChange(filter === value ? null : value)}
        >
          {conversationStateLabels[value]}
        </Menu.Item>
      ))}
      {filter && (
        <>
          <Menu.Divider className="!border-foreground-secondary/20" />
          <Menu.Item
            className="sidebar-button"
            leftSection={<XIcon aria-hidden size={14} />}
            onClick={() => onChange(null)}
          >
            Clear filter
          </Menu.Item>
        </>
      )}
    </>
  )
}

/** Filter menu for the Conversations heading. */
export function SidebarConversationFilter({
  filter,
  onChange
}: SidebarConversationFilterProps): React.JSX.Element {
  const label = filter
    ? `Filter conversations: ${conversationStateLabels[filter]}`
    : 'Filter conversations'
  return (
    <Menu position="bottom-end" withinPortal>
      <Tooltip label={label} multiline maw={320} events={{ hover: true, focus: true, touch: true }}>
        <Menu.Target>
          <ActionIcon
            aria-label={label}
            aria-pressed={Boolean(filter)}
            className="sidebar-button relative"
            size="sm"
            variant="subtle"
          >
            <FunnelIcon aria-hidden size={15} weight={filter ? 'fill' : 'regular'} />
            {filter && (
              <span
                aria-hidden
                className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-foreground"
              />
            )}
          </ActionIcon>
        </Menu.Target>
      </Tooltip>
      <Menu.Dropdown className="!border-foreground-secondary/20 !bg-background-secondary !text-foreground">
        <FilterMenuItems filter={filter} onChange={onChange} />
      </Menu.Dropdown>
    </Menu>
  )
}
