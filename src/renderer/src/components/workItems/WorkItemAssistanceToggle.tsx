import { Switch } from '@mantine/core'

interface WorkItemAssistanceToggleProps {
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}

export function WorkItemAssistanceToggle({
  checked,
  disabled,
  onChange
}: WorkItemAssistanceToggleProps): React.JSX.Element {
  return (
    <Switch
      checked={checked}
      disabled={disabled}
      label="Assistance mode"
      onChange={(event) => onChange(event.currentTarget.checked)}
      styles={{
        track: {
          backgroundColor: checked
            ? 'var(--color-kanban-running)'
            : 'color-mix(in srgb, var(--color-foreground-secondary) 20%, var(--color-background))',
          border: '1px solid var(--color-foreground-secondary)'
        },
        thumb: { backgroundColor: checked ? 'var(--color-on-accent)' : 'var(--color-foreground)' }
      }}
    />
  )
}
