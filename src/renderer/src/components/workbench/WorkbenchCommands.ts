import { defaultKeybindings } from './keybindings/defaultKeybindings.ts'
import { KeybindingDispatcher, type DispatchOutcome } from './keybindings/KeybindingDispatcher.ts'
import {
  compileKeybindings,
  currentKeybindingPlatform,
  formatAriaKeyshortcuts,
  getEffectiveKeybinding,
  getEffectiveRawKeybinding,
  type CompiledKeybinding,
  type KeyEventLike,
  type KeybindingPlatform,
  type KeybindingRule
} from './keybindings/keybindings.ts'
import type { WhenContext } from './keybindings/whenConditions.ts'
import {
  commandDefinitions,
  getCommandDefinition,
  type WorkbenchCommand,
  type WorkbenchCommandDefinition,
  type WorkbenchCommandId,
  type WorkbenchCommandState
} from './workbenchCommandDefinitions.ts'

export class WorkbenchCommands {
  private readonly platform: KeybindingPlatform
  private readonly defaultRules: readonly KeybindingRule[]
  private overrides: readonly KeybindingRule[] = []
  private bindings: CompiledKeybinding[]
  private readonly dispatcher: KeybindingDispatcher
  private readonly keybindingListeners = new Set<() => void>()
  private owners = new Map<symbol, readonly WorkbenchCommand[]>()
  private listeners = new Map<WorkbenchCommandId, Set<() => void>>()
  private commands = new Map<WorkbenchCommandId, WorkbenchCommand>()
  private states = new Map<WorkbenchCommandId, WorkbenchCommandState>()

  constructor(
    platform: KeybindingPlatform = currentKeybindingPlatform(),
    defaults: readonly KeybindingRule[] = defaultKeybindings
  ) {
    this.platform = platform
    this.defaultRules = defaults
    this.bindings = compileKeybindings(this.defaultRules, this.overrides, this.platform)
    this.dispatcher = new KeybindingDispatcher(this.bindings, {
      execute: (id) => this.execute(id),
      isRepeatable: (id) => this.isRepeatable(id),
      isEnabled: (id) => this.isEnabled(id)
    })
  }

  getDefinition(id: WorkbenchCommandId): WorkbenchCommandDefinition {
    return getCommandDefinition(id)
  }

  getDefinitions(): readonly WorkbenchCommandDefinition[] {
    return commandDefinitions
  }

  getSnapshot = (id: WorkbenchCommandId): WorkbenchCommandState | undefined => this.states.get(id)

  isEnabled(id: WorkbenchCommandId): boolean {
    const command = this.commands.get(id)
    return !!command && command.enabled !== false
  }

  isRepeatable(id: WorkbenchCommandId): boolean {
    return this.getDefinition(id).repeatable === true
  }

  getKeybindings(): readonly CompiledKeybinding[] {
    return this.bindings
  }

  setKeybindingOverrides(overrides: readonly KeybindingRule[]): void {
    this.overrides = overrides
    this.bindings = compileKeybindings(this.defaultRules, this.overrides, this.platform)
    this.dispatcher.setBindings(this.bindings)
    this.keybindingListeners.forEach((listener) => listener())
  }

  getShortcut = (id: WorkbenchCommandId): string | undefined =>
    getEffectiveKeybinding(this.bindings, id, this.platform)

  getAriaKeyshortcuts = (id: WorkbenchCommandId): string | undefined => {
    const raw = getEffectiveRawKeybinding(this.bindings, id)
    return raw ? formatAriaKeyshortcuts(raw) : undefined
  }

  subscribeKeybindings = (listener: () => void): (() => void) => {
    this.keybindingListeners.add(listener)
    return () => this.keybindingListeners.delete(listener)
  }

  subscribe = (id: WorkbenchCommandId, listener: () => void): (() => void) => {
    const listeners = this.listeners.get(id) ?? new Set<() => void>()
    listeners.add(listener)
    this.listeners.set(id, listeners)
    return () => {
      listeners.delete(listener)
      if (!listeners.size) this.listeners.delete(id)
    }
  }

  register(owner: symbol, commands: readonly WorkbenchCommand[]): () => void {
    this.owners.set(owner, commands)
    this.publish()
    return () => {
      if (this.owners.get(owner) !== commands) return
      this.owners.delete(owner)
      this.publish()
    }
  }

  execute(id: WorkbenchCommandId): boolean {
    const command = this.commands.get(id)
    if (!command || command.enabled === false) return false
    command.run()
    return true
  }

  captureShortcut(listener: (event: KeyEventLike) => void): () => void {
    return this.dispatcher.captureShortcut(listener)
  }

  isRecordingShortcut(): boolean {
    return this.dispatcher.isRecording()
  }

  clearPendingChord(): void {
    this.dispatcher.clearPending()
  }

  dispatchKey(event: KeyEventLike, context: WhenContext): DispatchOutcome {
    return this.dispatcher.dispatch(event, context)
  }

  private publish(): void {
    this.commands = new Map(
      [...this.owners.values()].flat().map((command) => [command.id, command])
    )
    const changed: WorkbenchCommandId[] = []
    for (const id of new Set([...this.states.keys(), ...this.commands.keys()])) {
      const command = this.commands.get(id)
      const previous = this.states.get(id)
      if (!command) this.states.delete(id)
      else {
        const state: WorkbenchCommandState = {
          id,
          label: command.label,
          checked: command.checked,
          shortcut: command.shortcut,
          enabled: command.enabled !== false
        }
        if (
          previous &&
          previous.label === state.label &&
          previous.checked === state.checked &&
          previous.shortcut === state.shortcut &&
          previous.enabled === state.enabled
        )
          continue
        this.states.set(id, state)
      }
      changed.push(id)
    }
    changed.forEach((id) => this.listeners.get(id)?.forEach((listener) => listener()))
  }
}

// Each renderer window owns its own module instance and command registrations.
export const workbenchCommands = new WorkbenchCommands()
