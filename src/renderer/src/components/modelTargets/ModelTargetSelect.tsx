import type { AvailableModelTarget, ConversationModelTarget } from '../../../../shared/modelTargets'
import { providerNames } from '../../../../shared/providers'
import { Badge, Divider, Group, Stack, Text, VisuallyHidden } from '@mantine/core'
import { effortLabel } from './effortLabel'
import { EffortSelect } from './EffortSelect'
import { ModelPicker } from './ModelPicker'
import { modelTargetName } from './modelTargetName'
import { useEffortNotice } from './useEffortNotice'

interface ModelTargetSelectProps {
  active: boolean
  disabled: boolean
  id: string
  /** Names the harness below the model and lets the fields use several rows in a narrow place. */
  showHarness?: boolean
  /** Marks the selection next to the harness as the default instead of the user's own choice. */
  isDefault?: boolean
  showLabels?: boolean
  onSelect: (target: ConversationModelTarget) => void
  selected: ConversationModelTarget | null | undefined
  targets: AvailableModelTarget[]
  onReselect?: () => void
  triggerRef?: React.Ref<HTMLButtonElement>
}

/** Lets the fields use several rows and shows a long model name in full instead of cutting it off. */
const wrappingFields =
  'min-w-0 max-w-full [&>*]:min-w-0 [&>*]:max-w-full [&_button]:!h-auto [&_button]:!min-h-9 [&_button]:!py-2 [&_button]:!max-w-full [&_button_span]:!whitespace-normal [&_button_span]:text-left'

function findTarget(
  targets: AvailableModelTarget[],
  selected: ConversationModelTarget | null | undefined
): AvailableModelTarget | undefined {
  return targets.find(
    (target) => target.providerId === selected?.providerId && target.modelId === selected?.modelId
  )
}

function effortAnnouncement(model: AvailableModelTarget, effort: string | null): string {
  return model.efforts?.length
    ? `Reasoning effort changed to ${effortLabel(effort)}.`
    : `${modelTargetName(model)} has no reasoning effort setting.`
}

/** Lies partly in the empty space of the picker, so that the row hardly gets higher. */
function HarnessCaption({
  harness,
  isDefault
}: {
  harness: string
  isDefault: boolean
}): React.JSX.Element {
  return (
    <Group gap="xs" wrap="nowrap" className="pointer-events-none -mt-2 pl-10">
      <Text size="xs" className="whitespace-nowrap !text-foreground-secondary">
        {harness}
      </Text>
      {isDefault && (
        <Badge
          size="xs"
          className="shrink-0 !bg-foreground-secondary/20 !text-foreground !normal-case"
        >
          Default
        </Badge>
      )}
    </Group>
  )
}

function SeparatedField({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <Group gap="xs" wrap="nowrap">
      <Divider
        className="!h-5 !self-center"
        color="var(--color-foreground-secondary)"
        opacity={0.4}
        orientation="vertical"
      />
      {children}
    </Group>
  )
}

export function ModelTargetSelect({
  active,
  disabled,
  id,
  isDefault = false,
  showHarness = false,
  showLabels = true,
  onSelect,
  onReselect,
  selected,
  targets,
  triggerRef
}: ModelTargetSelectProps): React.JSX.Element {
  const [effortChanged, notifyEffortChange] = useEffortNotice(selected)
  const model = findTarget(targets, selected)
  const modelLabel =
    (model ? modelTargetName(model) : null) ??
    (selected ? `${selected.modelId} · unavailable` : 'Select a model target')
  const selectModel = (next: ConversationModelTarget): void => {
    const effort = selected?.effort ?? null
    if (effort && findTarget(targets, next)?.efforts?.includes(effort))
      return onSelect({ ...next, effort })
    if (selected && next.effort !== effort) notifyEffortChange(next)
    onSelect(next)
  }
  const picker = (
    <ModelPicker
      disabled={active || disabled}
      id={id}
      label={modelLabel}
      showLabels={showLabels}
      selected={selected}
      targets={targets}
      onSelect={selectModel}
      onReselect={onReselect}
      triggerRef={triggerRef}
    />
  )
  const effortSelect = selected && model?.efforts?.length && (
    <EffortSelect
      effort={selected.effort}
      efforts={model.efforts}
      changed={effortChanged}
      disabled={active || disabled}
      showLabel={showLabels}
      onChange={(effort) => onSelect({ ...selected, effort })}
    />
  )
  return (
    <>
      <Group
        align="center"
        gap="xs"
        grow={showLabels}
        wrap={showHarness ? 'wrap' : 'nowrap'}
        className={showHarness ? wrappingFields : undefined}
      >
        {selected && showHarness ? (
          <Stack gap={0}>
            {picker}
            <HarnessCaption harness={providerNames[selected.providerId]} isDefault={isDefault} />
          </Stack>
        ) : (
          picker
        )}
        {effortSelect &&
          (showLabels ? effortSelect : <SeparatedField>{effortSelect}</SeparatedField>)}
      </Group>
      <VisuallyHidden aria-live="polite">
        {effortChanged && model && effortAnnouncement(model, selected?.effort ?? null)}
      </VisuallyHidden>
    </>
  )
}
