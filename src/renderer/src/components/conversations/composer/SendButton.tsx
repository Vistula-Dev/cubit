import { ActionIcon } from '@mantine/core'
import { PaperPlaneTiltIcon, StopIcon } from '@phosphor-icons/react'
import type { RefObject } from 'react'

/** Sends the message, or stops the Turn that is running. */
export function SendButton({
  buttonRef,
  active,
  sending,
  disabled,
  onSend,
  onStop
}: {
  buttonRef: RefObject<HTMLButtonElement | null>
  active: boolean
  sending: boolean
  disabled: boolean
  onSend: () => Promise<void>
  onStop: () => Promise<void>
}): React.JSX.Element {
  return (
    <ActionIcon
      aria-label={active ? 'Stop' : sending ? 'Sending' : 'Send'}
      className="!rounded-full !bg-foreground !text-background disabled:!opacity-50"
      ref={buttonRef}
      disabled={!active && disabled}
      onClick={() => void (active ? onStop() : onSend())}
      radius="xl"
      size="lg"
    >
      {active ? <StopIcon size={18} /> : <PaperPlaneTiltIcon size={18} />}
    </ActionIcon>
  )
}
