import { Group, Select } from '@mantine/core'
import type { AvailableModelTarget, ConversationModelTarget } from '../../../shared/conversations'

interface ModelTargetSelectProps {
  active: boolean
  disabled: boolean
  id: string
  onSelect: (target: ConversationModelTarget) => void
  selected: ConversationModelTarget | null | undefined
  targets: AvailableModelTarget[]
}

function targetValue(target: Pick<ConversationModelTarget, 'providerId' | 'modelId'>): string {
  return `${target.providerId}:${target.modelId}`
}

export function ModelTargetSelect({
  active,
  disabled,
  id,
  onSelect,
  selected,
  targets
}: ModelTargetSelectProps): React.JSX.Element {
  const selectedValue = selected ? targetValue(selected) : null
  const model = targets.find((target) => targetValue(target) === selectedValue)
  const input = 'bg-background text-foreground border-foreground-secondary'
  return (
    <Group align="end" grow>
      <Select
        classNames={{ input }}
        data={targets.map((target) => ({ value: targetValue(target), label: target.name }))}
        disabled={active || disabled}
        id={id}
        label="Model target"
        onChange={(value) => {
          const target = targets.find((candidate) => targetValue(candidate) === value)
          if (target)
            onSelect({
              providerId: target.providerId,
              modelId: target.modelId,
              effort: target.defaultEffort
            })
        }}
        placeholder={selected ? `${selected.modelId} · unavailable` : 'Select a model target'}
        searchable
        value={model ? selectedValue : null}
      />
      {model?.efforts?.length ? (
        <Select
          classNames={{ input }}
          clearable
          data={model.efforts}
          disabled={active}
          label="Reasoning effort"
          onChange={(effort) => selected && onSelect({ ...selected, effort })}
          value={selected?.effort ?? null}
        />
      ) : null}
    </Group>
  )
}
