import { UserFacingError } from '../../UserFacingError.ts'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import type { ProviderModel } from '../../../shared/providers.ts'
import type { AgentRuntimeProcess, RuntimeMessageListener } from '../AgentRuntimeProcess.ts'
import type { EmittedRuntimeMessage, TurnNotification } from '../runtimeMessages.ts'
import {
  resolveRuntimeSandbox,
  runtimeInterruptSchema,
  runtimeSkillsParamsSchema,
  runtimeThreadIdSchema,
  runtimeThreadParamsSchema,
  runtimeTurnParamsSchema,
  type RuntimeSandbox
} from '../runtimeRequests.ts'
import { AcpClient, type AcpIncomingMessage } from './AcpClient.ts'
import { AcpRequestError } from './AcpRequestError.ts'
import {
  acpPermissionOutcome,
  acpToolItem,
  extractCommandActions,
  extractToolCwd,
  isReadOnlyAcpKind,
  mergeAcpToolCall,
  permissionPathsOutsideWorkspace,
  permissionToolCall,
  type TrackedAcpToolCall
} from './antigravityItems.ts'
import { buildAcpPrompt, extractJsonText } from './antigravityPrompt.ts'
import {
  acpContentBlockSchema,
  acpInitializeParams,
  acpInitializeResponseSchema,
  acpPermissionRequestSchema,
  acpPromptResponseSchema,
  acpSessionResumeSchema,
  acpSessionSetupSchema,
  acpSessionUpdateNotificationSchema,
  acpSetConfigOptionResponseSchema,
  acpToolCallUpdateSchema,
  antigravityAppendsSystemPrompt,
  antigravityMinVersion,
  antigravitySessionMeta,
  antigravityThinkingConfig,
  extractAntigravityModels,
  isAntigravitySupportedVersion,
  parseAntigravityVersion,
  type AcpConfigOption,
  type AcpInitializeResponse,
  type AcpPermissionRequest
} from './antigravityProtocol.ts'
import { listAntigravitySkills } from './antigravitySkills.ts'

const resumeParamsSchema = runtimeThreadParamsSchema.extend({
  threadId: z.string().min(1).max(200)
})

const promptTimeoutMs = 30 * 60 * 1000
const failureMax = 300

interface ActiveTurn {
  id: string
  sandbox: RuntimeSandbox
  structuredOutput: boolean
  interruptRequested: boolean
  messageItemId: string
  messageText: string
  thoughtItemId: string
  thoughtText: string
  tools: Map<string, TrackedAcpToolCall>
  startedTools: Set<string>
  declinedTools: Set<string>
}

interface AntigravityThread {
  id: string
  cwd: string
  sandbox: RuntimeSandbox
  model?: string
  configOptions: AcpConfigOption[]
  pendingInstructions?: string
  turn?: ActiveTurn
}

interface PendingPermission {
  rpcId: number | string
  sessionId: string
  request: AcpPermissionRequest
}

export interface AntigravityProcessOptions {
  executable: string
  args?: string[]
  env: NodeJS.ProcessEnv
  homeDirectory: string | null
  onExit?: () => void
}

export interface AntigravityProbeResult {
  version: string | null
  authenticated: boolean
  models: ProviderModel[]
}

function authMethodForEnv(env: NodeJS.ProcessEnv): string {
  if (env.GEMINI_API_KEY) return 'gemini-api-key'
  if (env.GOOGLE_API_KEY || env.GOOGLE_GENAI_USE_VERTEXAI) return 'agent-platform'
  return 'oauth-personal'
}

function isSignInRequiredError(error: unknown): boolean {
  if (!(error instanceof AcpRequestError)) return false
  return (
    error.code === -32000 ||
    (error.code === -32603 &&
      /no browser is available|sign in|authenticate/i.test(error.rpcMessage))
  )
}

/**
 * Presents Google's Antigravity CLI (`agy acp`) as a Codex app-server runtime.
 * Speaks ACP (Agent Client Protocol) JSON-RPC 2.0 over stdio and maps sessions,
 * streaming chunks, tool calls, and permission requests onto Cubit's runtime contract.
 */
export class AntigravityProcess implements AgentRuntimeProcess {
  private readonly options: AntigravityProcessOptions
  private readonly threads = new Map<string, AntigravityThread>()
  private readonly listeners = new Set<RuntimeMessageListener>()
  private readonly permissions = new Map<string, PendingPermission>()
  private client?: AcpClient
  private initializeResult?: AcpInitializeResponse
  private permissionSequence = 0
  private authenticated = false
  private authBannerSeen = false
  private stopped = false

  constructor(options: AntigravityProcessOptions) {
    this.options = options
  }

  get running(): boolean {
    return !this.stopped && (this.client?.running ?? false)
  }

  get busy(): boolean {
    return [...this.threads.values()].some(({ turn }) => Boolean(turn))
  }

  onMessage(listener: RuntimeMessageListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Connects to `agy acp`, verifies version and authentication, and probes available models. */
  async probe(signal: AbortSignal): Promise<AntigravityProbeResult> {
    const client = await this.ensureConnected(signal)
    const version = parseAntigravityVersion(this.initializeResult?.agentInfo?.version)
    if (!(await this.ensureAuthenticated(client, signal))) {
      return { version, authenticated: false, models: [] }
    }

    const setup = await client.request(
      'session/new',
      { cwd: homedir(), mcpServers: [] },
      acpSessionSetupSchema,
      45_000,
      signal
    )
    const models = extractAntigravityModels(setup)
    // Best-effort close of the discovery session so no empty probe session lingers.
    client
      .request('session/close', { sessionId: setup.sessionId }, z.unknown(), 5_000)
      .catch(() => undefined)
    return { version, authenticated: true, models }
  }

  async ensureConnected(signal?: AbortSignal): Promise<AcpClient> {
    if (this.stopped) throw new UserFacingError('Provider is stopped.')
    if (this.client?.running && this.initializeResult) return this.client
    await this.client?.stop()
    this.initializeResult = undefined
    this.authenticated = false
    const args = this.options.args ?? [
      'acp',
      ...(this.options.homeDirectory ? ['--gemini-dir', this.options.homeDirectory] : [])
    ]
    const client = new AcpClient({
      executable: this.options.executable,
      args,
      env: this.options.env,
      cwd: homedir(),
      onMessage: (message) => this.handleIncoming(message),
      onAuthBanner: () => {
        this.authBannerSeen = true
      },
      onExit: () => {
        if (this.client !== client) return
        this.authenticated = false
        this.failActiveTurns('Antigravity exited before completing the Turn.')
        this.options.onExit?.()
      }
    })
    this.client = client
    const initialized = await client.request(
      'initialize',
      acpInitializeParams,
      acpInitializeResponseSchema,
      90_000,
      signal
    )
    const version = parseAntigravityVersion(initialized.agentInfo?.version)
    if (!isAntigravitySupportedVersion(version)) {
      throw new UserFacingError(
        `Antigravity ${antigravityMinVersion.join('.')} or newer is required. Update the Antigravity CLI, then refresh.`
      )
    }
    this.initializeResult = initialized
    return client
  }

  private async ensureAuthenticated(client: AcpClient, signal?: AbortSignal): Promise<boolean> {
    if (this.authenticated && this.client === client) return true
    const authMethod = authMethodForEnv(this.options.env)
    this.authBannerSeen = false
    try {
      await client.request('authenticate', { methodId: authMethod }, z.unknown(), 25_000, signal)
    } catch (error) {
      signal?.throwIfAborted()
      if (this.authBannerSeen || isSignInRequiredError(error)) return false
      throw error
    }
    if (this.authBannerSeen) return false
    if (this.client === client) this.authenticated = true
    return true
  }

  async request<T>(
    method: string,
    params: object,
    schema: z.ZodType<T>,
    _timeout?: number,
    signal?: AbortSignal
  ): Promise<T> {
    if (signal?.aborted) throw new UserFacingError('Provider operation cancelled.')
    if (this.stopped) throw new UserFacingError('Provider is stopped.')
    const result = schema.safeParse(await this.handleRequest(method, params, signal))
    if (!result.success)
      throw new UserFacingError('Provider response did not match the expected protocol.')
    return result.data
  }

  approve(id: number | string): void {
    this.resolvePermission(String(id), true)
  }

  decline(id: number | string): void {
    this.resolvePermission(String(id), false)
  }

  acceptElicitation(): void {
    return
  }

  declineElicitation(): void {
    return
  }

  async stop(): Promise<void> {
    this.stopped = true
    this.failActiveTurns('Provider operation cancelled.')
    const client = this.client
    this.client = undefined
    this.initializeResult = undefined
    this.authenticated = false
    await client?.stop()
    this.threads.clear()
    this.permissions.clear()
  }

  private emit(message: EmittedRuntimeMessage): boolean {
    let handled = false
    for (const listener of this.listeners) handled = listener(message) === true || handled
    return handled
  }

  private notify(threadId: string, turnId: string, message: TurnNotification): boolean {
    return this.emit({
      ...message,
      params: { threadId, turnId, ...message.params }
    } as EmittedRuntimeMessage)
  }

  private async handleRequest(
    method: string,
    params: object,
    signal?: AbortSignal
  ): Promise<unknown> {
    switch (method) {
      case 'thread/start':
        return this.openThread(runtimeThreadParamsSchema.parse(params), undefined, signal)
      case 'thread/resume': {
        const parsed = resumeParamsSchema.parse(params)
        return this.openThread(parsed, parsed.threadId, signal)
      }
      case 'turn/start':
        return this.startTurn(runtimeTurnParamsSchema.parse(params))
      case 'turn/interrupt': {
        const { threadId, turnId } = runtimeInterruptSchema.parse(params)
        this.interruptTurn(threadId, turnId)
        return {}
      }
      case 'thread/unsubscribe': {
        const { threadId } = runtimeThreadIdSchema.parse(params)
        const thread = this.threads.get(threadId)
        if (thread && !thread.turn) {
          this.threads.delete(threadId)
          this.client
            ?.request('session/close', { sessionId: threadId }, z.unknown(), 5_000)
            .catch(() => undefined)
        }
        return {}
      }
      case 'skills/list': {
        const { cwds } = runtimeSkillsParamsSchema.parse(params)
        const geminiHome = this.options.homeDirectory ?? join(homedir(), '.gemini')
        return {
          data: await Promise.all(cwds.map((cwd) => listAntigravitySkills(cwd, geminiHome)))
        }
      }
      case 'experimentalFeature/list':
        return { data: [{ name: 'multi_agent', enabled: true, stage: 'stable' }], nextCursor: null }
      default:
        throw new UserFacingError('Antigravity does not support this request.')
    }
  }

  private async openThread(
    params: z.infer<typeof runtimeThreadParamsSchema>,
    resumeId: string | undefined,
    signal?: AbortSignal
  ): Promise<{ thread: { id: string; cwd: string } }> {
    const client = await this.ensureConnected(signal)
    if (!(await this.ensureAuthenticated(client, signal))) {
      throw new UserFacingError('Sign in to Antigravity before starting a Turn.')
    }
    if (resumeId && this.threads.get(resumeId)?.turn) {
      throw new UserFacingError('Antigravity Thread already has an active Turn.')
    }
    const meta = antigravitySessionMeta(this.initializeResult, params.developerInstructions)
    const payload = {
      cwd: params.cwd,
      mcpServers: [],
      ...(meta ? { _meta: meta } : {})
    }
    let sessionId: string
    let configOptions: AcpConfigOption[]
    if (resumeId) {
      let resumed: z.infer<typeof acpSessionResumeSchema>
      try {
        resumed = await client.request(
          'session/resume',
          { sessionId: resumeId, ...payload },
          acpSessionResumeSchema,
          45_000,
          signal
        )
      } catch {
        resumed = await client.request(
          'session/load',
          { sessionId: resumeId, ...payload },
          acpSessionResumeSchema,
          45_000,
          signal
        )
      }
      sessionId = resumed.sessionId ?? resumeId
      configOptions = resumed.configOptions ?? []
    } else {
      const setup = await client.request(
        'session/new',
        payload,
        acpSessionSetupSchema,
        45_000,
        signal
      )
      sessionId = setup.sessionId
      configOptions = setup.configOptions ?? []
    }
    const fallbackInstructions =
      params.developerInstructions &&
      (!this.initializeResult || !antigravityAppendsSystemPrompt(this.initializeResult))
        ? params.developerInstructions
        : undefined
    this.threads.set(sessionId, {
      id: sessionId,
      cwd: params.cwd,
      sandbox: params.sandbox ?? 'read-only',
      model: params.model,
      configOptions,
      pendingInstructions: fallbackInstructions
    })
    return { thread: { id: sessionId, cwd: params.cwd } }
  }

  private startTurn(params: z.infer<typeof runtimeTurnParamsSchema>): {
    turn: { id: string; status: 'inProgress'; error: null }
  } {
    const thread = this.threads.get(params.threadId)
    if (!thread) throw new UserFacingError('Antigravity Thread is not open.')
    if (thread.turn) throw new UserFacingError('Antigravity Thread already has an active Turn.')
    const client = this.client
    if (!client?.running) throw new UserFacingError('Antigravity is stopped.')

    const sandbox: RuntimeSandbox = resolveRuntimeSandbox(params.sandboxPolicy, thread.sandbox)

    const turnId = randomUUID()
    const turn: ActiveTurn = {
      id: turnId,
      sandbox,
      structuredOutput: Boolean(params.outputSchema),
      interruptRequested: false,
      messageItemId: `${turnId}:message`,
      messageText: '',
      thoughtItemId: `${turnId}:thought`,
      thoughtText: '',
      tools: new Map(),
      startedTools: new Set(),
      declinedTools: new Set()
    }
    thread.turn = turn
    void this.runTurn(client, thread, turn, params)
    return { turn: { id: turnId, status: 'inProgress', error: null } }
  }

  private async runTurn(
    client: AcpClient,
    thread: AntigravityThread,
    turn: ActiveTurn,
    params: z.infer<typeof runtimeTurnParamsSchema>
  ): Promise<void> {
    try {
      await this.applyTurnConfig(client, thread, params.model ?? thread.model, params.effort)
      if (thread.turn !== turn) return
      if (turn.interruptRequested) {
        this.finalizeTurn(thread, turn, 'interrupted')
        return
      }
      const prompt = buildAcpPrompt(params.input, thread.pendingInstructions, params.outputSchema)
      thread.pendingInstructions = undefined
      const response = await client.request(
        'session/prompt',
        { sessionId: thread.id, prompt },
        acpPromptResponseSchema,
        promptTimeoutMs
      )
      if (thread.turn !== turn) return
      this.finalizeTurn(
        thread,
        turn,
        turn.interruptRequested || response.stopReason === 'cancelled' ? 'interrupted' : 'completed'
      )
    } catch (error) {
      if (thread.turn !== turn) return
      const message =
        error instanceof Error ? error.message.slice(0, failureMax) : 'Antigravity Turn failed.'
      this.finalizeTurn(
        thread,
        turn,
        turn.interruptRequested ? 'interrupted' : 'failed',
        turn.interruptRequested ? undefined : message
      )
    }
  }

  private async applyTurnConfig(
    client: AcpClient,
    thread: AntigravityThread,
    model: string | undefined,
    effort: string | undefined
  ): Promise<void> {
    if (model) {
      const current = thread.configOptions.find(
        (option) => option.id === 'model' || option.category === 'model'
      )
      if (current?.currentValue !== model) {
        await this.setConfigOption(client, thread, current?.id ?? 'model', model)
      }
    }
    if (effort) {
      const thinking = antigravityThinkingConfig(thread.configOptions)
      if (thinking && thinking.currentValue !== effort) {
        await this.setConfigOption(client, thread, thinking.id, effort)
      }
    }
  }

  private async setConfigOption(
    client: AcpClient,
    thread: AntigravityThread,
    configId: string,
    value: string
  ): Promise<void> {
    const updated = await client.request(
      'session/set_config_option',
      { sessionId: thread.id, configId, value },
      acpSetConfigOptionResponseSchema,
      15_000
    )
    if (updated.configOptions) thread.configOptions = updated.configOptions
  }

  private finalizeTurn(
    thread: AntigravityThread,
    turn: ActiveTurn,
    status: 'completed' | 'interrupted' | 'failed',
    errorMessage?: string
  ): void {
    thread.turn = undefined
    this.clearSessionPermissions(thread.id)
    if (turn.thoughtText) {
      this.notify(thread.id, turn.id, {
        method: 'item/completed',
        params: {
          item: { id: turn.thoughtItemId, type: 'reasoning', summary: [turn.thoughtText] }
        }
      })
    }
    if (turn.messageText) {
      const text =
        turn.structuredOutput && status === 'completed'
          ? extractJsonText(turn.messageText)
          : turn.messageText
      this.notify(thread.id, turn.id, {
        method: 'item/completed',
        params: {
          item: { id: turn.messageItemId, type: 'agentMessage', text }
        }
      })
    }
    this.emit({
      method: 'turn/completed',
      params: {
        threadId: thread.id,
        turn: {
          id: turn.id,
          status,
          error: errorMessage ? { message: errorMessage } : null
        }
      }
    })
  }

  private interruptTurn(threadId: string, turnId: string): void {
    const thread = this.threads.get(threadId)
    if (!thread?.turn || thread.turn.id !== turnId || thread.turn.interruptRequested) return
    thread.turn.interruptRequested = true
    this.clearSessionPermissions(threadId)
    try {
      this.client?.notify('session/cancel', { sessionId: threadId })
    } catch {
      /* Process already exited. */
    }
  }

  private failActiveTurns(message: string): void {
    for (const thread of this.threads.values()) {
      const turn = thread.turn
      if (!turn) continue
      this.finalizeTurn(
        thread,
        turn,
        turn.interruptRequested ? 'interrupted' : 'failed',
        turn.interruptRequested ? undefined : message
      )
    }
  }

  private handleIncoming(message: AcpIncomingMessage): boolean {
    if (message.method === 'session/update') {
      this.handleSessionUpdate(message.params)
      return true
    }
    if (message.method === 'session/request_permission' && message.id !== undefined) {
      this.handlePermissionRequest(message.id, message.params)
      return true
    }
    return false
  }

  private handleSessionUpdate(rawParams: unknown): void {
    const parsed = acpSessionUpdateNotificationSchema.safeParse(rawParams)
    if (!parsed.success) return
    const { sessionId, update } = parsed.data
    const thread = this.threads.get(sessionId)
    if (!thread) return
    if (update.sessionUpdate === 'config_option_update' && update.configOptions) {
      thread.configOptions = update.configOptions
      return
    }
    const turn = thread.turn
    if (!turn) return

    if (update.sessionUpdate === 'agent_message_chunk') {
      const content = acpContentBlockSchema.safeParse(update.content)
      const text = content.success && content.data.type === 'text' ? content.data.text : undefined
      if (!text) return
      turn.messageText += text
      this.notify(thread.id, turn.id, {
        method: 'item/agentMessage/delta',
        params: {
          itemId: turn.messageItemId,
          delta: text
        }
      })
      return
    }

    if (update.sessionUpdate === 'agent_thought_chunk') {
      const content = acpContentBlockSchema.safeParse(update.content)
      const text = content.success && content.data.type === 'text' ? content.data.text : undefined
      if (!text) return
      turn.thoughtText += text
      this.notify(thread.id, turn.id, {
        method: 'item/reasoning/summaryTextDelta',
        params: {
          itemId: turn.thoughtItemId,
          delta: text,
          summaryIndex: 0
        }
      })
      return
    }

    if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
      const toolParsed = acpToolCallUpdateSchema.safeParse(update)
      if (!toolParsed.success) return
      const toolId = toolParsed.data.toolCallId
      const merged = mergeAcpToolCall(
        turn.tools.get(toolId),
        toolParsed.data,
        turn.declinedTools.has(toolId)
      )
      turn.tools.set(toolId, merged)
      const item = acpToolItem(merged, thread.cwd)
      if (!turn.startedTools.has(toolId)) {
        turn.startedTools.add(toolId)
        this.notify(thread.id, turn.id, { method: 'item/started', params: { item } })
      }
      if (merged.status !== 'inProgress') {
        this.notify(thread.id, turn.id, { method: 'item/completed', params: { item } })
      }
    }
  }

  private handlePermissionRequest(rpcId: number | string, rawParams: unknown): void {
    const parsed = acpPermissionRequestSchema.safeParse(rawParams)
    if (!parsed.success) {
      this.client?.respondResult(rpcId, { outcome: { outcome: 'cancelled' } })
      return
    }
    const request = parsed.data
    const thread = this.threads.get(request.sessionId)
    const turn = thread?.turn
    if (!thread || !turn || turn.interruptRequested) {
      this.client?.respondResult(rpcId, acpPermissionOutcome(request, false))
      return
    }
    const kind = request.toolCall.kind
    const isReadOnly = isReadOnlyAcpKind(kind)
    const outsideWorkspace =
      turn.sandbox !== 'danger-full-access' &&
      permissionPathsOutsideWorkspace(
        request,
        thread.cwd,
        turn.tools.get(request.toolCall.toolCallId)
      )
    if (outsideWorkspace) {
      turn.declinedTools.add(request.toolCall.toolCallId)
      this.client?.respondResult(rpcId, acpPermissionOutcome(request, false))
      return
    }
    if (turn.sandbox === 'read-only' && !isReadOnly && kind !== 'execute') {
      turn.declinedTools.add(request.toolCall.toolCallId)
      this.client?.respondResult(rpcId, acpPermissionOutcome(request, false))
      return
    }
    if (isReadOnly || turn.sandbox === 'danger-full-access') {
      this.client?.respondResult(rpcId, acpPermissionOutcome(request, true))
      return
    }

    const permissionId = `antigravity-perm-${++this.permissionSequence}`
    this.permissions.set(permissionId, { rpcId, sessionId: thread.id, request })
    const tool = permissionToolCall(turn.tools.get(request.toolCall.toolCallId), request)
    const method =
      kind === 'edit' || kind === 'delete' || kind === 'move'
        ? 'item/fileChange/requestApproval'
        : kind === 'execute'
          ? 'item/commandExecution/requestApproval'
          : 'item/permissions/requestApproval'
    const handled = this.emit({
      method,
      id: permissionId,
      params: {
        threadId: thread.id,
        turnId: turn.id,
        itemId: request.toolCall.toolCallId,
        ...(method === 'item/commandExecution/requestApproval'
          ? {
              cwd: extractToolCwd(tool, thread.cwd),
              commandActions: extractCommandActions(tool)
            }
          : {})
      }
    })
    if (!handled) this.resolvePermission(permissionId, false)
  }

  private resolvePermission(permissionId: string, allow: boolean): void {
    const pending = this.permissions.get(permissionId)
    if (!pending) return
    this.permissions.delete(permissionId)
    if (!allow) {
      this.threads
        .get(pending.sessionId)
        ?.turn?.declinedTools.add(pending.request.toolCall.toolCallId)
    }
    this.client?.respondResult(pending.rpcId, acpPermissionOutcome(pending.request, allow))
  }

  private clearSessionPermissions(sessionId: string): void {
    for (const [id, pending] of [...this.permissions.entries()]) {
      if (pending.sessionId !== sessionId) continue
      this.permissions.delete(id)
      this.client?.respondResult(pending.rpcId, { outcome: { outcome: 'cancelled' } })
    }
  }
}
