import { Button } from '@mantine/core'
import type { ReactNode } from 'react'

export function ConversationActionGroup({
  label,
  children
}: {
  label: string
  children: ReactNode
}): React.JSX.Element {
  return (
    <div role="group" aria-label={label} className="overflow-hidden rounded-full">
      <Button.Group>{children}</Button.Group>
    </div>
  )
}
