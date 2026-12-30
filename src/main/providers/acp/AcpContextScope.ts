import type { ContextMeasurements } from '../ContextMeasurements.ts'
import { parseAcpCompactionCommand, trackAcpContext } from './acpContext.ts'

/**
 * Gates incoming ACP context updates to Cubit-owned sessions.
 *
 * Commands announced during an in-flight `session/new` are buffered privately until the new
 * session id is confirmed, so foreign or `probe()` sessions never touch `ContextMeasurements`.
 */
export class AcpContextScope {
  private readonly contexts: ContextMeasurements
  private readonly opening = new Set<string>()
  private readonly bufferedCommands = new Map<string, boolean>()
  private pendingNew = 0

  constructor(contexts: ContextMeasurements) {
    this.contexts = contexts
  }

  beginNew(): void {
    this.pendingNew++
  }

  commitNew(sessionId: string, model: string | undefined): void {
    const command = this.bufferedCommands.get(sessionId)
    this.bufferedCommands.delete(sessionId)
    this.contexts.close(sessionId)
    if (command !== undefined) this.contexts.report(sessionId, { compactionCommand: command })
    this.contexts.open(sessionId, model)
  }

  endNew(): void {
    this.pendingNew = Math.max(0, this.pendingNew - 1)
    if (this.pendingNew === 0) this.bufferedCommands.clear()
  }

  beginResume(sessionId: string): void {
    this.contexts.close(sessionId)
    this.opening.add(sessionId)
  }

  commitResume(requestedId: string, resolvedId: string, model: string | undefined): void {
    if (resolvedId !== requestedId) this.contexts.close(requestedId)
    // Drop any usage replayed during resume/load while preserving freshly announced commands.
    this.contexts.open(resolvedId, model)
  }

  endResume(requestedId: string, committed: boolean): void {
    this.opening.delete(requestedId)
    if (!committed) this.contexts.close(requestedId)
  }

  trackUpdate(sessionId: string, update: unknown, isOwned: boolean): void {
    if (isOwned || this.opening.has(sessionId)) {
      trackAcpContext(this.contexts, sessionId, update)
      return
    }
    if (this.pendingNew > 0) {
      const command = parseAcpCompactionCommand(update)
      if (command !== undefined) this.bufferedCommands.set(sessionId, command)
    }
  }

  clear(): void {
    this.opening.clear()
    this.bufferedCommands.clear()
    this.pendingNew = 0
    this.contexts.clear()
  }
}
