import { reportUnexpectedError } from '../../UserFacingError.ts'
import { OwnedProcess } from '../OwnedProcess.ts'
import type {
  EmittedRuntimeMessage,
  FinishedTurnStatus,
  TurnNotification
} from '../runtimeMessages.ts'
import type { RuntimeSandbox } from '../AgentRuntimeProcess.ts'
import type { CompactionStep } from '../threadContext.ts'
import { areAllowedFiles, isInsideWorkspace } from '../../repository/isInsideWorkspace.ts'
import {
  claudeCanUseToolSchema,
  claudeStreamEventSchema,
  claudeStreamLineSchema,
  claudeTextBlockSchema,
  claudeThinkingBlockSchema,
  claudeToolResultBlockSchema,
  claudeToolUseBlockSchema,
  type ClaudeStreamLine,
  type ClaudeToolUseBlock
} from './claudeCodeProtocol.ts'
import {
  commandActions,
  isHiddenTool,
  readFilePath,
  toolFilePath,
  toolItem,
  toolKind
} from './claudeCodeItems.ts'
import { claudeCodeRateLimitUpdate } from './claudeCodeUsage.ts'

export interface ClaudeCodeTurnOptions {
  executable: string
  args: string[]
  env: NodeJS.ProcessEnv
  cwd: string
  threadId: string
  turnId: string
  sandbox: RuntimeSandbox
  readableFiles?: readonly string[]
  content: object[]
  structuredOutput: boolean
  // Returns whether a listener handled the message, mirroring the Codex app-server contract.
  emit: (message: EmittedRuntimeMessage) => boolean
  onSessionStarted: () => void
  onCompaction: (step: CompactionStep) => void
  /** Runs when the process is gone, which can be some time after the Turn completed. */
  onExit: (turn: ClaudeCodeTurn) => void
}

interface PendingPermission {
  requestId: string
  input: Record<string, unknown>
  toolUseId?: string
}

interface StreamedMessage {
  blocks: Map<number, { itemId: string; type: 'text' | 'thinking' }>
  pending: { text: string[]; thinking: string[] }
}

const declinedMessage = 'Cubit declined this action.'
const failureMax = 300

/** One Claude Code `--print` process, translated into Codex app-server Turn notifications. */
export class ClaudeCodeTurn {
  readonly id: string
  private readonly options: ClaudeCodeTurnOptions
  private readonly child: OwnedProcess
  private readonly tools = new Map<string, ClaudeToolUseBlock>()
  private readonly declined = new Set<string>()
  private readonly permissions = new Map<string, PendingPermission>()
  private readonly messages = new Map<string, StreamedMessage>()
  private currentMessageId?: string
  private permissionSequence = 0
  private interruptRequested = false
  private interruptTimer?: ReturnType<typeof setTimeout>
  private compacting = false
  private finished = false

  constructor(options: ClaudeCodeTurnOptions) {
    this.id = options.turnId
    this.options = options
    const { executable, args, env, cwd } = options
    let startupError = ''
    let initialized = false
    this.child = new OwnedProcess({
      executable,
      args,
      env,
      cwd,
      output: (value) => {
        this.receive(value)
        if (
          typeof value === 'object' &&
          value !== null &&
          'type' in value &&
          value.type === 'system'
        )
          initialized = true
      },
      onStderr: (chunk) => {
        if (!initialized) startupError = (startupError + chunk.toString('utf8')).slice(-1024)
      },
      onExit: () => {
        options.onExit(this)
        const lost = !initialized && /\bno conversation found with session id\b/i.test(startupError)
        this.finish(
          this.interruptRequested ? 'interrupted' : 'failed',
          this.interruptRequested
            ? undefined
            : lost
              ? 'Claude Code session not found.'
              : 'Claude Code exited before completing the Turn.'
        )
      }
    })
    try {
      this.child.send({ type: 'user', message: { role: 'user', content: options.content } })
    } catch (error) {
      // The Turn never started, so its exit must not report a terminal state.
      this.finished = true
      throw error
    }
  }

  get active(): boolean {
    return !this.finished
  }

  interrupt(): void {
    if (this.finished || this.interruptRequested) return
    this.interruptRequested = true
    for (const id of [...this.permissions.keys()]) this.respond(id, false)
    this.child.reply({
      type: 'control_request',
      request_id: `interrupt-${this.id}`,
      request: { subtype: 'interrupt' }
    })
    this.interruptTimer = setTimeout(() => void this.child.stop(), 5000)
  }

  stop(): Promise<void> {
    this.interruptRequested = true
    return this.child.stop()
  }

  /** Answers a permission request this Turn emitted; returns false if the id is not ours. */
  respond(id: string, allow: boolean): boolean {
    const pending = this.permissions.get(id)
    if (!pending) return false
    this.permissions.delete(id)
    if (!allow && pending.toolUseId) this.declined.add(pending.toolUseId)
    this.control(
      pending.requestId,
      allow
        ? { behavior: 'allow', updatedInput: pending.input }
        : { behavior: 'deny', message: declinedMessage }
    )
    return true
  }

  private control(requestId: string, response: object): void {
    this.child.reply({
      type: 'control_response',
      response: { subtype: 'success', request_id: requestId, response }
    })
  }

  private ids(): { threadId: string; turnId: string } {
    return { threadId: this.options.threadId, turnId: this.id }
  }

  private notify(message: TurnNotification): boolean {
    return this.options.emit({
      ...message,
      params: { ...this.ids(), ...message.params }
    } as EmittedRuntimeMessage)
  }

  private receive(value: unknown): void {
    const parsed = claudeStreamLineSchema.safeParse(value)
    if (!parsed.success || this.finished) return
    try {
      this.handle(parsed.data)
    } catch (error) {
      // Listener failures must not be mistaken for invalid provider output.
      reportUnexpectedError(error)
    }
  }

  private handle(line: ClaudeStreamLine): void {
    if (line.type === 'system') {
      if (line.subtype === 'init') this.options.onSessionStarted()
      return this.compaction(line)
    }
    if (line.type === 'control_request') return this.controlRequest(line)
    if (line.type === 'rate_limit_event') {
      const rateLimits = claudeCodeRateLimitUpdate(line.rate_limit_info)
      if (rateLimits)
        this.options.emit({ method: 'account/rateLimits/updated', params: { rateLimits } })
      return
    }
    if (line.type === 'result') {
      const failure = line.is_error
        ? (line.errors?.join(' ') || line.result || 'Claude Code Turn failed.').slice(0, failureMax)
        : undefined
      if (!this.interruptRequested && !line.is_error && this.options.structuredOutput)
        this.notify({
          method: 'item/completed',
          params: {
            item: {
              id: `${this.id}:structured-output`,
              type: 'agentMessage',
              text: JSON.stringify(line.structured_output ?? null)
            }
          }
        })
      this.child.endInput()
      return this.finish(
        this.interruptRequested ? 'interrupted' : line.is_error ? 'failed' : 'completed',
        this.interruptRequested ? undefined : failure
      )
    }
    // Subagent traffic stays inside its parent Task tool activity.
    if (line.parent_tool_use_id) return
    if (line.type === 'stream_event') return this.streamEvent(line.event)
    if (line.type === 'assistant') return this.assistant(line.message)
    if (typeof line.message.content === 'string') return
    for (const block of line.message.content) {
      const result = claudeToolResultBlockSchema.safeParse(block)
      if (!result.success) continue
      const tool = this.tools.get(result.data.tool_use_id)
      if (!tool) continue
      const item = toolItem(
        tool,
        this.options.cwd,
        this.declined.has(tool.id) ? 'declined' : result.data.is_error ? 'failed' : 'completed',
        result.data
      )
      if (item) this.notify({ method: 'item/completed', params: { item } })
    }
  }

  private compaction(line: Extract<ClaudeStreamLine, { type: 'system' }>): void {
    if (line.subtype === 'status' && line.status === 'compacting' && !this.compacting) {
      this.compacting = true
      this.options.onCompaction({ status: 'started' })
    } else if (line.subtype === 'status' && line.compact_result) {
      if (line.compact_result === 'success') this.endCompaction({ status: 'completed' })
      else
        this.endCompaction({ status: 'failed', message: line.compact_error?.slice(0, failureMax) })
    }
    // Older versions report no result, but the boundary only follows a success.
    if (line.subtype === 'compact_boundary') this.endCompaction({ status: 'completed' })
  }

  private endCompaction(step: CompactionStep): void {
    if (!this.compacting) return
    this.compacting = false
    this.options.onCompaction(step)
  }

  private message(id: string): StreamedMessage {
    let message = this.messages.get(id)
    if (!message) {
      message = { blocks: new Map(), pending: { text: [], thinking: [] } }
      this.messages.set(id, message)
    }
    return message
  }

  private streamEvent(value: unknown): void {
    const parsed = claudeStreamEventSchema.safeParse(value)
    if (!parsed.success) return
    const event = parsed.data
    if (event.type === 'message_start') {
      this.currentMessageId = event.message.id
      this.message(event.message.id)
      return
    }
    if (!this.currentMessageId) return
    const message = this.message(this.currentMessageId)
    if (event.type === 'content_block_start') {
      const type = event.content_block.type
      if (type !== 'text' && type !== 'thinking') return
      const itemId = `${this.currentMessageId}:${event.index}`
      message.blocks.set(event.index, { itemId, type })
      message.pending[type].push(itemId)
      return
    }
    const block = message.blocks.get(event.index)
    if (!block) return
    if (event.delta.type === 'text_delta' && event.delta.text)
      this.notify({
        method: 'item/agentMessage/delta',
        params: { itemId: block.itemId, delta: event.delta.text }
      })
    else if (event.delta.type === 'thinking_delta' && event.delta.thinking)
      this.notify({
        method: 'item/reasoning/summaryTextDelta',
        params: {
          itemId: block.itemId,
          delta: event.delta.thinking,
          summaryIndex: 0
        }
      })
  }

  private assistant(message: { id: string; content: Array<{ type: string }> }): void {
    const streamed = this.message(message.id)
    message.content.forEach((value, index) => {
      const text = claudeTextBlockSchema.safeParse(value)
      if (text.success) {
        const id = streamed.pending.text.shift() ?? `${message.id}:text-${index}`
        if (text.data.text)
          this.notify({
            method: 'item/completed',
            params: {
              item: { id, type: 'agentMessage', text: text.data.text }
            }
          })
        return
      }
      const thinking = claudeThinkingBlockSchema.safeParse(value)
      if (thinking.success) {
        const id = streamed.pending.thinking.shift() ?? `${message.id}:thinking-${index}`
        if (thinking.data.thinking)
          this.notify({
            method: 'item/completed',
            params: {
              item: { id, type: 'reasoning', summary: [thinking.data.thinking] }
            }
          })
        return
      }
      const tool = claudeToolUseBlockSchema.safeParse(value)
      if (!tool.success || this.tools.has(tool.data.id)) return
      this.tools.set(tool.data.id, tool.data)
      const item = toolItem(tool.data, this.options.cwd, 'inProgress')
      if (item) this.notify({ method: 'item/started', params: { item } })
    })
  }

  private controlRequest(line: Extract<ClaudeStreamLine, { type: 'control_request' }>): void {
    const request = claudeCanUseToolSchema.safeParse(line.request)
    if (!request.success) {
      this.child.reply({
        type: 'control_response',
        response: { subtype: 'error', request_id: line.request_id, error: 'Unsupported request' }
      })
      return
    }
    const { tool_name: name, input, tool_use_id: toolUseId, description } = request.data
    const block = { name, input }
    const kind = toolKind(name)
    const deny = (): void => {
      if (toolUseId) this.declined.add(toolUseId)
      this.control(line.request_id, { behavior: 'deny', message: declinedMessage })
    }
    if (isHiddenTool(name))
      return this.control(line.request_id, { behavior: 'allow', updatedInput: input })
    if (this.interruptRequested) return deny()
    // Mirrors the Codex sandboxes: read-only never writes, workspace-write only writes inside cwd.
    if (
      kind === 'fileChange' &&
      (this.options.sandbox === 'read-only' ||
        !isInsideWorkspace(this.options.cwd, toolFilePath(block)))
    )
      return deny()
    const read = readFilePath(block)
    if (read && areAllowedFiles(this.options.cwd, [read], this.options.readableFiles ?? []))
      return this.control(line.request_id, { behavior: 'allow', updatedInput: input })
    const id = `claude:${this.id}:${++this.permissionSequence}`
    this.permissions.set(id, { requestId: line.request_id, input, toolUseId })
    const itemId = toolUseId ?? id
    const reason = description || (typeof input.description === 'string' ? input.description : '')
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
        itemId,
        ...(reason ? { reason: reason.slice(0, 10_000) } : {}),
        ...(kind === 'command'
          ? { cwd: this.options.cwd, commandActions: commandActions(block) }
          : {})
      }
    })
    if (!handled) this.respond(id, false)
  }

  private finish(status: FinishedTurnStatus, failure?: string): void {
    if (this.finished) return
    this.finished = true
    this.endCompaction({
      status: status === 'interrupted' ? 'cancelled' : 'failed',
      message: failure
    })
    if (this.interruptTimer) clearTimeout(this.interruptTimer)
    for (const id of [...this.permissions.keys()]) this.respond(id, false)
    this.tools.clear()
    this.messages.clear()
    if (failure)
      this.notify({ method: 'error', params: { error: { message: failure }, willRetry: false } })
    this.options.emit({
      method: 'turn/completed',
      params: {
        threadId: this.options.threadId,
        turn: { id: this.id, status, error: failure ? { message: failure } : null }
      }
    })
  }
}
