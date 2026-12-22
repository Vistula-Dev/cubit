import { ActionIcon, Tooltip } from '@mantine/core'

export function IdeaIconButton({
  label,
  icon,
  disabled,
  loading,
  onClick
}: {
  label: string
  icon: React.ReactNode
  disabled?: boolean
  loading?: boolean
  onClick: () => void
}): React.JSX.Element {
  return (
    <Tooltip label={label} classNames={{ tooltip: '!bg-background-secondary !text-foreground' }}>
      <span className="inline-flex shrink-0">
        <ActionIcon
          aria-label={label}
          className="sidebar-button"
          variant="subtle"
          disabled={disabled}
          loading={loading}
          loaderProps={{ color: 'var(--color-foreground)' }}
          onClick={onClick}
        >
          {icon}
        </ActionIcon>
      </span>
    </Tooltip>
  )
}
