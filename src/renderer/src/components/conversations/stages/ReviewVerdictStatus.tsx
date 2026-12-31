import { Group, Text } from '@mantine/core'
import { CheckCircleIcon, MinusCircleIcon, WarningCircleIcon } from '@phosphor-icons/react'
import type { ReviewVerdictOutcome } from '../../../../../shared/workItems/reviewVerdict'

const appearances = {
  noChangesNeeded: {
    label: 'No changes needed',
    Icon: CheckCircleIcon,
    color: 'text-kanban-done'
  },
  changesNeeded: { label: 'Changes needed', Icon: WarningCircleIcon, color: 'text-danger' },
  noVerdict: { label: 'No verdict', Icon: MinusCircleIcon, color: 'text-foreground-secondary' }
} as const

export function ReviewVerdictStatus({
  outcome
}: {
  outcome: ReviewVerdictOutcome | undefined
}): React.JSX.Element {
  const { label, Icon, color } = appearances[outcome ?? 'noVerdict']
  return (
    <Group gap="xs" justify="center" role="status">
      <Icon aria-hidden className={color} size={18} weight="fill" />
      <Text fw={600} size="sm">
        {label}
      </Text>
    </Group>
  )
}
