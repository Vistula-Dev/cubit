import { Tooltip } from '@mantine/core'

interface StatusDotProps {
  label: string
  ariaLabel: string
  color: string
}

export function StatusDot({ label, ariaLabel, color }: StatusDotProps): React.JSX.Element {
  return (
    <Tooltip label={label} classNames={{ tooltip: '!bg-background !text-foreground' }}>
      <span
        role="img"
        aria-label={ariaLabel}
        className="flex size-4 shrink-0 items-center justify-center"
      >
        <span className="size-2.5 rounded-full" style={{ backgroundColor: color }} />
      </span>
    </Tooltip>
  )
}
