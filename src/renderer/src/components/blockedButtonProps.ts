import type { AriaAttributes, MouseEventHandler } from 'react'

interface BlockedButtonProps extends Pick<AriaAttributes, 'aria-disabled' | 'aria-describedby'> {
  /** Gives a Mantine button its disabled cursor and stops its press effect. */
  'data-disabled': true | undefined
  onClick: MouseEventHandler<HTMLButtonElement>
}

/** Blocks a button without `disabled`, so that the keyboard still reaches it and its reason. */
export function blockedButtonProps(
  blocked: boolean,
  describedBy: string | undefined,
  onClick: MouseEventHandler<HTMLButtonElement>
): BlockedButtonProps {
  return {
    'aria-disabled': blocked || undefined,
    'aria-describedby': describedBy,
    'data-disabled': blocked || undefined,
    // Enter and Space also arrive as clicks. Preventing them keeps a submit button from submitting.
    onClick: blocked ? (event) => event.preventDefault() : onClick
  }
}
