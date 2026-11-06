import type { WorkbenchCommand, WorkbenchCommandId } from './workbenchCommandDefinitions.ts'

export class WorkbenchCommands {
  private owners = new Map<symbol, readonly WorkbenchCommand[]>()
  private listeners = new Set<() => void>()
  private snapshot: ReadonlyMap<WorkbenchCommandId, WorkbenchCommand> = new Map()

  getSnapshot = (): ReadonlyMap<WorkbenchCommandId, WorkbenchCommand> => this.snapshot

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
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
    const command = this.snapshot.get(id)
    if (!command || command.enabled === false) return false
    command.run()
    return true
  }

  private publish(): void {
    this.snapshot = new Map(
      [...this.owners.values()].flat().map((command) => [command.id, command])
    )
    this.listeners.forEach((listener) => listener())
  }
}

// Each renderer window owns its own module instance and command registrations.
export const workbenchCommands = new WorkbenchCommands()
