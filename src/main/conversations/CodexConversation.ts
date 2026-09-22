import { randomUUID } from 'node:crypto'
import {
  conversationTitleFromPrompt,
  conversationTextMax,
  isConversationTurnActive,
  type ConversationActivity,
  type Conversation,
  type ConversationModelTarget,
  type ConversationMessage,
  type ConversationRecord,
  type ConversationSkill,
  type ConversationTurnRecord
} from '../../shared/conversations.ts'
import {
  codexActivityItemSchema,
  codexConversationMessageSchema,
  emptyResultSchema,
  threadStartSchema,
  turnStartSchema,
  type CodexActivityItem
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
        activities: turn.activities.map((activity) => ({ ...activity })),
        prompt: turn.messages.find(({ role }) => role === 'user')?.content ?? '',
        assistantText: turn.messages
          .filter(({ role }) => role === 'assistant')
          .map(({ content }) => content)
          .join('')
      }))
    }
  }

  async send(
    prompt: string,
    cwd: string,
    connect: ConversationConnector,
    skill?: ConversationSkill & { path: string }
  ): Promise<void> {
    if (this.active) throw new Error('A Conversation Turn is already active.')
    await this.pendingProcessStop
    this.pendingProcessStop = undefined
    const now = new Date().toISOString()
    const turn: ConversationTurnRecord = {
      id: randomUUID(),
      messages: [this.message('user', prompt, now)],
      activities: [],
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
      const { connection, threadId } = await (async () => {
        for (let attempt = 0; ; attempt++) {
          try {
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
            return { connection, threadId: thread.id }
          } catch (error) {
            await this.pendingProcessStop
            if (attempt > 0 || !this.active || startupController.signal.aborted) throw error
          }
        }
      })()
      const started = await connection.process.request(
        'turn/start',
        {
          threadId,
          input: [
            ...(skill ? [{ type: 'skill' as const, name: skill.name, path: skill.path }] : []),
            { type: 'text', text: prompt }
          ],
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
    this.pendingProcessStop ??= this.finish('interrupted').catch(() => {})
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
        'item/started',
        'item/completed',
        'item/commandExecution/outputDelta',
        'item/mcpToolCall/progress',
        'item/reasoning/summaryTextDelta',
        'error',
        'turn/completed',
        'item/commandExecution/requestApproval',
        'item/fileChange/requestApproval',
        'item/permissions/requestApproval',
        'item/tool/requestUserInput'
      ].includes(String(value.method))
    )
      return false
    if (
      (value.method === 'item/started' || value.method === 'item/completed') &&
      (!('params' in value) ||
        typeof value.params !== 'object' ||
        value.params === null ||
        !('item' in value.params) ||
        typeof value.params.item !== 'object' ||
        value.params.item === null ||
        !codexActivityItemSchema.safeParse(value.params.item).success)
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
    if ('id' in message && message.params.turnId !== this.record.provider.turnId) {
      this.process?.decline(message.id)
      return true
    }
    if (!this.acceptsTurn(message.params.turnId)) return false
    if (message.method === 'item/started' || message.method === 'item/completed') {
      this.recordActivityItem(message.params.item, message.method === 'item/completed')
      return true
    }
    if (message.method === 'item/commandExecution/outputDelta') {
      this.appendActivity(message.params.itemId, message.params.delta, 'command', 'Command output')
      return true
    }
    if (message.method === 'item/mcpToolCall/progress') {
      this.appendActivity(message.params.itemId, message.params.message, 'tool', 'Tool progress')
      return true
    }
    if (message.method === 'item/reasoning/summaryTextDelta') {
      this.appendActivity(
        message.params.itemId,
        message.params.delta,
        'reasoning',
        'Reasoning summary'
      )
      return true
    }
    if (message.method === 'error') {
      this.addActivity(
        null,
        'failure',
        message.params.willRetry ? 'inProgress' : 'failed',
        message.params.willRetry ? 'Runtime retry' : 'Runtime failure',
        message.params.error.message
      )
      return true
    }
    if (!('id' in message)) return false
    const userInput = message.method === 'item/tool/requestUserInput'
    this.addActivity(
      String(message.id),
      userInput ? 'userInput' : 'permission',
      'declined',
      userInput ? 'User input requested' : 'Permission requested',
      message.params.reason ?? stringifyDetail(message.params.questions)
    )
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

  private recordActivityItem(item: CodexActivityItem, completed: boolean): void {
    if (item.type === 'commandExecution')
      this.upsertActivity(
        item.id,
        'command',
        item.status,
        item.command,
        item.aggregatedOutput ?? ''
      )
    else if (item.type === 'fileChange')
      this.upsertActivity(
        item.id,
        'fileChange',
        item.status,
        'File change',
        item.changes
          .map(({ path, kind, diff }) => `${path} (${kind})${diff ? `\n${diff}` : ''}`)
          .join('\n')
      )
    else if (item.type === 'reasoning')
      this.upsertActivity(
        item.id,
        'reasoning',
        completed ? 'completed' : 'inProgress',
        'Reasoning summary',
        item.summary.join('\n')
      )
    else
      this.upsertActivity(
        item.id,
        'tool',
        item.status,
        item.type === 'mcpToolCall' ? `${item.server}: ${item.tool}` : item.tool,
        item.type === 'mcpToolCall'
          ? (item.error?.message ?? stringifyDetail(item.result ?? item.arguments))
          : stringifyDetail(item.contentItems ?? item.arguments)
      )
  }

  private appendActivity(
    providerItemId: string,
    detail: string,
    type: 'command' | 'tool' | 'reasoning',
    title: string
  ): void {
    const turn = this.record.turns.at(-1)
    const activity = turn?.activities.find((item) => item.providerItemId === providerItemId)
    if (activity) {
      activity.detail = `${activity.detail}${detail}`.slice(0, conversationTextMax)
      activity.updatedAt = new Date().toISOString()
    } else this.upsertActivity(providerItemId, type, 'inProgress', title, detail)
    this.touch()
    void this.changed().catch((error: unknown) => this.persistFailure(error))
  }

  private upsertActivity(
    providerItemId: string,
    type: ConversationActivity['type'],
    status: ConversationActivity['status'],
    title: string,
    detail: string
  ): void {
    const turn = this.record.turns.at(-1)
    if (!turn) return
    const existing = turn.activities.find((activity) => activity.providerItemId === providerItemId)
    const now = new Date().toISOString()
    if (existing)
      Object.assign(existing, {
        type,
        status,
        title,
        detail: detail.slice(0, conversationTextMax),
        updatedAt: now
      })
    else
      turn.activities.push({
        id: randomUUID(),
        providerItemId,
        type,
        status,
        title,
        detail: detail.slice(0, conversationTextMax),
        createdAt: now,
        updatedAt: now
      })
    this.touch(now)
    void this.changed().catch((error: unknown) => this.persistFailure(error))
  }

  private addActivity(
    providerItemId: string | null,
    type: ConversationActivity['type'],
    status: ConversationActivity['status'],
    title: string,
    detail: string
  ): void {
    const turn = this.record.turns.at(-1)
    if (!turn) return
    const now = new Date().toISOString()
    turn.activities.push({
      id: randomUUID(),
      providerItemId,
      type,
      status,
      title,
      detail: detail.slice(0, conversationTextMax),
      createdAt: now,
      updatedAt: now
    })
    this.touch(now)
    void this.changed().catch((error: unknown) => this.persistFailure(error))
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

function stringifyDetail(value: unknown): string {
  if (value === undefined) return ''
  try {
    return JSON.stringify(value, null, 2).slice(0, conversationTextMax)
  } catch {
    return ''
  }
}
