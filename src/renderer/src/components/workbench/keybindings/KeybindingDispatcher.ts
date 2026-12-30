import type { WorkbenchCommandId } from '../workbenchCommandDefinitions.ts'
import {
  eventToChord,
  hasMatchingChordPrefix,
  isAltGrEvent,
  isBareModifierKey,
  isComposingEvent,
  matchSequence,
  type CompiledKeybinding,
  type KeyChord,
  type KeyEventLike
} from './keybindings.ts'
import type { WhenContext } from './whenConditions.ts'

export interface KeybindingDispatchHost {
  execute: (id: WorkbenchCommandId) => boolean
  isRepeatable: (id: WorkbenchCommandId) => boolean
  isEnabled?: (id: WorkbenchCommandId) => boolean
}

export interface DispatchOutcome {
  handled: boolean
  recorded?: boolean
  command?: WorkbenchCommandId
  pendingChord?: boolean
}

const chordTimeoutMs = 2000

/**
 * Stateful single-window keybinding dispatcher.
 * Handles exclusive shortcut recording, two-key chords, repeat guards, AltGr/IME filtering, and dialog isolation.
 */
export class KeybindingDispatcher {
  private bindings: readonly CompiledKeybinding[]
  private readonly host: KeybindingDispatchHost
  private pending: { chord: KeyChord; startedAt: number } | null = null
  private recorder: ((event: KeyEventLike) => void) | null = null

  constructor(bindings: readonly CompiledKeybinding[], host: KeybindingDispatchHost) {
    this.bindings = bindings
    this.host = host
  }

  setBindings(bindings: readonly CompiledKeybinding[]): void {
    this.bindings = bindings
  }

  /** Claims exclusive key capture for a shortcut recorder until the returned disposer runs. */
  captureShortcut(listener: (event: KeyEventLike) => void): () => void {
    this.pending = null
    this.recorder = listener
    return () => {
      if (this.recorder === listener) this.recorder = null
    }
  }

  isRecording(): boolean {
    return this.recorder !== null
  }

  clearPending(): void {
    this.pending = null
  }

  dispatch(event: KeyEventLike, context: WhenContext): DispatchOutcome {
    if (this.recorder) {
      this.recorder(event)
      return { handled: true, recorded: true }
    }
    if (isComposingEvent(event) || isAltGrEvent(event)) return { handled: false }
    if (isBareModifierKey(event.key)) return { handled: false }

    const chord = eventToChord(event)
    if (!chord) return { handled: false }

    const activePending =
      this.pending && event.timeStamp - this.pending.startedAt < chordTimeoutMs
        ? this.pending
        : null
    this.pending = null

    if (activePending) {
      const chordMatch = matchSequence(this.bindings, [activePending.chord, chord], context)
      if (chordMatch) return this.runBinding(chordMatch, event, context)
    }

    const singleMatch = matchSequence(this.bindings, [chord], context)
    if (singleMatch) return this.runBinding(singleMatch, event, context)

    if (hasMatchingChordPrefix(this.bindings, chord, context, this.host.isEnabled)) {
      if (!event.repeat) this.pending = { chord, startedAt: event.timeStamp }
      return { handled: true, pendingChord: true }
    }

    return { handled: false }
  }

  private runBinding(
    binding: CompiledKeybinding,
    event: KeyEventLike,
    context: WhenContext
  ): DispatchOutcome {
    if (binding.native) return { handled: false, command: binding.command }
    if (this.host.isEnabled && !this.host.isEnabled(binding.command)) {
      // Prevent disabled terminal-focused shortcuts from leaking escape sequences to the shell.
      return { handled: context.terminalFocus, command: binding.command }
    }
    if (event.repeat && !this.host.isRepeatable(binding.command)) {
      return { handled: true, command: binding.command }
    }
    const executed = this.host.execute(binding.command)
    return { handled: executed || context.terminalFocus, command: binding.command }
  }
}
