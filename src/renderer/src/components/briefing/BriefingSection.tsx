import { Group, Stack, Text, Title } from '@mantine/core'
import { useId } from 'react'
import { noonOf } from '../../../../shared/localDay'
import type { TabLink } from '../inbox/inboxEntry'
import { BriefingRow } from './BriefingRow'
import type { BriefingGroup } from './briefingItem'

interface BriefingSectionProps {
  title: string
  day: string
  groups: BriefingGroup[]
  /** What the section says when nothing is in it. */
  empty: string
  /** Sources that could not be read, so that the section may miss something. */
  unread: string[]
  showTimes?: boolean
  onOpen: (link: TabLink) => void
}

function ProjectItems({
  group,
  showTimes,
  onOpen
}: {
  group: BriefingGroup
  showTimes: boolean
  onOpen: BriefingSectionProps['onOpen']
}): React.JSX.Element {
  const headingId = useId()
  return (
    <Stack gap={4}>
      <Title className="break-words" id={headingId} order={3} size="h6">
        {group.name}
      </Title>
      <ul aria-labelledby={headingId} className="-mx-2 my-0 list-none p-0">
        {group.items.map((item) => (
          <li key={item.id}>
            <BriefingRow item={item} onOpen={onOpen} showTime={showTimes} />
          </li>
        ))}
      </ul>
    </Stack>
  )
}

/** One day of the briefing, grouped by Project. */
export function BriefingSection({
  title,
  day,
  groups,
  empty,
  unread,
  showTimes = false,
  onOpen
}: BriefingSectionProps): React.JSX.Element {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId}>
      <Stack gap="md">
        <Group align="baseline" gap="sm">
          <Title id={headingId} order={2}>
            {title}
          </Title>
          <Text className="text-foreground-secondary" size="sm">
            {noonOf(day).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}
          </Text>
        </Group>
        {unread.length > 0 && (
          <Text role="status" size="sm">
            Could not read {unread.join(', ')}. Something may be missing here.
          </Text>
        )}
        {groups.map((group) => (
          <ProjectItems
            group={group}
            key={group.projectId ?? 'none'}
            onOpen={onOpen}
            showTimes={showTimes}
          />
        ))}
        {!groups.length && !unread.length && (
          <Text className="text-foreground-secondary" size="sm">
            {empty}
          </Text>
        )}
      </Stack>
    </section>
  )
}
