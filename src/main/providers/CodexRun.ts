import type { RunEvent, RunStartRequest } from '../../shared/runs.ts'
import {
  codexRunMessageSchema,
  emptyResultSchema,
  threadStartSchema,
  turnStartSchema
} from './protocol.ts'
import { OwnedProcess } from './OwnedProcess.ts'

export class CodexRun {
  private process: OwnedProcess
  private selection: RunStartRequest
  private cwd: string
  private emit: (event: RunEvent) => void
  private onTerminal: () => void
  private threadId: string | undefined
  private turnId: string | undefined
  private terminal = false
  private cancelling = false
  private resolveTerminal!: () => void
  private terminalPromise = new Promise<void>((resolve) => {
    this.resolveTerminal = resolve
  })
  private unsubscribe: () => void

  constructor(
    process: OwnedProcess,
    selection: RunStartRequest,
    cwd: string,
    emit: (event: RunEvent) => void,
    onTerminal: () => void = () => {}
  ) {
    this.process = process
    this.selection = selection
    this.cwd = cwd
    this.emit = emit
    this.onTerminal = onTerminal
    this.unsubscribe = process.onMessage((message) => this.receive(message))
  }

  async start(): Promise<void> {
    const { thread } = await this.process.request(
      'thread/start',
      {
        modelProvider: this.selection.provider,
        model: this.selection.model,
        cwd: this.cwd,
        sandbox: this.selection.sandbox,
        approvalPolicy: this.selection.approvalPolicy,
        serviceName: 'ai_agile'
      },
      threadStartSchema
    )
    this.threadId = thread.id
    const { turn } = await this.process.request(
      'turn/start',
      { threadId: thread.id, input: [{ type: 'text', text: this.selection.prompt }] },
      turnStartSchema
    )
    this.turnId = turn.id
    if (!this.terminal) this.emitEvent('started', 'Run started.')
  }

  get id(): string {
    return this.selection.runId
  }

  async cancel(): Promise<void> {
    if (!this.threadId || !this.turnId || this.terminal) return
    this.cancelling = true
    try {
      await this.process.request(
        'turn/interrupt',
        { threadId: this.threadId, turnId: this.turnId },
        emptyResultSchema,
        5000
      )
      let timer: ReturnType<typeof setTimeout> | undefined
      await Promise.race([
        this.terminalPromise,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, 5000)
        })
      ])
      if (timer) clearTimeout(timer)
      if (!this.terminal) {
        await this.process.stop()
        this.finish('interrupted', 'Run cancelled.')
      }
    } catch {
      await this.process.stop()
      this.finish('interrupted', 'Run cancelled.')
    }
  }

  dispose(): void {
    this.unsubscribe()
  }

  processStopped(): void {
    this.finish(
      this.cancelling ? 'interrupted' : 'failed',
      this.cancelling ? 'Run cancelled.' : 'Run failed.'
    )
  }

  private receive(value: unknown): boolean {
    if (
      typeof value !== 'object' ||
      value === null ||
      !('method' in value) ||
      ![
        'item/agentMessage/delta',
        'turn/completed',
        'item/commandExecution/requestApproval',
        'item/fileChange/requestApproval',
        'item/permissions/requestApproval'
      ].includes(String(value.method))
    )
      return false
    const message = codexRunMessageSchema.parse(value)
    if (message.params.threadId !== this.threadId) return false
    if (message.method === 'item/agentMessage/delta') {
      if (!this.turnId || message.params.turnId === this.turnId)
        this.emitEvent('delta', message.params.delta)
      return true
    }
    if (message.method === 'turn/completed') {
      if (this.turnId && message.params.turn.id !== this.turnId) return false
      const status = message.params.turn.status
      if (status === 'completed') this.finish('completed', 'Run completed.')
      else if (status === 'interrupted') this.finish('interrupted', 'Run cancelled.')
      else if (status === 'failed') this.finish('failed', 'Run failed.')
      return true
    }
    if (this.turnId && message.params.turnId !== this.turnId) return false
    this.process.decline(message.id)
    return true
  }

  private emitEvent(type: RunEvent['type'], message: string): void {
    this.emit({ runId: this.selection.runId, type, message } as RunEvent)
  }

  private finish(type: 'completed' | 'interrupted' | 'failed', message: string): void {
    if (this.terminal) return
    this.terminal = true
    this.resolveTerminal()
    this.emitEvent(type, message)
    this.dispose()
    this.onTerminal()
  }
}
