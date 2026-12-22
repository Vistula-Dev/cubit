import type {
  WorkbenchCommand,
  WorkbenchCommandId,
  WorkbenchCommandState
} from '../../models/workbenchCommandDefinitions.ts'

export class WorkbenchCommands {
  private owners = new Map<symbol, readonly WorkbenchCommand[]>()
  private listeners = new Map<WorkbenchCommandId, Set<() => void>>()
  private commands = new Map<WorkbenchCommandId, WorkbenchCommand>()
  private states = new Map<WorkbenchCommandId, WorkbenchCommandState>()

  getSnapshot = (id: WorkbenchCommandId): WorkbenchCommandState | undefined => this.states.get(id)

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
