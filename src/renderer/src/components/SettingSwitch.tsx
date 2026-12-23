import { Switch } from '@mantine/core'

interface SettingSwitchProps {
  id: string
  label: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}

/** The switch of a setting whose visible label is in its `FieldHeader`. */
export function SettingSwitch({
  id,
  label,
  checked,
  disabled,
  onChange
}: SettingSwitchProps): React.JSX.Element {
  return (
    <Switch
      id={id}
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onChange={(event) => onChange(event.currentTarget.checked)}
      styles={{
        track: {
          backgroundColor: checked
            ? 'var(--color-foreground-secondary)'
            : 'var(--color-background-secondary)',
          borderColor: 'var(--color-foreground-secondary)'
        },
        thumb: { backgroundColor: 'var(--color-foreground)' }
      }}
    />
  )
}
