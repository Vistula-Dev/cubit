import { Button, Stack, Text } from '@mantine/core'
import type { WorkItem } from '../models/WorkItem'
import { ideaButtonClass } from '../utils/ideaForms'

export default function WorkItemSource({
  workItem,
  onOpenIdea
}: {
  workItem: WorkItem
  onOpenIdea: (id: string) => void
}): React.JSX.Element | null {
  const source = workItem.sourceSpecification
  const input = workItem.executionInput
  if (!source) return null
  return (
    <Stack gap="xs">
      <Button className={`${ideaButtonClass} self-start`} onClick={() => onOpenIdea(source.ideaId)}>
        Open source Idea and specification
      </Button>
      {input && (
        <details>
          <summary className="cursor-pointer text-foreground-secondary">
            Accepted execution scope
          </summary>
          <Stack gap="xs">
            <Text size="xs">
              Input {input.id} · specification {input.specificationRevisionId}
            </Text>
            <Text fw={600}>{input.ticket.objective}</Text>
            <Text>Exclusions: {input.ticket.exclusions || 'None'}</Text>
            {input.ticket.acceptanceCriteria.map((criterion, index) => (
              <Text key={index}>• {criterion}</Text>
            ))}
            {input.requirements.map((requirement) => (
              <Text key={requirement.id}>Requirement: {requirement.text}</Text>
            ))}
            {input.decisions.map((decision) => (
              <Text key={decision.id}>Decision: {decision.text}</Text>
            ))}
            <Text size="sm">
              Code prerequisites:{' '}
              {input.blockerWorkItemIds.length ? input.blockerWorkItemIds.join(', ') : 'None'}
            </Text>
          </Stack>
        </details>
      )}
    </Stack>
  )
}
