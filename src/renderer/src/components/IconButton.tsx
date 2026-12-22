import { ActionIcon, Tooltip, type ActionIconProps } from '@mantine/core'
import type { AriaAttributes, ReactNode } from 'react'

interface IconButtonProps
  extends
    Pick<ActionIconProps, 'className' | 'disabled' | 'loading' | 'size'>,
    Pick<AriaAttributes, 'aria-pressed'> {
  /** Names the button and is shown as its tooltip. */
  label: string
  icon: ReactNode
  onClick?: () => void
  /** Makes the button a link that opens outside Cubit. */
  href?: string
}

/** The icon button for controls whose meaning needs a tooltip. */
export function IconButton({
  label,
  icon,
  className = 'sidebar-button',
  href,
  ...props
}: IconButtonProps): React.JSX.Element {
  const button = { ...props, 'aria-label': label, className, variant: 'subtle' }
  return (
    <Tooltip label={label} multiline maw={320} events={{ hover: true, focus: true, touch: true }}>
      {/* A disabled button receives no pointer or focus events, so its wrapper shows the tooltip. */}
      <span className="inline-flex shrink-0" tabIndex={props.disabled ? 0 : undefined}>
        {href ? (
          <ActionIcon {...button} component="a" href={href} target="_blank" rel="noreferrer">
            {icon}
          </ActionIcon>
        ) : (
          <ActionIcon {...button} loaderProps={{ color: 'var(--color-foreground)' }}>
            {icon}
          </ActionIcon>
        )}
      </span>
    </Tooltip>
  )
}
