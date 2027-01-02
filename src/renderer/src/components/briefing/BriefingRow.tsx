import { Group, Stack, Text, UnstyledButton } from '@mantine/core'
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
import type { BriefingItem, BriefingItemKind, BriefingLink } from './briefingSummary'

const kindIcons: Record<BriefingItemKind, { icon: Icon; className: string }> = {
  permission: { icon: ShieldWarningIcon, className: 'text-proposal-4' },
  waiting: { icon: ClockIcon, className: 'text-foreground-secondary' },
  failed: { icon: WarningCircleIcon, className: 'text-danger' },
  due: { icon: CalendarBlankIcon, className: 'text-foreground-secondary' },
  current: { icon: CircleDashedIcon, className: 'text-foreground-secondary' },
  working: { icon: RobotIcon, className: 'text-foreground-secondary' },
  merged: { icon: GitMergeIcon, className: 'text-foreground-secondary' },
  completed: { icon: CheckCircleIcon, className: 'text-foreground-secondary' }
}

function RowContent({
  item,
  showTime
}: {
  item: BriefingItem
  showTime: boolean
}): React.JSX.Element {
  const { icon: KindIcon, className } = kindIcons[item.kind]
  return (
    <Group align="flex-start" gap="xs" wrap="nowrap">
      <KindIcon aria-hidden className={`mt-0.5 shrink-0 ${className}`} size={16} />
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
          {!item.link && ' · Still open under Today'}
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

/** One event or task. An event without a link is plain text. */
export function BriefingRow({
  item,
  showTime,
  onOpen
}: {
  item: BriefingItem
  showTime: boolean
  onOpen: (link: BriefingLink) => void
}): React.JSX.Element {
  const { link } = item
  const content = <RowContent item={item} showTime={showTime} />
  if (!link) return <div className="px-2 py-1.5">{content}</div>
  return (
    <UnstyledButton
      className="!block w-full rounded-sm !px-2 !py-1.5 hover:!bg-background-secondary focus-visible:outline-foreground"
      onClick={() => onOpen(link)}
    >
      {content}
    </UnstyledButton>
  )
}
