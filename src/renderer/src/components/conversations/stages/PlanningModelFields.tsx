import { Stack, Text } from '@mantine/core'
import type {
  AvailableModelTarget,
  ConversationModelTarget
} from '../../../../../shared/conversations'
import { ModelTargetSelect } from '../../modelTargets/ModelTargetSelect'

export interface PlanningTargets {
  estimateTarget: ConversationModelTarget | null
  planningTarget: ConversationModelTarget | null
}

const planningTargetFields = [
  { key: 'estimateTarget', label: 'Difficulty estimate' },
  { key: 'planningTarget', label: 'Planning' }
] as const

export function PlanningModelFields({
  values,
  targets,
  disabled,
  onChange
}: {
  values: PlanningTargets
  targets: AvailableModelTarget[]
  disabled: boolean
  onChange: (key: keyof PlanningTargets, target: ConversationModelTarget) => void
}): React.JSX.Element {
  return (
    <Stack>
      {planningTargetFields.map(({ key, label }) => (
        <Stack gap="xs" key={key}>
          <Text fw={600}>{label}</Text>
          <ModelTargetSelect
            id={`planning-${key}`}
            selected={values[key]}
            targets={targets}
            active={false}
            disabled={disabled}
            onSelect={(target) => onChange(key, target)}
          />
        </Stack>
      ))}
    </Stack>
  )
}
