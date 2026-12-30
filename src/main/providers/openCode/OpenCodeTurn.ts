import { UserFacingError, reportUnexpectedError, userMessage } from '../../UserFacingError.ts'
import { areAllowedFiles, isInsideWorkspace } from '../../repository/isInsideWorkspace.ts'
import type { AcpClient } from '../acp/AcpClient.ts'
import { acpPermissionOutcome } from '../acp/acpPermissionOutcome.ts'
import { extractJsonText } from '../acp/acpPrompt.ts'
import type { RuntimeSandbox } from '../AgentRuntimeProcess.ts'
import type {
  EmittedRuntimeMessage,
  FinishedTurnStatus,
  TurnNotification
} from '../runtimeMessages.ts'
import {
  commandActions,
  mergeTool,
  readFilePaths,
  toolFilePaths,
  toolItem,
  toolKind,
  type OpenCodeTool,
  type OpenCodeToolKind
} from './openCodeItems.ts'
import {
  acpChunkSchema,
  acpPromptResultSchema,
  acpToolCallSchema,
  type AcpChunk,
  type AcpPermissionRequest,
  type AcpToolCall
} from './openCodeProtocol.ts'

export interface OpenCodeTurnOptions {
  client: AcpClient
  sessionId: string
  turnId: string
  cwd: string
  sandbox: RuntimeSandbox
  readableFiles?: readonly string[]
  prompt: object[]
  structuredOutput: boolean
  /** Returns whether a listener handled the message, mirroring the Codex app-server contract. */
  emit: (message: EmittedRuntimeMessage) => boolean
}

interface PendingPermission {
  rpcId: number | string
  options: AcpPermissionRequest['options']
  toolCallId: string
}

interface OpenText {
  itemId: string
  type: 'agentMessage' | 'reasoning'
  text: string
}

// A Turn is bounded by the caller's own timeouts; this only keeps the request from expiring.
const promptTimeoutMs = 24 * 60 * 60 * 1000
const interruptTimeoutMs = 5000
const failureMax = 300

const approvalMethods = {
  command: 'item/commandExecution/requestApproval',
  fileChange: 'item/fileChange/requestApproval',
  other: 'item/permissions/requestApproval'
} as const satisfies Record<OpenCodeToolKind, string>

/** One OpenCode `session/prompt`, translated into Codex app-server Turn notifications. */
export class OpenCodeTurn {
  readonly id: string
  private readonly options: OpenCodeTurnOptions
  private readonly tools = new Map<string, OpenCodeTool>()
  private readonly started = new Set<string>()
  private readonly declined = new Set<string>()
  private readonly permissions = new Map<string, PendingPermission>()
  /** The message or thought that is being streamed. */
  private open?: OpenText
  private lastReply = ''
  private permissionSequence = 0
  private interruptRequested = false
  private interruptTimer?: ReturnType<typeof setTimeout>
  private finished = false

  constructor(options: OpenCodeTurnOptions) {
    this.id = options.turnId
    this.options = options
    void this.run()
  }

  get active(): boolean {
    return !this.finished
  }

  interrupt(): void {
    if (this.finished || this.interruptRequested) return
    this.interruptRequested = true
    for (const id of [...this.permissions.keys()]) this.respond(id, false)
    this.options.client.notify('session/cancel', { sessionId: this.options.sessionId })
    this.interruptTimer = setTimeout(() => this.finish('interrupted'), interruptTimeoutMs)
  }

  /** Ends the Turn when its process goes away. */
  stop(): void {
    this.interruptRequested = true
    this.finish('interrupted')
  }

  /** Answers a permission request this Turn emitted; returns false if the id is not ours. */
  respond(id: string, allow: boolean): boolean {
    const pending = this.permissions.get(id)
    if (!pending) return false
    this.permissions.delete(id)
    this.answer(pending, allow)
    return true
  }

  /** Handles one `session/update` for this Turn's session. */
  update(update: unknown): void {
    if (this.finished) return
    try {
      const chunk = acpChunkSchema.safeParse(update)
      if (chunk.success) return this.receiveChunk(chunk.data)
      const tool = acpToolCallSchema.safeParse(update)
      if (tool.success) return this.receiveTool(tool.data)
    } catch (error) {
      // Listener failures must not be mistaken for invalid provider output.
      reportUnexpectedError(error)
    }
  }

  /** Handles one `session/request_permission` for this Turn's session. */
  requestPermission(rpcId: number | string, { toolCall, options }: AcpPermissionRequest): void {
    const pending: PendingPermission = { rpcId, options, toolCallId: toolCall.toolCallId }
    const tool = mergeTool(this.tools.get(toolCall.toolCallId), {
      sessionUpdate: 'tool_call_update',
      ...toolCall
    })
    this.tools.set(tool.id, tool)
    if (this.finished || this.interruptRequested || this.violatesSandbox(tool))
      return this.answer(pending, false)
    if (areAllowedFiles(this.options.cwd, readFilePaths(tool), this.options.readableFiles ?? []))
      return this.answer(pending, true)
    // Cubit judges a file change by the paths of the announced tool.
    this.start(tool)
    const id = `opencode:${this.id}:${++this.permissionSequence}`
    this.permissions.set(id, pending)
    const { description } = tool.input
    const kind = toolKind(tool)
    const handled = this.notify({
      method: approvalMethods[kind],
      id,
      params: {
        itemId: tool.id,
        ...(typeof description === 'string' && description
          ? { reason: description.slice(0, 10_000) }
          : {}),
        ...(kind === 'command'
          ? { cwd: this.options.cwd, commandActions: commandActions(tool) }
          : {})
      }
    })
    if (!handled) this.respond(id, false)
  }

  private async run(): Promise<void> {
    const { client, sessionId, prompt } = this.options
    try {
      const { stopReason } = await client.request(
        'session/prompt',
        { sessionId, prompt },
        acpPromptResultSchema,
        promptTimeoutMs
      )
      if (this.interruptRequested || stopReason === 'cancelled') return this.finish('interrupted')
      if (stopReason === 'refusal') throw new UserFacingError('The model refused this request.')
      this.finish('completed')
    } catch (error) {
      if (this.interruptRequested) this.finish('interrupted')
      else this.finish('failed', userMessage(error, 'OpenCode could not complete the Turn.'))
    }
  }

  /** Mirrors the Codex sandboxes: read-only never writes, workspace-write only inside cwd. */
  private violatesSandbox(tool: OpenCodeTool): boolean {
    const { cwd, sandbox } = this.options
    return (
      toolKind(tool) === 'fileChange' &&
      (sandbox === 'read-only' || toolFilePaths(tool).some((path) => !isInsideWorkspace(cwd, path)))
    )
  }

  private answer({ rpcId, options, toolCallId }: PendingPermission, allow: boolean): void {
    if (!allow) this.declined.add(toolCallId)
    this.options.client.respondResult(rpcId, acpPermissionOutcome(options, allow))
  }

  private notify(message: TurnNotification): boolean {
    return this.options.emit({
      ...message,
      params: { threadId: this.options.sessionId, turnId: this.id, ...message.params }
    } as EmittedRuntimeMessage)
  }

  private receiveChunk({ sessionUpdate, messageId, content }: AcpChunk): void {
    if (content.type !== 'text' || !content.text) return
    const type = sessionUpdate === 'agent_message_chunk' ? 'agentMessage' : 'reasoning'
    const itemId = `${this.id}:${messageId ?? type}`
    if (this.open?.itemId !== itemId) {
      this.flush()
      this.open = { itemId, type, text: '' }
    }
    this.open.text += content.text
    const delta = { itemId, delta: content.text }
    if (type === 'agentMessage') this.notify({ method: 'item/agentMessage/delta', params: delta })
    else
      this.notify({
        method: 'item/reasoning/summaryTextDelta',
        params: { ...delta, summaryIndex: 0 }
      })
  }

  /** Completes the message or thought that was being streamed. */
  private flush(): void {
    const open = this.open
    this.open = undefined
    if (!open?.text) return
    const { itemId: id, type, text } = open
    if (type === 'agentMessage') this.lastReply = text
    this.notify({
      method: 'item/completed',
      params: { item: type === 'agentMessage' ? { id, type, text } : { id, type, summary: [text] } }
    })
  }

  private receiveTool(update: AcpToolCall): void {
    this.flush()
    const tool = mergeTool(this.tools.get(update.toolCallId), update)
    this.tools.set(tool.id, tool)
    if (!update.status || update.status === 'pending') return
    this.start(tool)
    if (update.status === 'in_progress') return
    const status = this.declined.has(tool.id) ? 'declined' : update.status
    this.notify({
      method: 'item/completed',
      params: { item: toolItem(tool, this.options.cwd, status) }
    })
  }

  /** Reports a tool the first time it is seen at work. */
  private start(tool: OpenCodeTool): void {
    if (this.started.has(tool.id)) return
    this.started.add(tool.id)
    this.notify({
      method: 'item/started',
      params: { item: toolItem(tool, this.options.cwd, 'inProgress') }
    })
  }

  private finish(status: FinishedTurnStatus, failure?: string): void {
    if (this.finished) return
    this.flush()
    this.finished = true
    clearTimeout(this.interruptTimer)
    for (const pending of this.permissions.values()) this.answer(pending, false)
    this.permissions.clear()
    if (status === 'completed' && this.options.structuredOutput)
      this.notify({
        method: 'item/completed',
        params: {
          item: {
            id: `${this.id}:structured-output`,
            type: 'agentMessage',
            text: extractJsonText(this.lastReply)
          }
        }
      })
    const message = failure?.slice(0, failureMax)
    this.options.emit({
      method: 'turn/completed',
      params: {
        threadId: this.options.sessionId,
        turn: { id: this.id, status, error: message ? { message } : null }
      }
    })
  }
}
