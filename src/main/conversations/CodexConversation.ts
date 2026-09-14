import { randomUUID } from 'node:crypto'
import {
  isConversationTurnActive,
  type Conversation,
  type ConversationTurn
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
}

export class CodexConversation {
  readonly id = randomUUID()
  readonly projectId: string
  private readonly turns: ConversationTurn[] = []
  private readonly emit: (conversation: Conversation) => void
  private process?: OwnedProcess
  private unsubscribe?: () => void
  private providerThreadId?: string
  private providerTurnId?: string
  private terminal?: Promise<void>
  private resolveTerminal?: () => void
  private ready?: Promise<void>
  private resolveReady?: () => void
  private stopping = false

  constructor(projectId: string, emit: (conversation: Conversation) => void) {
    this.projectId = projectId
    this.emit = emit
  }

  get active(): boolean {
    return isConversationTurnActive(this.turns.at(-1))
  }

  projection(): Conversation {
    return {
      id: this.id,
      projectId: this.projectId,
      turns: this.turns.map((turn) => ({ ...turn }))
    }
  }

  async send(prompt: string, cwd: string, connect: () => Promise<CodexConnection>): Promise<void> {
    if (this.active) throw new Error('A Conversation Turn is already active.')
    const turn: ConversationTurn = {
      id: randomUUID(),
      prompt,
      assistantText: '',
      status: 'starting'
    }
    this.turns.push(turn)
    this.providerTurnId = undefined
    this.stopping = false
    this.terminal = new Promise((resolve) => {
      this.resolveTerminal = resolve
    })
    this.ready = new Promise((resolve) => {
      this.resolveReady = resolve
    })
    this.changed()

    try {
      const connection = await connect()
      this.attachProcess(connection.process)
      const policy = {
        cwd,
        sandbox: 'read-only' as const,
        approvalPolicy: 'never' as const,
        serviceName: 'ai_agile',
        ...(connection.model ? { model: connection.model } : {})
      }
      const { thread } = await connection.process.request(
        this.providerThreadId ? 'thread/resume' : 'thread/start',
        this.providerThreadId ? { ...policy, threadId: this.providerThreadId } : policy,
        threadStartSchema
      )
      this.providerThreadId = thread.id
      const started = await connection.process.request(
        'turn/start',
        { threadId: thread.id, input: [{ type: 'text', text: prompt }] },
        turnStartSchema
      )
      if (this.providerTurnId && this.providerTurnId !== started.turn.id)
        throw new Error('Provider Turn identity changed during startup.')
      this.providerTurnId = started.turn.id
      this.resolveReady?.()
      if (turn.status === 'starting') {
        turn.status = 'active'
        this.changed()
      }
    } catch (error) {
      this.resolveReady?.()
      this.finish(this.stopping ? 'interrupted' : 'failed')
      throw error
    }
  }

  async stop(): Promise<void> {
    if (!this.active) return
    this.stopping = true
    try {
      await Promise.race([this.ready, this.terminal])
      if (!this.process || !this.providerThreadId || !this.providerTurnId || !this.active) return
      await this.process.request(
        'turn/interrupt',
        { threadId: this.providerThreadId, turnId: this.providerTurnId },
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
        this.finish('interrupted')
      }
    } catch {
      await this.process?.stop()
      this.finish('interrupted')
    }
  }

  processStopped(): void {
    if (this.active) this.finish(this.stopping ? 'interrupted' : 'failed')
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
    if (message.params.threadId !== this.providerThreadId) return false
    if (message.method === 'item/agentMessage/delta') {
      if (!this.acceptsTurn(message.params.turnId)) return false
      const turn = this.turns.at(-1)
      if (turn && this.active) {
        turn.assistantText += message.params.delta
        this.changed()
      }
      return true
    }
    if (message.method === 'turn/completed') {
      if (!this.acceptsTurn(message.params.turn.id)) return false
      const status = message.params.turn.status
      if (status !== 'inProgress') this.finish(status)
      return true
    }
    if (!this.acceptsTurn(message.params.turnId)) return false
    this.process?.decline(message.id)
    return true
  }

  private finish(status: 'completed' | 'interrupted' | 'failed'): void {
    const turn = this.turns.at(-1)
    if (!turn || !this.active) return
    turn.status = status
    this.stopping = false
    this.resolveTerminal?.()
    this.changed()
  }

  private changed(): void {
    this.emit(this.projection())
  }

  private acceptsTurn(turnId: string): boolean {
    if (!this.active || (this.providerTurnId && this.providerTurnId !== turnId)) return false
    this.providerTurnId = turnId
    return true
  }
}
