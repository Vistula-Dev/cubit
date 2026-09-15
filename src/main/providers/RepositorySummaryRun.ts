import type { ProviderId } from '../../shared/providers.ts'
import type { RunEvent, RunStartRequest } from '../../shared/runs.ts'

type SummaryRequest = (signal: AbortSignal) => Promise<string>

export class RepositorySummaryRun {
  private controller = new AbortController()
  private terminal = false
  private selection: RunStartRequest
  private emit: (event: RunEvent) => void
  private requestSummary: SummaryRequest
  private onTerminal: () => void

  constructor(
    selection: RunStartRequest,
    emit: (event: RunEvent) => void,
    requestSummary: SummaryRequest,
    onTerminal: () => void
  ) {
    this.selection = selection
    this.emit = emit
    this.requestSummary = requestSummary
    this.onTerminal = onTerminal
  }

  get id(): string {
    return this.selection.runId
  }

  get provider(): ProviderId {
    return this.selection.provider
  }

  start(): void {
    this.emit({ runId: this.id, type: 'started', message: 'Run started.' })
    void this.execute()
  }

  async cancel(): Promise<void> {
    if (this.terminal) return
    this.controller.abort()
    this.finish({ runId: this.id, type: 'interrupted', message: 'Run cancelled.' })
  }

  dispose(): void {
    this.controller.abort()
  }

  private async execute(): Promise<void> {
    try {
      const output = (await this.requestSummary(this.controller.signal)).trim()
      if (this.controller.signal.aborted) return
      if (!output) throw new Error('The model returned an empty repository summary.')
      this.finish({ runId: this.id, type: 'completed', message: 'Run completed.', output })
    } catch (error) {
      if (this.controller.signal.aborted) return
      this.finish({
        runId: this.id,
        type: 'failed',
        message:
          error instanceof Error && error.message
            ? error.message.slice(0, 300)
            : 'Repository summary failed.'
      })
    }
  }

  private finish(event: RunEvent): void {
    if (this.terminal) return
    this.terminal = true
    this.emit(event)
    this.onTerminal()
  }
}
