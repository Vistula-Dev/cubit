import { ActionIcon, Tooltip } from '@mantine/core'

export function BreakdownIconButton({
  label,
  icon,
  disabled,
  onClick
}: {
  label: string
  icon: React.ReactNode
  disabled?: boolean
  onClick: () => void
}): React.JSX.Element {
  return (
    <Tooltip label={label}>
      <span>
        <ActionIcon
          aria-label={label}
          className="sidebar-button"
          disabled={disabled}
          onClick={onClick}
          type="button"
          variant="subtle"
        >
          {icon}
        </ActionIcon>
      </span>
    </Tooltip>
  )
}
