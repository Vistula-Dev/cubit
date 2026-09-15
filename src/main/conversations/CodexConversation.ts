import { randomUUID } from 'node:crypto'
import {
  conversationTitleFromPrompt,
  conversationTextMax,
  isConversationTurnActive,
  type Conversation,
  type ConversationModelTarget,
  type ConversationMessage,
  type ConversationRecord,
  type ConversationTurnRecord
} from '../../shared/conversations.ts'
import {
  codexConversationMessageSchema,
  emptyResultSchema,
  threadStartSchema,
  turnStartSchema
} from '../providers/protocol.ts'
import { OwnedProcess } from '../providers/OwnedProcess.ts'

export interface CodexConnection {
  process: OwnedProcess
  model?: string
  effort?: string
  modelProvider?: string
}

type ChangeListener = (conversation: Conversation) => Promise<void> | void
type ConversationConnector = (
  signal: AbortSignal,
  target: ConversationModelTarget | null
) => Promise<CodexConnection>

export class CodexConversation {
  readonly id: string
  readonly projectId: string
  private readonly record: ConversationRecord
  private readonly emit: ChangeListener
  private process?: OwnedProcess
  private unsubscribe?: () => void
  private terminal?: Promise<void>
  private resolveTerminal?: () => void
  private ready?: Promise<void>
  private resolveReady?: () => void
  private changeQueue: Promise<void> = Promise.resolve()
  private pendingProcessStop?: Promise<void>
  private startupController?: AbortController
  private outputLimitExceeded = false
  private stopError?: unknown
  private stopping = false

  constructor(
    projectId: string,
    emit: ChangeListener,
    saved?: ConversationRecord,
    initialTarget: ConversationModelTarget | null = null
  ) {
    this.record = saved ?? {
      id: randomUUID(),
      projectId,
      title: 'New Conversation',
      titleIsCustom: false,
      turns: [],
      selectedTurnId: null,
      status: 'idle',
      error: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      provider: { threadId: null, turnId: null },
      target: initialTarget
    }
    this.id = this.record.id
    this.projectId = this.record.projectId
    this.emit = emit
  }

  get active(): boolean {
    return isConversationTurnActive(this.record.turns.at(-1))
  }

  projection(): Conversation {
    return {
      ...this.record,
      turns: this.record.turns.map((turn) => ({
        ...turn,
        messages: turn.messages.map((message) => ({ ...message })),
        prompt: turn.messages.find(({ role }) => role === 'user')?.content ?? '',
        assistantText: turn.messages
          .filter(({ role }) => role === 'assistant')
          .map(({ content }) => content)
          .join('')
      }))
    }
  }

  async send(prompt: string, cwd: string, connect: ConversationConnector): Promise<void> {
    if (this.active) throw new Error('A Conversation Turn is already active.')
    await this.pendingProcessStop
    this.pendingProcessStop = undefined
    const now = new Date().toISOString()
    const turn: ConversationTurnRecord = {
      id: randomUUID(),
      messages: [this.message('user', prompt, now)],
      status: 'starting',
      error: null,
      createdAt: now,
      updatedAt: now
    }
    this.record.turns.push(turn)
    if (this.record.turns.length === 1 && !this.record.titleIsCustom)
      this.record.title = conversationTitleFromPrompt(prompt)
    this.record.selectedTurnId = turn.id
    this.record.status = 'starting'
    this.record.error = null
    this.record.provider.turnId = null
    this.outputLimitExceeded = false
    this.stopError = undefined
    this.touch(now)
    this.stopping = false
    this.terminal = new Promise((resolve) => {
      this.resolveTerminal = resolve
    })
    this.ready = new Promise((resolve) => {
      this.resolveReady = resolve
    })
    const startupController = new AbortController()
    this.startupController = startupController

    try {
      await this.changed()
      const connection = await connect(startupController.signal, this.record.target)
      this.attachProcess(connection.process)
      const policy = {
        cwd,
        sandbox: 'read-only' as const,
        approvalPolicy: 'never' as const,
        serviceName: 'ai_agile',
        ...(connection.model ? { model: connection.model } : {}),
        ...(connection.modelProvider ? { modelProvider: connection.modelProvider } : {})
      }
      const { thread } = await connection.process.request(
        this.record.provider.threadId ? 'thread/resume' : 'thread/start',
        this.record.provider.threadId
          ? { ...policy, threadId: this.record.provider.threadId }
          : policy,
        threadStartSchema,
        15000,
        startupController.signal
      )
      this.record.provider.threadId = thread.id
      await this.changed()
      const started = await connection.process.request(
        'turn/start',
        {
          threadId: thread.id,
          input: [{ type: 'text', text: prompt }],
          ...(connection.model ? { model: connection.model } : {}),
          ...(connection.effort ? { effort: connection.effort } : {})
        },
        turnStartSchema,
        15000,
        startupController.signal
      )
      this.record.provider.turnId = started.turn.id
      await this.changed()
      this.resolveReady?.()
      if (started.turn.status === 'inProgress') {
        if (turn.status === 'starting') {
          turn.status = 'active'
          this.record.status = 'active'
          this.touch()
          await this.changed()
        }
      } else
        await this.finish(
          started.turn.status,
          started.turn.status === 'failed' ? 'Agent Runtime Turn failed.' : null
        )
    } catch (error) {
      this.resolveReady?.()
      await this.finish(
        this.stopError === undefined ? (this.stopping ? 'interrupted' : 'failed') : 'failed',
        this.stopError ?? error
      )
      throw error
    } finally {
      if (this.startupController === startupController) this.startupController = undefined
    }
  }

  async rename(title: string): Promise<void> {
    this.record.title = title
    this.record.titleIsCustom = true
    this.touch()
    await this.changed()
  }

  async selectTarget(target: ConversationModelTarget): Promise<void> {
    if (this.active) throw new Error('Model Target cannot change during an active Turn.')
    if (this.record.target?.providerId !== target.providerId)
      this.record.provider = { threadId: null, turnId: null }
    this.record.target = target
    this.touch()
    await this.changed()
  }

  async stop(error?: unknown): Promise<void> {
    if (!this.active) return
    this.stopError = error
    this.stopping = true
    this.startupController?.abort()
    try {
      if (this.ready) await Promise.race([this.ready, this.terminal])
      if (!this.process || !this.record.provider.threadId || !this.record.provider.turnId) {
        await this.finishStop()
        return
      }
      await this.process.request(
        'turn/interrupt',
        { threadId: this.record.provider.threadId, turnId: this.record.provider.turnId },
        emptyResultSchema,
        5000
      )
      let timer: ReturnType<typeof setTimeout> | undefined
      await Promise.race([
        this.terminal,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, 5000)
        })
      ])
      if (timer) clearTimeout(timer)
      if (this.active) {
        await this.process.stop()
        await this.finishStop()
      }
    } catch {
      await this.process?.stop()
      await this.finishStop()
    }
  }

  processStopped(): Promise<void> {
    if (!this.active) return Promise.resolve()
    this.pendingProcessStop ??= this.finish(this.stopping ? 'interrupted' : 'failed').catch(
      () => {}
    )
    return this.pendingProcessStop
  }

  async flush(): Promise<void> {
    await this.pendingProcessStop
    await this.changeQueue
  }

  private attachProcess(process: OwnedProcess): void {
    if (this.process === process) return
    this.unsubscribe?.()
    this.process = process
    this.unsubscribe = process.onMessage((message) => this.receive(message))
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
    const message = codexConversationMessageSchema.parse(value)
    if (message.params.threadId !== this.record.provider.threadId) return false
    if (message.method === 'item/agentMessage/delta') {
      if (!this.acceptsTurn(message.params.turnId)) return false
      if (this.outputLimitExceeded) return true
      const turn = this.record.turns.at(-1)
      if (turn && this.active) {
        const assistant = turn.messages.find(({ role }) => role === 'assistant')
        if ((assistant?.content.length ?? 0) + message.params.delta.length > conversationTextMax) {
          this.outputLimitExceeded = true
          void this.stop('Assistant output exceeded the maximum length.').catch(() => {})
          return true
        }
        if (assistant) assistant.content += message.params.delta
        else turn.messages.push(this.message('assistant', message.params.delta))
        this.touch()
        void this.changed().catch((error: unknown) => this.persistFailure(error))
      }
      return true
    }
    if (message.method === 'turn/completed') {
      if (!this.acceptsTurn(message.params.turn.id)) return false
      const status = message.params.turn.status
      if (status !== 'inProgress')
        void this.finish(
          this.stopError === undefined ? status : 'failed',
          this.stopError ?? (status === 'failed' ? 'Agent Runtime Turn failed.' : null)
        ).catch(() => {})
      return true
    }
    if (!this.acceptsTurn(message.params.turnId)) return false
    this.process?.decline(message.id)
    return true
  }

  private async finish(
    status: 'completed' | 'interrupted' | 'failed',
    error?: unknown
  ): Promise<void> {
    const turn = this.record.turns.at(-1)
    if (!turn || !this.active) return
    await this.changeQueue
    const message = status === 'failed' ? safeError(error) : null
    turn.status = status
    turn.error = message
    this.record.status = status
    this.record.error = message
    this.stopError = undefined
    this.stopping = false
    this.resolveTerminal?.()
    this.touch()
    await this.changed()
  }

  private finishStop(): Promise<void> {
    return this.finish(this.stopError === undefined ? 'interrupted' : 'failed', this.stopError)
  }

  private persistFailure(error: unknown): void {
    if (this.active) void this.finish('failed', error).catch(() => {})
  }

  private async changed(): Promise<void> {
    const projection = this.projection()
    const change = this.changeQueue.then(() => this.emit(projection))
    this.changeQueue = change.catch(() => undefined)
    await change
  }

  private touch(at = new Date().toISOString()): void {
    this.record.updatedAt = at
    const turn = this.record.turns.at(-1)
    if (turn) turn.updatedAt = at
  }

  private message(
    role: ConversationMessage['role'],
    content: string,
    createdAt = new Date().toISOString()
  ): ConversationMessage {
    return { id: randomUUID(), role, content, createdAt }
  }

  private acceptsTurn(turnId: string): boolean {
    if (!this.active || (this.record.provider.turnId && this.record.provider.turnId !== turnId))
      return false
    this.record.provider.turnId = turnId
    return true
  }
}

function safeError(error: unknown): string {
  return (
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'Conversation Turn failed.'
  ).slice(0, 300)
}
