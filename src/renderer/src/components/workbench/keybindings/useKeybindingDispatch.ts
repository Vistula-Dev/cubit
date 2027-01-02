import { useEffect, useEffectEvent } from 'react'
import { stepFocusedDraft } from '../useWorkbenchEditing'
import { workbenchCommands } from '../WorkbenchCommands'
import { readDomWhenContext, resolveEventElement, type WhenContext } from './whenConditions'

export type KeybindingDispatchState = Pick<
  WhenContext,
  'terminalOpen' | 'activeWorkItem' | 'runningAgent'
>

/**
 * Installs the single capture-phase window keydown listener that dispatches shortcuts
 * through the unified command registry.
 */
export function useKeybindingDispatch(state: KeybindingDispatchState): void {
  const handleKeyDown = useEffectEvent((event: KeyboardEvent): void => {
    if (
      !workbenchCommands.isRecordingShortcut() &&
      resolveEventElement(event.target)?.closest('[data-shortcut-recorder]')
    ) {
      workbenchCommands.clearPendingChord()
      return
    }
    // Include focused-pane `run.stop` availability so Idea conversations also set `runningAgent`.
    const context = readDomWhenContext(event.target, {
      ...state,
      runningAgent: state.runningAgent || workbenchCommands.isEnabled('run.stop')
    })
    const outcome = workbenchCommands.dispatchKey(event, context)
    if (!outcome.handled && !stepFocusedDraft(outcome.command, resolveEventElement(event.target)))
      return
    event.preventDefault()
    event.stopImmediatePropagation()
  })

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => handleKeyDown(event)
    const onBlur = (): void => workbenchCommands.clearPendingChord()
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('blur', onBlur)
      workbenchCommands.clearPendingChord()
    }
  }, [])
}
