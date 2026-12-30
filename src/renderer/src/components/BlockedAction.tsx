import { Anchor, Text } from '@mantine/core'
import { useId, type ReactNode } from 'react'

export interface BlockedReason {
  text: string
  /** Opens the place that solves the problem. */
  link?: { label: string; onOpen: () => void }
}

interface BlockedActionProps {
  reason: BlockedReason | null
  /** Pass both values to `blockedButtonProps` for the button that the reason blocks. */
  children: (props: { blocked: boolean; describedBy?: string }) => ReactNode
}

/**
 * Shows why an action is blocked as text below it. Wrap a whole `Button.Group` or growing row, not
 * one button inside it: those style their direct children, which the wrapper would replace.
 */
export function BlockedAction({ reason, children }: BlockedActionProps): React.JSX.Element {
  const reasonId = useId()
  // The elements stay the same without a reason: replacing the wrapper would drop the button's
  // focus, and a screen reader announces only changes inside a status that already exists.
  return (
    <div className={reason ? 'flex flex-col items-start gap-1' : 'contents'}>
      {children({ blocked: !!reason, describedBy: reason ? reasonId : undefined })}
      <Text
        id={reasonId}
        role="status"
        size="xs"
        className={reason ? '!text-foreground-secondary' : 'sr-only'}
      >
        {reason?.text}
      </Text>
      {reason?.link && (
        <Anchor
          component="button"
          type="button"
          size="xs"
          underline="always"
          className="!text-foreground"
          onClick={reason.link.onOpen}
        >
          {reason.link.label}
        </Anchor>
      )}
    </div>
  )
}
