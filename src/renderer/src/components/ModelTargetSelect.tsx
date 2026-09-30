import { Divider, Group, Select } from '@mantine/core'
import { OpenAiLogoIcon } from '@phosphor-icons/react'
import type { AvailableModelTarget, ConversationModelTarget } from '../../../shared/conversations'
import {
  conversationSelectAppearance,
  conversationSelectWidth
} from './conversationSelectAppearance'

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

function targetValue(target: Pick<ConversationModelTarget, 'providerId' | 'modelId'>): string {
  return `${target.providerId}:${target.modelId}`
}

function effortLabel(effort: string, providerId: ConversationModelTarget['providerId']): string {
  if (providerId !== 'codex') return effort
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
  const selectedValue = selected ? targetValue(selected) : null
  const model = targets.find((target) => targetValue(target) === selectedValue)
  const options = targets.map((target) => ({
    value: targetValue(target),
    label: target.providerId === 'codex' ? target.name.replace(/ · Codex$/, '') : target.name
  }))
  const modelLabel =
    options.find(({ value }) => value === selectedValue)?.label ??
    (selected ? `${selected.modelId} · unavailable` : 'Select a model target')
  return (
    <Group align="center" gap="xs" grow={showLabels} wrap="nowrap">
      <Select
        {...conversationSelectAppearance}
        aria-label="Model Target"
        data={options}
        disabled={active || disabled}
        id={id}
        label={showLabels ? 'Model target' : undefined}
        leftSection={model?.providerId === 'codex' ? <OpenAiLogoIcon size={16} /> : undefined}
        onChange={(value) => {
          const target = targets.find((candidate) => targetValue(candidate) === value)
          if (target)
            onSelect({
              providerId: target.providerId,
              modelId: target.modelId,
              effort: target.defaultEffort
            })
        }}
        placeholder={modelLabel}
        renderOption={({ option }) => (
          <Group gap="xs" wrap="nowrap">
            {targets.find((target) => targetValue(target) === option.value)?.providerId ===
              'codex' && <OpenAiLogoIcon size={16} />}
            {option.label}
          </Group>
        )}
        searchable
        style={
          showLabels
            ? undefined
            : {
                width: conversationSelectWidth(modelLabel, model?.providerId === 'codex' ? 4.5 : 3)
              }
        }
        value={model ? selectedValue : null}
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
            disabled={active}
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
