import { ActionIcon, Tooltip } from '@mantine/core'
import { PaperPlaneTiltIcon, StopIcon } from '@phosphor-icons/react'
import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { isMac } from '../../../utils/platform'
import { stopShortcutLabel } from '../../workbench/workbenchCommandDefinitions'
import { isWithinSwapGuard, type DraftPresence } from './sendButtonGuard'

function sendButtonLabels(
  showStop: boolean,
  active: boolean,
  sending: boolean
): { ariaLabel: string; tooltip: string } {
  const stopKey = stopShortcutLabel(isMac)
  if (showStop) return { ariaLabel: 'Stop', tooltip: `Stop (${stopKey})` }
  if (active) return { ariaLabel: 'Send', tooltip: `Send to queue · Stop (${stopKey})` }
  return sending
    ? { ariaLabel: 'Sending', tooltip: 'Sending' }
    : { ariaLabel: 'Send', tooltip: 'Send' }
}

/** Sends or queues the message, or stops the Turn that is running when the composer is empty. */
export function SendButton({
  active,
  draftPresence,
  hasFiles,
  sending,
  disabled,
  onSend,
  onStop
}: {
  active: boolean
  draftPresence: DraftPresence
  hasFiles: boolean
  sending: boolean
  disabled: boolean
  onSend: () => Promise<void>
  onStop: () => Promise<void>
}): React.JSX.Element {
  const hasText = useSyncExternalStore(draftPresence.subscribe, draftPresence.getSnapshot)
  const hasContent = hasText || hasFiles
  const showStop = active && !hasContent
  const previousShowStop = useRef(showStop)
  const swappedAt = useRef(-Infinity)

  useLayoutEffect(() => {
    if (previousShowStop.current !== showStop) {
      previousShowStop.current = showStop
      swappedAt.current = performance.now()
    }
  }, [showStop])

  const { ariaLabel, tooltip } = sendButtonLabels(showStop, active, sending)

  return (
    <Tooltip label={tooltip}>
      <ActionIcon
        aria-label={ariaLabel}
        className="!rounded-full !bg-foreground !text-background disabled:!opacity-50"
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
