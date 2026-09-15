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
  private thinking: boolean | null
  private finalOutput = ''
  private agentMessageDeltas = new Map<string, string>()

  constructor(
    process: OwnedProcess,
    selection: RunStartRequest,
    emit: (event: RunEvent) => void,
    onTerminal: () => void = () => {},
    thinking: boolean | null = null
  ) {
    this.process = process
    this.selection = selection
    this.emit = emit
    this.onTerminal = onTerminal
    this.thinking = thinking
    this.unsubscribe = process.onMessage((message) => this.receive(message))
  }

  async start(): Promise<void> {
    const { thread } = await this.process.request(
      'thread/start',
      {
        modelProvider:
          this.selection.provider === 'ollama' ? 'ollama-launch' : this.selection.provider,
        model: this.selection.model,
        cwd: this.selection.cwd,
        sandbox: this.selection.sandbox,
        approvalPolicy: this.selection.approvalPolicy,
        serviceName: 'ai_agile',
        ...(this.thinking === false ? { config: { model_reasoning_effort: 'none' } } : {})
      },
      threadStartSchema
    )
    this.threadId = thread.id
    const { turn } = await this.process.request(
      'turn/start',
      {
        threadId: thread.id,
        input: [
          {
            type: 'text',
            text: `The current working directory is the project repository. Inspect relevant files there before responding.\n\nTask:\n${this.selection.prompt}`
          }
        ]
      },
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
        'item/completed',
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
        this.agentMessageDeltas.set(
          message.params.itemId,
          `${this.agentMessageDeltas.get(message.params.itemId) ?? ''}${message.params.delta}`
        )
      return true
    }
    if (message.method === 'item/completed') {
      if (!this.turnId || message.params.turnId === this.turnId) {
        const { item } = message.params
        if (item.type === 'agentMessage') {
          if (item.phase === 'commentary') this.agentMessageDeltas.delete(item.id)
          else if (item.phase === undefined || item.phase === null || item.phase === 'final_answer')
            this.finalOutput = item.text || this.agentMessageDeltas.get(item.id) || this.finalOutput
        }
      }
      return true
    }
    if (message.method === 'turn/completed') {
      if (this.turnId && message.params.turn.id !== this.turnId) return false
      const status = message.params.turn.status
      if (status === 'completed') {
        this.finalOutput ||= Array.from(this.agentMessageDeltas.values()).at(-1) ?? ''
        this.finish(
          this.finalOutput ? 'completed' : 'failed',
          this.finalOutput ? 'Run completed.' : 'The model did not produce a final response.'
        )
      } else if (status === 'interrupted') this.finish('interrupted', 'Run cancelled.')
      else if (status === 'failed') {
        const error = message.params.turn.error
        this.finish('failed', this.failureMessage(error))
      }
      return true
    }
    if (this.turnId && message.params.turnId !== this.turnId) return false
    this.process.decline(message.id)
    return true
  }

  private emitEvent(type: RunEvent['type'], message: string): void {
    this.emit({ runId: this.selection.runId, type, message } as RunEvent)
  }

  private failureMessage(error: unknown): string {
    const message =
      typeof error === 'string'
        ? error
        : typeof error === 'object' && error !== null && 'message' in error
          ? error.message
          : undefined
    return typeof message === 'string' && message.trim()
      ? message.trim().slice(0, 300)
      : 'Run failed.'
  }

  private finish(type: 'completed' | 'interrupted' | 'failed', message: string): void {
    if (this.terminal) return
    this.terminal = true
    this.resolveTerminal()
    if (type === 'completed')
      this.emit({
        runId: this.selection.runId,
        type,
        message: 'Run completed.',
        output: this.finalOutput
      })
    else this.emitEvent(type, message)
    this.dispose()
    this.onTerminal()
  }
}
