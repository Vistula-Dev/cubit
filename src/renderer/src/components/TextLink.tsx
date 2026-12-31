import { Anchor } from '@mantine/core'
import type { ReactNode } from 'react'

/** An action written as a link inside a sentence. */
export function TextLink({
  onClick,
  children
}: {
  onClick: () => void
  children: ReactNode
}): React.JSX.Element {
  return (
    <Anchor
      className="!text-foreground"
      component="button"
      inherit
      onClick={onClick}
      type="button"
      underline="always"
    >
      {children}
    </Anchor>
  )
}
