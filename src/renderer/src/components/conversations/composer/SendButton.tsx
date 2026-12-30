import { ActionIcon, Tooltip } from '@mantine/core'
import { PaperPlaneTiltIcon, StopIcon } from '@phosphor-icons/react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { useCommandShortcut } from '../../workbench/useWorkbenchCommands'
import { BUTTON_SWAP_GUARD_MS, type DraftPresence } from './sendButtonGuard'

function sendButtonLabels(
  showStop: boolean,
  active: boolean,
  sending: boolean,
  stopKey: string | undefined
): { ariaLabel: string; tooltip: string } {
  const stopSuffix = stopKey ? ` (${stopKey})` : ''
  if (showStop) return { ariaLabel: 'Stop', tooltip: `Stop${stopSuffix}` }
  if (active) return { ariaLabel: 'Send', tooltip: `Send to queue · Stop${stopSuffix}` }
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
  const [guard, setGuard] = useState({ showStop, active: false })
  if (guard.showStop !== showStop) setGuard({ showStop, active: true })

  useEffect(() => {
    if (!guard.active) return
    const timeout = setTimeout(() => setGuard({ showStop, active: false }), BUTTON_SWAP_GUARD_MS)
    return () => clearTimeout(timeout)
  }, [guard, showStop])

  const stopKey = useCommandShortcut('run.stop')
  const { ariaLabel, tooltip } = sendButtonLabels(showStop, active, sending, stopKey)

  return (
    <Tooltip label={tooltip}>
      <ActionIcon
        aria-label={ariaLabel}
        className="!rounded-full !bg-foreground !text-background disabled:!opacity-50"
        disabled={guard.active || (!showStop && (disabled || !hasContent))}
        onClick={() => void (showStop ? onStop() : onSend())}
        radius="xl"
        size="lg"
      >
        {showStop ? <StopIcon size={18} /> : <PaperPlaneTiltIcon size={18} />}
      </ActionIcon>
    </Tooltip>
  )
}
