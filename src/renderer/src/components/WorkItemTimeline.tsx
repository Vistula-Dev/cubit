import { Paper, Stack, Text, Title } from '@mantine/core'
import {
  workItemTimelineEntryCatalog,
  type WorkItemTimelineEntry
} from '../../../shared/workItemTimeline.ts'

interface TimelineEntryProps {
  entry: WorkItemTimelineEntry
}

function TimelineEntry({ entry }: TimelineEntryProps): React.JSX.Element {
  const type = workItemTimelineEntryCatalog[entry.type]

  return (
    <Paper className="bg-background-secondary" component="li" p="sm" withBorder>
      <Text fw={700}>{type.label}</Text>
      <Text c="dimmed" size="xs">
        {type.level} ·{' '}
        <time dateTime={entry.timestamp}>{new Date(entry.timestamp).toLocaleString()}</time>
      </Text>
      <Text size="sm">{entry.description}</Text>
      {'payload' in entry && (
        <Text
          className="overflow-x-auto whitespace-pre-wrap rounded-md bg-background p-2"
          component="pre"
          mt="xs"
          size="xs"
        >
          {JSON.stringify(entry.payload, null, 2)}
        </Text>
      )}
    </Paper>
  )
}

interface WorkItemTimelineProps {
  entries: readonly WorkItemTimelineEntry[]
}

export function WorkItemTimeline({ entries }: WorkItemTimelineProps): React.JSX.Element {
  return (
    <Stack className="border-t border-foreground-secondary pt-4" gap="xs">
      <Title order={3}>Timeline</Title>
      <Stack component="ol" gap="xs">
        {entries.map((entry) => (
          <TimelineEntry entry={entry} key={entry.id} />
        ))}
      </Stack>
    </Stack>
  )
}
