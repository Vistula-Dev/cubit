import { ActionIcon, Tooltip } from '@mantine/core'
import { PaperPlaneTiltIcon, StopIcon } from '@phosphor-icons/react'
import { useLayoutEffect, useRef, type RefObject } from 'react'
import { isMac } from '../../../utils/platform'
import { stopShortcutLabel } from '../../workbench/workbenchCommandDefinitions'
import { isWithinSwapGuard } from './sendButtonGuard'

/** Sends or queues the message, or stops the Turn that is running when the composer is empty. */
export function SendButton({
  buttonRef,
  active,
  hasContent,
  sending,
  disabled,
  onSend,
  onStop
}: {
  buttonRef: RefObject<HTMLButtonElement | null>
  active: boolean
  hasContent: boolean
  sending: boolean
  disabled: boolean
  onSend: () => Promise<void>
  onStop: () => Promise<void>
}): React.JSX.Element {
  const showStop = active && !hasContent
  const previousShowStop = useRef(showStop)
  const swappedAt = useRef(-Infinity)

  useLayoutEffect(() => {
    if (previousShowStop.current !== showStop) {
      previousShowStop.current = showStop
      swappedAt.current = performance.now()
    }
  }, [showStop])

  const stopKey = stopShortcutLabel(isMac)
  const ariaLabel = showStop ? 'Stop' : sending ? 'Sending' : 'Send'
  const tooltipLabel = showStop
    ? `Stop (${stopKey})`
    : active
      ? `Send to queue · Stop (${stopKey})`
      : sending
        ? 'Sending'
        : 'Send'

  return (
    <Tooltip label={tooltipLabel}>
      <ActionIcon
        aria-label={ariaLabel}
        className="!rounded-full !bg-foreground !text-background disabled:!opacity-50"
        ref={buttonRef}
        disabled={!showStop && (disabled || !hasContent)}
        onClick={() => {
          if (isWithinSwapGuard(swappedAt.current, performance.now())) return
          void (showStop ? onStop() : onSend())
        }}
        radius="xl"
        size="lg"
      >
        {showStop ? <StopIcon size={18} /> : <PaperPlaneTiltIcon size={18} />}
      </ActionIcon>
    </Tooltip>
  )
}
