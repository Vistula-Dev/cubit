import { Select, Stack, Text, Title } from '@mantine/core'
import { CaretRightIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import {
  timelineEntryLevels,
  workItemTimelineEntryCatalog,
  type TimelineEntryLevel,
  type WorkItemTimelineEntry
} from '../../../../shared/workItems/workItemTimeline.ts'

const stationColors: Record<TimelineEntryLevel, string> = {
  debug: 'color-mix(in srgb, var(--color-foreground-secondary) 55%, var(--color-background))',
  info: 'var(--color-foreground)',
  warning: 'var(--color-proposal-3)',
  error: 'var(--color-danger)',
  decision: 'var(--color-proposal-1)',
  fate: 'var(--color-proposal-2)'
}

function TimelineEntry({ entry }: { entry: WorkItemTimelineEntry }): React.JSX.Element {
  const type = workItemTimelineEntryCatalog[entry.type]
  const [mounted, setMounted] = useState(false)
  return (
    <li className="relative min-w-0 pb-6 pl-7 last:pb-0 before:absolute before:-bottom-2 before:left-[4.5px] before:top-2 before:w-px before:bg-foreground-secondary/40 last:before:hidden">
      <span
        aria-hidden
        className="absolute left-0 top-[7px] size-2.5 rounded-full"
        style={{ backgroundColor: stationColors[type.level] }}
      />
      <details
        className="group text-sm text-foreground-secondary"
        onToggle={(event) => {
          if (event.currentTarget.open) setMounted(true)
        }}
      >
        <summary
          className="cursor-pointer list-none [&::-webkit-details-marker]:hidden"
          aria-label={`Event details for ${type.label}`}
        >
          <div className="flex items-center gap-2">
            <Text component="span" fw={600} className="!text-foreground">
              {type.label}
            </Text>
            <CaretRightIcon
              aria-hidden
              size={14}
              className="shrink-0 transition-transform group-open:rotate-90"
            />
          </div>
          <Text c="dimmed" size="xs">
            <time dateTime={entry.timestamp}>{new Date(entry.timestamp).toLocaleString()}</time>
          </Text>
        </summary>
        {mounted && (
          <>
            <Text size="sm" className="!text-foreground" mt="xs">
              {entry.description}
            </Text>
            {'payload' in entry && (
              <Text
                className="overflow-x-auto whitespace-pre-wrap break-words !text-foreground"
                component="pre"
                mt="xs"
                size="xs"
              >
                {JSON.stringify(entry.payload, null, 2)}
              </Text>
            )}
          </>
        )}
      </details>
    </li>
  )
}

function TimelineLevelSelect({
  minimumLevel,
  onChange
}: {
  minimumLevel: TimelineEntryLevel
  onChange: (level: TimelineEntryLevel) => void
}): React.JSX.Element {
  return (
    <Select
      label="Minimum event level"
      allowDeselect={false}
      data={timelineEntryLevels.map((value) => ({
        value,
        label: value[0].toUpperCase() + value.slice(1)
      }))}
      value={minimumLevel}
      onChange={(value) => {
        if (value) onChange(value as TimelineEntryLevel)
      }}
    />
  )
}

export function WorkItemTimeline({
  entries
}: {
  entries: readonly WorkItemTimelineEntry[]
}): React.JSX.Element {
  const [minimumLevel, setMinimumLevel] = useState<TimelineEntryLevel>('info')
  const visible = entries
    .filter(
      (entry) =>
        timelineEntryLevels.indexOf(workItemTimelineEntryCatalog[entry.type].level) <=
        timelineEntryLevels.indexOf(minimumLevel)
    )
    .toSorted((a, b) => a.timestamp.localeCompare(b.timestamp))
  return (
    <Stack component="section" aria-label="Work item timeline" gap="md" className="min-w-0">
      <Title order={2}>Timeline</Title>
      <TimelineLevelSelect minimumLevel={minimumLevel} onChange={setMinimumLevel} />
      <ol className="m-0 list-none p-0">
        {visible.map((entry) => (
          <TimelineEntry entry={entry} key={entry.id} />
        ))}
      </ol>
      {!visible.length && (
        <Text c="dimmed" size="sm">
          No events at this level.
        </Text>
      )}
    </Stack>
  )
}
