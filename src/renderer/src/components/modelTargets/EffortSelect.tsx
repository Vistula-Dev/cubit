import { Select } from '@mantine/core'
import {
  conversationSelectAppearance,
  conversationSelectWidth
} from './conversationSelectAppearance'
import { effortLabel } from './effortLabel'

const defaultEffortValue = '__default__'

export function EffortSelect({
  effort,
  efforts,
  changed,
  disabled,
  showLabel,
  onChange
}: {
  effort: string | null
  efforts: string[]
  /** Draws attention to an effort that the user did not choose. */
  changed: boolean
  disabled: boolean
  showLabel: boolean
  onChange: (effort: string | null) => void
}): React.JSX.Element {
  const { className, classNames } = conversationSelectAppearance
  return (
    <Select
      className={className}
      classNames={{
        ...classNames,
        input: `${classNames.input} ${changed ? '!ring-2 !ring-foreground' : ''}`
      }}
      allowDeselect={false}
      aria-label="Reasoning effort"
      data={[null, ...efforts].map((value) => ({
        value: value ?? defaultEffortValue,
        label: effortLabel(value)
      }))}
      disabled={disabled}
      label={showLabel ? 'Reasoning effort' : undefined}
      onChange={(value) => onChange(value === defaultEffortValue ? null : value)}
      placeholder="Default"
      style={showLabel ? undefined : { width: conversationSelectWidth(effortLabel(effort)) }}
      styles={{ dropdown: { minWidth: 'max-content' } }}
      value={effort ?? defaultEffortValue}
    />
  )
}
