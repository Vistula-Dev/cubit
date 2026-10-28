import { Stack, Text, Title } from '@mantine/core'
import type { WorkItem } from '../models/WorkItem'

export default function WorkItemSource({
  workItem
}: {
  workItem: WorkItem
}): React.JSX.Element | null {
  const input = workItem.executionInput
  if (!input) return null
  return (
    <details className="rounded-md border border-foreground-secondary/20 bg-background-secondary p-4">
      <summary className="cursor-pointer font-semibold">Accepted execution scope</summary>
      <Stack component="section" aria-label="Accepted execution scope" gap="sm" mt="sm">
        <Text size="xs" className="!text-foreground-secondary">
          Input {input.id} &middot; specification {input.specificationRevisionId}
        </Text>
        <Stack gap={2}>
          <Title order={4} size="sm">
            Objective
          </Title>
          <Text className="whitespace-pre-wrap">{input.ticket.objective}</Text>
        </Stack>
        <Stack gap={2}>
          <Title order={4} size="sm">
            Exclusions
          </Title>
          <Text className="whitespace-pre-wrap">{input.ticket.exclusions || 'None'}</Text>
        </Stack>
        <Stack gap={2}>
          <Title order={4} size="sm">
            Acceptance criteria
          </Title>
          {input.ticket.acceptanceCriteria.map((criterion, index) => (
            <Text key={index}>&bull; {criterion}</Text>
          ))}
        </Stack>
        {input.requirements.length > 0 && (
          <Stack gap={2}>
            <Title order={4} size="sm">
              Requirements
            </Title>
            {input.requirements.map((requirement) => (
              <Text key={requirement.id}>{requirement.text}</Text>
            ))}
          </Stack>
        )}
        {input.decisions.length > 0 && (
          <Stack gap={2}>
            <Title order={4} size="sm">
              Decisions
            </Title>
            {input.decisions.map((decision) => (
              <Text key={decision.id}>{decision.text}</Text>
            ))}
          </Stack>
        )}
        <Stack gap={2}>
          <Title order={4} size="sm">
            Code prerequisites
          </Title>
          <Text>
            {input.blockerWorkItemIds.length ? input.blockerWorkItemIds.join(', ') : 'None'}
          </Text>
        </Stack>
      </Stack>
    </details>
  )
}
