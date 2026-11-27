import type { OwnedProcess } from '../OwnedProcess.ts'
import { isInside } from '../claudeCode/claudeCodeItems.ts'
import type { ClaudeSandbox } from '../claudeCode/ClaudeCodeTurn.ts'
import { commandActions, mergeTool, toolFilePath, toolItem, toolKind } from './openCodeItems.ts'
import type { OpenCodeTool } from './openCodeItems.ts'
import {
  acpChunkSchema,
  acpPromptResultSchema,
  acpToolCallSchema,
  type AcpPermissionRequest
} from './openCodeProtocol.ts'

type TurnStatus = 'completed' | 'interrupted' | 'failed'

export interface OpenCodeTurnOptions {
  process: OwnedProcess
  sessionId: string
  turnId: string
  cwd: string
  sandbox: ClaudeSandbox
  prompt: object[]
  structuredOutput: boolean
  // Returns whether a listener handled the message, mirroring the Codex app-server contract.
  emit: (message: object) => boolean
}

interface PendingPermission {
  rpcId: number | string
  options: AcpPermissionRequest['params']['options']
  toolCallId: string
}

interface OpenText {
  itemId: string
  type: 'agentMessage' | 'reasoning'
  text: string
}

// A Turn is bounded by the caller's own timeouts; this only keeps the request from expiring.
const promptTimeoutMs = 24 * 60 * 60 * 1000
const failureMax = 300

/** Extracts the JSON value from a reply that may wrap it in prose or a code fence. */
export function structuredText(reply: string): string {
  const fenced = reply.match(/```(?:json)?\s*\n([\s\S]*?)\n?```/)?.[1]
  const body = (fenced ?? reply).trim()
  const start = body.search(/[{[]/)
  const end = Math.max(body.lastIndexOf('}'), body.lastIndexOf(']'))
  return start >= 0 && end > start ? body.slice(start, end + 1) : body
}

/** One OpenCode `session/prompt`, translated into Codex app-server Turn notifications. */
export class OpenCodeTurn {
  readonly id: string
  private readonly options: OpenCodeTurnOptions
  private readonly tools = new Map<string, OpenCodeTool>()
  private readonly started = new Set<string>()
  private readonly declined = new Set<string>()
  private readonly permissions = new Map<string, PendingPermission>()
  private open?: OpenText
  private lastReply = ''
  private permissionSequence = 0
  private interruptRequested = false
  private interruptTimer?: ReturnType<typeof setTimeout>
  private finished = false

  constructor(options: OpenCodeTurnOptions) {
    this.id = options.turnId
    this.options = options
    options.process
      .request(
        'session/prompt',
        { sessionId: options.sessionId, prompt: options.prompt },
        acpPromptResultSchema,
        promptTimeoutMs
      )
      .then(
        ({ stopReason }) =>
          this.finish(
            this.interruptRequested || stopReason === 'cancelled'
              ? 'interrupted'
              : stopReason === 'refusal'
                ? 'failed'
                : 'completed',
            stopReason === 'refusal' && !this.interruptRequested
              ? 'The model refused this request.'
              : undefined
          ),
        (error: unknown) =>
          this.finish(
            this.interruptRequested ? 'interrupted' : 'failed',
            this.interruptRequested
              ? undefined
              : error instanceof Error && error.message.startsWith('Provider')
                ? error.message
                : 'OpenCode could not complete the Turn.'
          )
      )
  }

  get active(): boolean {
    return !this.finished
  }

  interrupt(): void {
    if (this.finished || this.interruptRequested) return
    this.interruptRequested = true
    for (const id of [...this.permissions.keys()]) this.respond(id, false)
    try {
      this.options.process.send({
        method: 'session/cancel',
        params: { sessionId: this.options.sessionId }
      })
    } catch {
      /* The process already exited; its exit finishes the Turn. */
    }
    this.interruptTimer = setTimeout(() => this.finish('interrupted'), 5000)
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

  private answer(pending: PendingPermission, allow: boolean): void {
    if (!allow) this.declined.add(pending.toolCallId)
    const option = pending.options.find(
      ({ kind }) => kind === (allow ? 'allow_once' : 'reject_once')
    )
    try {
      this.options.process.send({
        id: pending.rpcId,
        result: {
          outcome: option
            ? { outcome: 'selected', optionId: option.optionId }
            : { outcome: 'cancelled' }
        }
      })
    } catch {
      /* The process already exited; its exit finishes the Turn. */
    }
  }

  private ids(): { threadId: string; turnId: string } {
    return { threadId: this.options.sessionId, turnId: this.id }
  }

  private notify(method: string, params: object): boolean {
    return this.options.emit({ method, params: { ...this.ids(), ...params } })
  }

  /** Handles one `session/update` for this Turn's session. */
  update(update: unknown): void {
    if (this.finished) return
    try {
      const chunk = acpChunkSchema.safeParse(update)
      if (chunk.success) return this.chunk(chunk.data)
      const tool = acpToolCallSchema.safeParse(update)
      if (tool.success) return this.tool(tool.data)
    } catch {
      // Listener failures must not be mistaken for invalid provider output.
    }
  }

  private chunk({
    sessionUpdate,
    messageId,
    content
  }: ReturnType<typeof acpChunkSchema.parse>): void {
    if (content.type !== 'text' || !content.text) return
    const type = sessionUpdate === 'agent_message_chunk' ? 'agentMessage' : 'reasoning'
    const itemId = `${this.id}:${messageId ?? type}`
    if (this.open?.itemId !== itemId) {
      this.flush()
      this.open = { itemId, type, text: '' }
    }
    this.open.text += content.text
    if (type === 'agentMessage')
      this.notify('item/agentMessage/delta', { itemId, delta: content.text })
    else
      this.notify('item/reasoning/summaryTextDelta', {
        itemId,
        delta: content.text,
        summaryIndex: 0
      })
  }

  private flush(): void {
    const open = this.open
    this.open = undefined
    if (!open?.text) return
    if (open.type === 'agentMessage') this.lastReply = open.text
    this.notify('item/completed', {
      item:
        open.type === 'agentMessage'
          ? { id: open.itemId, type: 'agentMessage', text: open.text }
          : { id: open.itemId, type: 'reasoning', summary: [open.text] }
    })
  }

  private tool(update: ReturnType<typeof acpToolCallSchema.parse>): void {
    this.flush()
    const tool = mergeTool(this.tools.get(update.toolCallId), update)
    this.tools.set(tool.id, tool)
    if (update.status === 'in_progress') this.start(tool)
    if (update.status !== 'completed' && update.status !== 'failed') return
    this.start(tool)
    const status = this.declined.has(tool.id) ? 'declined' : update.status
    this.notify('item/completed', { item: toolItem(tool, this.options.cwd, status) })
  }

  private start(tool: OpenCodeTool): void {
    if (this.started.has(tool.id)) return
    this.started.add(tool.id)
    this.notify('item/started', { item: toolItem(tool, this.options.cwd, 'inProgress') })
  }

  /** Handles one `session/request_permission` for this Turn's session. */
  permission(request: AcpPermissionRequest): void {
    const { toolCall, options } = request.params
    const pending: PendingPermission = {
      rpcId: request.id,
      options,
      toolCallId: toolCall.toolCallId
    }
    const tool = mergeTool(this.tools.get(toolCall.toolCallId), {
      sessionUpdate: 'tool_call_update',
      ...toolCall
    })
    this.tools.set(tool.id, tool)
    const kind = toolKind(tool)
    // Mirrors the Codex sandboxes: read-only never writes, workspace-write only writes inside cwd.
    if (
      this.finished ||
      this.interruptRequested ||
      (kind === 'fileChange' &&
        (this.options.sandbox === 'read-only' ||
          (this.options.sandbox === 'workspace-write' &&
            !isInside(this.options.cwd, toolFilePath(tool)))))
    )
      return this.answer(pending, false)
    this.start(tool)
    const id = `opencode:${this.id}:${++this.permissionSequence}`
    this.permissions.set(id, pending)
    const reason = typeof tool.input.description === 'string' ? tool.input.description : ''
    const handled = this.options.emit({
      method:
        kind === 'command'
          ? 'item/commandExecution/requestApproval'
          : kind === 'fileChange'
            ? 'item/fileChange/requestApproval'
            : 'item/permissions/requestApproval',
      id,
      params: {
        ...this.ids(),
        itemId: tool.id,
        ...(reason ? { reason: reason.slice(0, 10_000) } : {}),
        ...(kind === 'command'
          ? { cwd: this.options.cwd, commandActions: commandActions(tool) }
          : {})
      }
    })
    if (!handled) this.respond(id, false)
  }

  private finish(status: TurnStatus, failure?: string): void {
    if (this.finished) return
    this.flush()
    this.finished = true
    if (this.interruptTimer) clearTimeout(this.interruptTimer)
    for (const pending of this.permissions.values()) this.answer(pending, false)
    this.permissions.clear()
    if (status === 'completed' && this.options.structuredOutput)
      this.notify('item/completed', {
        item: {
          id: `${this.id}:structured-output`,
          type: 'agentMessage',
          text: structuredText(this.lastReply)
        }
      })
    const message = failure?.slice(0, failureMax)
    if (message) this.notify('error', { error: { message }, willRetry: false })
    this.options.emit({
      method: 'turn/completed',
      params: {
        threadId: this.options.sessionId,
        turn: { id: this.id, status, error: message ? { message } : null }
      }
    })
  }
}
