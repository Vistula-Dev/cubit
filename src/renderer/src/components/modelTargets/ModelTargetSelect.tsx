import { Divider, Group, Select } from '@mantine/core'
import { ModelPicker } from './ModelPicker'
import type {
  AvailableModelTarget,
  ConversationModelTarget
} from '../../../../shared/conversations'
import { isHostedProvider } from '../../../../shared/providers'
import {
  conversationSelectAppearance,
  conversationSelectWidth
} from './conversationSelectAppearance'
import { modelTargetName } from './modelTargetName'

interface ModelTargetSelectProps {
  active: boolean
  disabled: boolean
  id: string
  showLabels?: boolean
  onSelect: (target: ConversationModelTarget) => void
  selected: ConversationModelTarget | null | undefined
  targets: AvailableModelTarget[]
}

const defaultEffortValue = '__default__'

function effortLabel(effort: string, providerId: ConversationModelTarget['providerId']): string {
  if (!isHostedProvider(providerId)) return effort
  return effort === 'xhigh' ? 'Extra High' : effort[0].toUpperCase() + effort.slice(1)
}

export function ModelTargetSelect({
  active,
  disabled,
  id,
  showLabels = true,
  onSelect,
  selected,
  targets
}: ModelTargetSelectProps): React.JSX.Element {
  const model = targets.find(
    (target) => target.providerId === selected?.providerId && target.modelId === selected?.modelId
  )
  const modelLabel =
    (model ? modelTargetName(model) : null) ??
    (selected ? `${selected.modelId} · unavailable` : 'Select a model target')
  return (
    <Group align="center" gap="xs" grow={showLabels} wrap="nowrap">
      <ModelPicker
        disabled={active || disabled}
        id={id}
        label={modelLabel}
        showLabels={showLabels}
        selected={selected}
        targets={targets}
        onSelect={onSelect}
      />
      {model?.efforts?.length ? (
        <>
          {!showLabels && (
            <Divider
              className="!h-5 !self-center"
              color="var(--color-foreground-secondary)"
              opacity={0.4}
              orientation="vertical"
            />
          )}
          <Select
            {...conversationSelectAppearance}
            allowDeselect={false}
            aria-label="Reasoning effort"
            data={[
              { value: defaultEffortValue, label: 'Default' },
              ...model.efforts.map((effort) => ({
                value: effort,
                label: effortLabel(effort, model.providerId)
              }))
            ]}
            disabled={active || disabled}
            label={showLabels ? 'Reasoning effort' : undefined}
            onChange={(effort) =>
              selected &&
              onSelect({ ...selected, effort: effort === defaultEffortValue ? null : effort })
            }
            placeholder="Default"
            style={
              showLabels
                ? undefined
                : {
                    width: conversationSelectWidth(
                      selected?.effort ? effortLabel(selected.effort, model.providerId) : 'Default'
                    )
                  }
            }
            styles={{ dropdown: { minWidth: 'max-content' } }}
            value={selected?.effort ?? defaultEffortValue}
          />
        </>
      ) : null}
    </Group>
  )
}
