import { Group, Stack, Text, Tooltip, UnstyledButton } from '@mantine/core'
import {
  CalendarBlankIcon,
  CheckCircleIcon,
  CircleDashedIcon,
  ClockIcon,
  GitMergeIcon,
  RobotIcon,
  ShieldWarningIcon,
  WarningCircleIcon,
  type Icon
} from '@phosphor-icons/react'
import type { TabLink } from '../inbox/inboxEntry'
import type { BriefingItem, BriefingItemKind } from './briefingItem'

const kindIcons: Record<BriefingItemKind, { icon: Icon; label: string; className: string }> = {
  permission: {
    icon: ShieldWarningIcon,
    label: 'Permission request',
    className: 'text-proposal-4'
  },
  waiting: { icon: ClockIcon, label: 'Waits for you', className: 'text-foreground-secondary' },
  failed: { icon: WarningCircleIcon, label: 'Failed or interrupted', className: 'text-danger' },
  due: { icon: CalendarBlankIcon, label: 'Due task', className: 'text-foreground-secondary' },
  current: {
    icon: CircleDashedIcon,
    label: 'Current work',
    className: 'text-foreground-secondary'
  },
  working: { icon: RobotIcon, label: 'Agent working', className: 'text-foreground-secondary' },
  merged: { icon: GitMergeIcon, label: 'Merged', className: 'text-foreground-secondary' },
  completed: { icon: CheckCircleIcon, label: 'Completed', className: 'text-foreground-secondary' }
}

function RowContent({
  item,
  showTime
}: {
  item: BriefingItem
  showTime: boolean
}): React.JSX.Element {
  const { icon: KindIcon, label, className } = kindIcons[item.kind]
  return (
    <Group align="flex-start" gap="xs" wrap="nowrap">
      <Tooltip label={label}>
        <span className={`mt-0.5 inline-flex shrink-0 ${className}`}>
          <KindIcon aria-hidden size={16} />
        </span>
      </Tooltip>
      <Stack className="min-w-0 flex-1" gap={2}>
        <Text className="break-words text-foreground" component="span" size="sm">
          {item.title}
        </Text>
        <Text
          className="line-clamp-2 break-words text-foreground-secondary"
          component="span"
          size="xs"
        >
          {item.detail}
          {item.stillOpen && ' · Still open under Today'}
        </Text>
      </Stack>
      {showTime && item.since && (
        <time className="shrink-0 text-xs text-foreground-secondary" dateTime={item.since}>
          {new Date(item.since).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </time>
      )}
    </Group>
  )
}

/** One event or task. An event whose action is still open is plain text, as Today links it. */
export function BriefingRow({
  item,
  showTime,
  onOpen
}: {
  item: BriefingItem
  showTime: boolean
  onOpen: (link: TabLink) => void
}): React.JSX.Element {
  const { link } = item
  const content = <RowContent item={item} showTime={showTime} />
  if (!link || item.stillOpen) return <div className="px-2 py-1.5">{content}</div>
  return (
    <UnstyledButton
      className="!block w-full rounded-sm !px-2 !py-1.5 hover:!bg-background-secondary focus-visible:outline-foreground"
      onClick={() => onOpen(link)}
    >
      {content}
    </UnstyledButton>
  )
}
