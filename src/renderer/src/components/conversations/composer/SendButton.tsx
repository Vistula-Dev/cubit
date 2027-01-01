import { ActionIcon, Tooltip } from '@mantine/core'
import { PaperPlaneTiltIcon, StopIcon } from '@phosphor-icons/react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { isMac } from '../../../utils/platform'
import type { Preferences } from '../../../../../shared/settings'
import { oppositeSendShortcut, sendShortcutFor } from '../../richTextEditor/editorEvents'
import {
  currentKeybindingPlatform,
  formatKeybinding
} from '../../workbench/keybindings/keybindings'
import { useCommandShortcut } from '../../workbench/useWorkbenchCommands'
import { BUTTON_SWAP_GUARD_MS, type DraftShapeStore } from './sendButtonGuard'

function formatSendShortcut(shortcut: string): string {
  return formatKeybinding(
    isMac ? shortcut.replace('Ctrl', 'Cmd') : shortcut,
    currentKeybindingPlatform()
  )
}

function sendButtonLabels(
  showStop: boolean,
  active: boolean,
  sending: boolean,
  whileActive: Preferences['conversation.whileActive'],
  sendShortcut: string,
  stopKey: string | undefined
): { ariaLabel: string; tooltip: string } {
  const stopSuffix = stopKey ? ` (${stopKey})` : ''
  if (showStop) return { ariaLabel: 'Stop', tooltip: `Stop${stopSuffix}` }
  const sendKey = formatSendShortcut(sendShortcut)
  if (active) {
    const [send, opposite] =
      whileActive === 'steer' ? ['Steer the agent', 'Queue'] : ['Send to queue', 'Steer the agent']
    return {
      ariaLabel: 'Send',
      tooltip: `${send} (${sendKey}) · ${opposite} (${formatSendShortcut(oppositeSendShortcut)}) · Stop${stopSuffix}`
    }
  }
  return sending
    ? { ariaLabel: 'Sending', tooltip: 'Sending' }
    : { ariaLabel: 'Send', tooltip: `Send (${sendKey})` }
}

/** Answers whether Send and Stop swapped a moment ago, when a click may be meant for the other one. */
function useSwapGuard(showStop: boolean): boolean {
  const [guard, setGuard] = useState({ showStop, active: false })
  if (guard.showStop !== showStop) setGuard({ showStop, active: true })

  useEffect(() => {
    if (!guard.active) return
    const timeout = setTimeout(() => setGuard({ showStop, active: false }), BUTTON_SWAP_GUARD_MS)
    return () => clearTimeout(timeout)
  }, [guard, showStop])
  return guard.active
}

/** Sends, steers or queues the message, or stops the Turn that is running when the composer is empty. */
export function SendButton({
  active,
  whileActive,
  sendWith,
  draftShape,
  hasFiles,
  sending,
  disabled,
  onSend,
  onStop
}: {
  active: boolean
  whileActive: Preferences['conversation.whileActive']
  sendWith: Preferences['conversation.sendWith']
  draftShape: DraftShapeStore
  hasFiles: boolean
  sending: boolean
  disabled: boolean
  onSend: () => Promise<void>
  onStop: () => Promise<void>
}): React.JSX.Element {
  const { hasText, severalLines } = useSyncExternalStore(
    draftShape.subscribe,
    draftShape.getSnapshot
  )
  const hasContent = hasText || hasFiles
  const showStop = active && !hasContent
  const guarded = useSwapGuard(showStop)
  const stopKey = useCommandShortcut('run.stop')
  const { ariaLabel, tooltip } = sendButtonLabels(
    showStop,
    active,
    sending,
    whileActive,
    sendShortcutFor(sendWith, severalLines),
    stopKey
  )

  return (
    <Tooltip label={tooltip}>
      <ActionIcon
        aria-label={ariaLabel}
        className="!rounded-full !bg-foreground !text-background disabled:!opacity-50"
        loaderProps={{ color: 'var(--color-foreground)', size: 18 }}
        loading={sending && !showStop}
        disabled={guarded || (!showStop && (disabled || !hasContent))}
        onClick={() => void (showStop ? onStop() : onSend())}
        radius="xl"
        size="lg"
      >
        {showStop ? <StopIcon size={18} /> : <PaperPlaneTiltIcon size={18} />}
      </ActionIcon>
    </Tooltip>
  )
}
