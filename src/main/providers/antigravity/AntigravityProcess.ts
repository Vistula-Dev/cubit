import { UserFacingError, userMessage } from '../../UserFacingError.ts'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import type {
  OpenedThread,
  OpenThreadRequest,
  RuntimeSandbox,
  StartedTurn,
  StartTurnRequest
} from '../AgentRuntimeProcess.ts'
import type { ProviderInspection } from '../Provider.ts'
import { idleThreads } from '../idleThreads.ts'
import { RuntimeAdapter } from '../RuntimeAdapter.ts'
import type {
  EmittedRuntimeMessage,
  FinishedTurnStatus,
  RuntimeSkill,
  TurnNotification
} from '../runtimeMessages.ts'
import type { RuntimeSupport, ThreadContext, ThreadContextRequest } from '../threadContext.ts'
import { AcpClient, type AcpIncomingMessage } from '../acp/AcpClient.ts'
import { AcpContextScope } from '../acp/AcpContextScope.ts'
import { acpSelectedModel, acpThreadContext } from '../acp/acpContext.ts'
import { acpPermissionOutcome } from '../acp/acpPermissionOutcome.ts'
import { areAllowedFiles } from '../../repository/isInsideWorkspace.ts'
import { buildAcpPrompt, extractJsonText } from '../acp/acpPrompt.ts'
import { AcpRequestError } from '../acp/AcpRequestError.ts'
import {
  antigravityAutomaticCompaction,
  resolveAntigravityAutoCompactThreshold
} from './antigravityContext.ts'
import {
  acpToolItem,
  extractCommandActions,
  extractToolCwd,
  isReadOnlyAcpKind,
  mergeAcpToolCall,
  permissionPathsOutsideWorkspace,
  permissionToolCall,
  type TrackedAcpToolCall
} from './antigravityItems.ts'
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

const promptTimeoutMs = 30 * 60 * 1000

interface ActiveTurn {
  id: string
  sandbox: RuntimeSandbox
  readableFiles: readonly string[]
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

function authMethodForEnv(env: NodeJS.ProcessEnv): string {
  if (env.GEMINI_API_KEY) return 'gemini-api-key'
  if (env.GOOGLE_API_KEY || env.GOOGLE_GENAI_USE_VERTEXAI) return 'agent-platform'
  return 'oauth-personal'
}

function chunkText(content: unknown): string | undefined {
  const block = acpContentBlockSchema.safeParse(content)
  return block.success && block.data.type === 'text' ? block.data.text : undefined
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
 * Translates Google's Antigravity CLI (`agy acp`) for Cubit.
 * Speaks ACP (Agent Client Protocol) JSON-RPC 2.0 over stdio and maps sessions,
 * streaming chunks, tool calls, and permission requests onto Cubit's runtime contract.
 */
export class AntigravityProcess extends RuntimeAdapter {
  private readonly options: AntigravityProcessOptions
  private readonly threads = new Map<string, AntigravityThread>()
  private readonly contextScope = new AcpContextScope(this.contexts)
  private readonly permissions = new Map<string, PendingPermission>()
  private client?: AcpClient
  private initializeResult?: AcpInitializeResponse
  private permissionSequence = 0
  private authenticated = false
  private authBannerSeen = false

  constructor(options: AntigravityProcessOptions) {
    super()
    this.options = options
  }

  get running(): boolean {
    return !this.stopped && (this.client?.running ?? false)
  }

  get busy(): boolean {
    return [...this.threads.values()].some(({ turn }) => Boolean(turn))
  }

  /** Connects to `agy acp`, verifies version and authentication, and probes available models. */
  async probe(signal: AbortSignal): Promise<ProviderInspection> {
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
    this.closeSession(setup.sessionId)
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
      name: 'Antigravity',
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
        this.initializeResult = undefined
        this.failActiveTurns('Antigravity exited before completing the Turn.')
        this.threads.clear()
        this.contextScope.clear()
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

  async interruptTurn(threadId: string, turnId: string): Promise<void> {
    this.assertUsable()
    const turn = this.threads.get(threadId)?.turn
    if (turn?.id !== turnId || turn.interruptRequested) return
    turn.interruptRequested = true
    this.clearSessionPermissions(threadId)
    this.client?.notify('session/cancel', { sessionId: threadId })
  }

  async closeThread(threadId: string): Promise<void> {
    this.assertUsable()
    const thread = this.threads.get(threadId)
    if (!thread || thread.turn) return
    this.threads.delete(threadId)
    this.closeSession(threadId)
  }

  async listSkills(cwd: string): Promise<RuntimeSkill[]> {
    this.assertUsable()
    return listAntigravitySkills(cwd, this.options.homeDirectory ?? join(homedir(), '.gemini'))
  }

  approve(id: number | string): void {
    this.resolvePermission(String(id), true)
  }

  decline(id: number | string): void {
    this.resolvePermission(String(id), false)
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
    this.contextScope.clear()
    this.permissions.clear()
  }

  private notify(threadId: string, turnId: string, message: TurnNotification): boolean {
    return this.emit({
      ...message,
      params: { threadId, turnId, ...message.params }
    } as EmittedRuntimeMessage)
  }

  /** Closes a session without waiting, because nothing depends on the answer. */
  private closeSession(sessionId: string): void {
    this.contexts.close(sessionId)
    this.client?.request('session/close', { sessionId }, z.unknown(), 5_000).catch(() => undefined)
  }

  async openThread(params: OpenThreadRequest, signal?: AbortSignal): Promise<OpenedThread> {
    await this.compactionEnd(params.threadId, signal)
    this.assertUsable(signal)
    const { threadId: resumeId } = params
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
    let sessionModel: string | undefined
    if (resumeId) {
      let committed = false
      this.contextScope.beginResume(resumeId)
      try {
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
        sessionModel =
          acpSelectedModel(configOptions) ?? resumed.models?.currentModelId ?? params.model
        this.contextScope.commitResume(resumeId, sessionId, sessionModel)
        committed = true
      } finally {
        this.contextScope.endResume(resumeId, committed)
      }
    } else {
      this.contextScope.beginNew()
      try {
        const setup = await client.request(
          'session/new',
          payload,
          acpSessionSetupSchema,
          45_000,
          signal
        )
        sessionId = setup.sessionId
        configOptions = setup.configOptions ?? []
        sessionModel =
          acpSelectedModel(configOptions) ?? setup.models?.currentModelId ?? params.model
        this.contextScope.commitNew(sessionId, sessionModel)
      } finally {
        this.contextScope.endNew()
      }
    }
    // Deleted first, so that the order of the Threads is the order in which they were last used.
    this.threads.delete(sessionId)
    this.threads.set(sessionId, {
      id: sessionId,
      cwd: params.cwd,
      sandbox: params.sandbox,
      model: params.model ?? sessionModel,
      configOptions,
      pendingInstructions: meta ? undefined : params.developerInstructions
    })
    for (const idle of idleThreads(
      this.threads,
      ({ turn, pendingInstructions }) => !turn && !pendingInstructions
    )) {
      this.threads.delete(idle)
      this.closeSession(idle)
    }
    return { id: sessionId, cwd: params.cwd }
  }

  async readContext(request: ThreadContextRequest): Promise<ThreadContext> {
    this.assertUsable()
    const { maximum } = this.contexts.read(request.threadId, request.model)
    const automatic = antigravityAutomaticCompaction(this.initializeResult)
    return acpThreadContext(this.contexts, request, {
      automatic,
      manual: this.manualCompaction(request.threadId),
      threshold: resolveAntigravityAutoCompactThreshold(this.options.env, maximum, automatic)
    })
  }

  protected manualCompaction(threadId: string): RuntimeSupport {
    return this.contexts.compactionCommand(threadId)
  }

  protected override hasPendingInstructions(threadId: string): boolean {
    return !!this.threads.get(threadId)?.pendingInstructions
  }

  async startTurn(params: StartTurnRequest, signal?: AbortSignal): Promise<StartedTurn> {
    this.assertUsable(signal)
    const thread = this.threads.get(params.threadId)
    if (!thread) throw new UserFacingError('Antigravity Thread is not open.')
    if (thread.turn) throw new UserFacingError('Antigravity Thread already has an active Turn.')
    const client = this.client
    if (!client?.running) throw new UserFacingError('Antigravity is stopped.')

    const turnId = randomUUID()
    const turn: ActiveTurn = {
      id: turnId,
      sandbox: params.sandbox ?? thread.sandbox,
      readableFiles: params.readableFiles ?? [],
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
    this.onBusyChanged?.()
    void this.runTurn(client, thread, turn, params)
    return { id: turnId, status: 'inProgress' }
  }

  private async runTurn(
    client: AcpClient,
    thread: AntigravityThread,
    turn: ActiveTurn,
    params: StartTurnRequest
  ): Promise<void> {
    try {
      const targetModel = params.model ?? thread.model
      await this.applyTurnConfig(client, thread, targetModel, params.effort)
      thread.model = acpSelectedModel(thread.configOptions) ?? targetModel
      this.contexts.selectModel(thread.id, thread.model)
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
      if (response.stopReason === 'refusal') {
        throw new UserFacingError('The model refused this request.')
      }
      this.finalizeTurn(
        thread,
        turn,
        turn.interruptRequested || response.stopReason === 'cancelled' ? 'interrupted' : 'completed'
      )
    } catch (error) {
      if (thread.turn !== turn) return
      const message = userMessage(error, 'Antigravity Turn failed.')
      this.failTurn(thread, turn, message)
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
    status: FinishedTurnStatus,
    errorMessage?: string
  ): void {
    thread.turn = undefined
    this.onBusyChanged?.()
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

  private failActiveTurns(message: string): void {
    for (const thread of this.threads.values()) {
      if (thread.turn) this.failTurn(thread, thread.turn, message)
    }
  }

  /** Ends a Turn that broke off, which is no failure if the user interrupted it. */
  private failTurn(thread: AntigravityThread, turn: ActiveTurn, message: string): void {
    if (turn.interruptRequested) this.finalizeTurn(thread, turn, 'interrupted')
    else this.finalizeTurn(thread, turn, 'failed', message)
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
    this.contextScope.trackUpdate(sessionId, update, Boolean(thread))
    if (!thread) return
    if (update.sessionUpdate === 'config_option_update' && update.configOptions) {
      thread.configOptions = update.configOptions
      const nextModel = acpSelectedModel(update.configOptions)
      if (nextModel && nextModel !== thread.model) {
        thread.model = nextModel
        this.contexts.selectModel(sessionId, nextModel)
      }
      return
    }
    const turn = thread.turn
    if (!turn) return

    const text = chunkText(update.content)
    if (update.sessionUpdate === 'agent_message_chunk' && text) {
      turn.messageText += text
      this.notify(thread.id, turn.id, {
        method: 'item/agentMessage/delta',
        params: { itemId: turn.messageItemId, delta: text }
      })
    }
    if (update.sessionUpdate === 'agent_thought_chunk' && text) {
      turn.thoughtText += text
      this.notify(thread.id, turn.id, {
        method: 'item/reasoning/summaryTextDelta',
        params: { itemId: turn.thoughtItemId, delta: text, summaryIndex: 0 }
      })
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
      this.announceTool(thread, turn, merged)
      if (merged.status !== 'inProgress')
        this.notify(thread.id, turn.id, {
          method: 'item/completed',
          params: { item: acpToolItem(merged, thread.cwd) }
        })
    }
  }

  /** Reports a tool the first time it is seen. */
  private announceTool(
    thread: AntigravityThread,
    turn: ActiveTurn,
    tool: TrackedAcpToolCall
  ): void {
    if (turn.startedTools.has(tool.toolCallId)) return
    turn.startedTools.add(tool.toolCallId)
    this.notify(thread.id, turn.id, {
      method: 'item/started',
      params: { item: acpToolItem(tool, thread.cwd) }
    })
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
      this.client?.respondResult(rpcId, acpPermissionOutcome(request.options, false))
      return
    }
    const kind = request.toolCall.kind
    const isReadOnly = isReadOnlyAcpKind(kind)
    const outsideWorkspace = permissionPathsOutsideWorkspace(
      request,
      thread.cwd,
      turn.tools.get(request.toolCall.toolCallId)
    )
    const forbidden =
      outsideWorkspace.length > 0 &&
      !(
        (kind === 'read' || kind === 'search') &&
        areAllowedFiles(thread.cwd, outsideWorkspace, turn.readableFiles)
      )
    const writesReadOnly = turn.sandbox === 'read-only' && !isReadOnly && kind !== 'execute'
    if (forbidden || writesReadOnly) {
      turn.declinedTools.add(request.toolCall.toolCallId)
      this.client?.respondResult(rpcId, acpPermissionOutcome(request.options, false))
      return
    }
    if (isReadOnly) {
      this.client?.respondResult(rpcId, acpPermissionOutcome(request.options, true))
      return
    }

    const permissionId = `antigravity-perm-${++this.permissionSequence}`
    this.permissions.set(permissionId, { rpcId, sessionId: thread.id, request })
    const tool = permissionToolCall(turn.tools.get(request.toolCall.toolCallId), request)
    // Cubit judges a file change by the paths of the announced tool.
    this.announceTool(thread, turn, tool)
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
    this.client?.respondResult(pending.rpcId, acpPermissionOutcome(pending.request.options, allow))
  }

  private clearSessionPermissions(sessionId: string): void {
    for (const [id, pending] of [...this.permissions.entries()]) {
      if (pending.sessionId !== sessionId) continue
      this.permissions.delete(id)
      this.client?.respondResult(pending.rpcId, { outcome: { outcome: 'cancelled' } })
    }
  }
}
