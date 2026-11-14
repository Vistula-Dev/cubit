import { ActionIcon, Tooltip } from '@mantine/core'

export default function SidebarModeButton({
  icon,
  label,
  onClick,
  selected
}: {
  icon: React.ReactNode
  label: string
  onClick: () => void
  selected: boolean
}): React.JSX.Element {
  return (
    <Tooltip label={label}>
      <ActionIcon
        aria-label={label}
        aria-pressed={selected}
        className="sidebar-button"
        onClick={onClick}
        size="md"
        variant="subtle"
      >
        {icon}
      </ActionIcon>
    </Tooltip>
  )
}
