import { ActionIcon, Menu, Tooltip } from '@mantine/core'
import {
  CheckIcon,
  CircleIcon,
  FunnelIcon,
  ShieldWarningIcon,
  WarningCircleIcon,
  XIcon
} from '@phosphor-icons/react'
import type { ReactNode } from 'react'
import {
  conversationFilterOrder,
  conversationStateLabels,
  type ConversationFilter
} from './sidebarState'

export interface ConversationFilterOption<T extends string = ConversationFilter> {
  value: T
  label: string
  icon: ReactNode
}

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
  return (
    <CircleIcon
      aria-hidden
      className="text-foreground"
      size={Math.max(8, size - 4)}
      weight="fill"
    />
  )
}

const defaultConversationFilterOptions: readonly ConversationFilterOption[] =
  conversationFilterOrder.map((value) => ({
    value,
    label: conversationStateLabels[value],
    icon: <ConversationStateIcon kind={value} size={14} />
  }))

export interface SidebarConversationFilterProps<T extends string = ConversationFilter> {
  filter: T | null
  onChange: (filter: T | null) => void
  options?: readonly ConversationFilterOption<T>[]
}

function FilterMenuItems<T extends string>({
  active,
  filter,
  items,
  onChange
}: {
  active: boolean
  filter: T | null
  items: readonly ConversationFilterOption<T>[]
  onChange: (filter: T | null) => void
}): React.JSX.Element {
  return (
    <>
      {items.map((option) => (
        <Menu.Item
          key={option.value}
          className="sidebar-button"
          leftSection={option.icon}
          rightSection={filter === option.value ? <CheckIcon aria-hidden size={14} /> : undefined}
          onClick={() => onChange(filter === option.value ? null : option.value)}
        >
          {option.label}
        </Menu.Item>
      ))}
      {active && (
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

/** Filter menu for the Conversations heading; accepts custom options so Archived can be added. */
export function SidebarConversationFilter<T extends string = ConversationFilter>({
  filter,
  onChange,
  options
}: SidebarConversationFilterProps<T>): React.JSX.Element {
  const items = (options ??
    defaultConversationFilterOptions) as readonly ConversationFilterOption<T>[]
  const active = items.find((option) => option.value === filter)
  const label = active ? `Filter conversations: ${active.label}` : 'Filter conversations'
  return (
    <Menu position="bottom-end" withinPortal>
      <Tooltip label={label} multiline maw={320} events={{ hover: true, focus: true, touch: true }}>
        <Menu.Target>
          <ActionIcon
            aria-label={label}
            aria-pressed={Boolean(active)}
            className="sidebar-button relative"
            size="sm"
            variant="subtle"
          >
            <FunnelIcon aria-hidden size={15} weight={active ? 'fill' : 'regular'} />
            {active && (
              <span
                aria-hidden
                className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-foreground"
              />
            )}
          </ActionIcon>
        </Menu.Target>
      </Tooltip>
      <Menu.Dropdown className="!border-foreground-secondary/20 !bg-background-secondary !text-foreground">
        <FilterMenuItems
          active={Boolean(active)}
          filter={filter}
          items={items}
          onChange={onChange}
        />
      </Menu.Dropdown>
    </Menu>
  )
}
