import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { UserFacingError } from '../../UserFacingError.ts'
import { AcpClient, type AcpIncomingMessage } from '../acp/AcpClient.ts'
import { AcpContextScope } from '../acp/AcpContextScope.ts'
import { acpSelectedModel, acpThreadContext } from '../acp/acpContext.ts'
import { buildAcpPrompt } from '../acp/acpPrompt.ts'
import type {
  OpenedThread,
  OpenThreadRequest,
  RuntimeSandbox,
  StartedTurn,
  StartTurnRequest
} from '../AgentRuntimeProcess.ts'
import { listClaudeSkills } from '../claudeCode/claudeCodeSkills.ts'
import { idleThreads } from '../idleThreads.ts'
import { RuntimeAdapter } from '../RuntimeAdapter.ts'
import type { RuntimeSkill } from '../runtimeMessages.ts'
import type { RuntimeSupport, ThreadContext, ThreadContextRequest } from '../threadContext.ts'
import {
  openCodeSupportsVerifiedContext,
  resolveOpenCodeAutomaticCompaction
} from './openCodeContext.ts'
import { OpenCodeTurn } from './OpenCodeTurn.ts'
import {
  acpInitializeSchema,
  acpPermissionRequestSchema,
  acpSessionResumeSchema,
  acpSessionSchema,
  acpSessionUpdateSchema
} from './openCodeProtocol.ts'

const requestTimeoutMs = 30_000

interface OpenCodeThread {
  id: string
  cwd: string
  sandbox: RuntimeSandbox
  /** Sent once, ahead of the first prompt of a new session; resumed sessions already hold them. */
  instructions?: string
  /** The model currently active in the open session. */
  model?: string
  /** A requested model from `openThread` waiting to be applied before the next Turn. */
  pendingModel?: string
  /** When the session is deleted from OpenCode's own history, if Cubit does not keep it. */
  deleteAfter?: 'turn' | 'close'
  turn?: OpenCodeTurn
}

export interface OpenCodeProcessOptions {
  executable: string
  /** Arguments that come before those of every command. */
  args?: string[]
  env: NodeJS.ProcessEnv
}

/**
 * Translates OpenCode for Cubit over one `opencode acp` process. Each Thread is an OpenCode
 * session and each Turn is one ACP `session/prompt`.
 */
export class OpenCodeProcess extends RuntimeAdapter {
  /** Known once the process is connected. */
  version: string | null = null
  private readonly options: OpenCodeProcessOptions
  private readonly threads = new Map<string, OpenCodeThread>()
  private readonly contextScope = new AcpContextScope(this.contexts)
  private client?: Promise<AcpClient>

  constructor(options: OpenCodeProcessOptions) {
    super()
    this.options = options
  }

  // The ACP process starts on demand, also again after it exited.
  get running(): boolean {
    return !this.stopped
  }

  get busy(): boolean {
    return [...this.threads.values()].some(({ turn }) => turn?.active)
  }

  /** Starts `opencode acp` once and completes the ACP handshake. */
  connect(signal?: AbortSignal): Promise<AcpClient> {
    this.client ??= this.launch(signal).catch((error: unknown) => {
      this.client = undefined
      throw error
    })
    return this.client
  }

  async openThread(request: OpenThreadRequest, signal?: AbortSignal): Promise<OpenedThread> {
    await this.compactionEnd(request.threadId, signal)
    this.assertUsable(signal)
    const { cwd, sandbox, developerInstructions, threadId, singleTurn, temporary, model } = request
    const existing = threadId ? this.threads.get(threadId) : undefined
    if (existing?.turn?.active)
      throw new UserFacingError('OpenCode Thread already has an active Turn.')
    // A session this process already opened needs no resume.
    if (existing) {
      if (model) existing.pendingModel = model === existing.model ? undefined : model
      this.keepThread(Object.assign(existing, { cwd, sandbox }))
      return { id: existing.id, cwd }
    }
    let committed = false
    if (threadId) this.contextScope.beginResume(threadId)
    else this.contextScope.beginNew()
    try {
      const { id, model: sessionModel } = await this.openSession(threadId, cwd, signal)
      if (threadId) this.contextScope.commitResume(threadId, id, sessionModel ?? model)
      else this.contextScope.commitNew(id, sessionModel ?? model)
      committed = true
      this.keepThread({
        id,
        cwd,
        sandbox,
        model: sessionModel,
        pendingModel: model && model !== sessionModel ? model : undefined,
        instructions: threadId ? undefined : developerInstructions,
        deleteAfter: singleTurn ? 'turn' : temporary ? 'close' : undefined
      })
      return { id, cwd }
    } finally {
      if (threadId) this.contextScope.endResume(threadId, committed)
      else this.contextScope.endNew()
    }
  }

  /** Makes a Thread the last used one, and forgets the longest unused ones that can be resumed. */
  private keepThread(thread: OpenCodeThread): void {
    this.threads.delete(thread.id)
    this.threads.set(thread.id, thread)
    for (const idle of idleThreads(
      this.threads,
      ({ turn, instructions, deleteAfter }) => !turn && !instructions && !deleteAfter
    ))
      this.forgetThread(idle)
  }

  private forgetThread(id: string): void {
    this.threads.delete(id)
    this.contexts.close(id)
  }

  async readContext(request: ThreadContextRequest): Promise<ThreadContext> {
    this.assertUsable()
    const automatic = await resolveOpenCodeAutomaticCompaction(
      this.version,
      this.options.env,
      request.cwd
    )
    return acpThreadContext(this.contexts, request, {
      automatic,
      manual: this.manualCompaction(request.threadId)
    })
  }

  protected manualCompaction(threadId: string): RuntimeSupport {
    const known =
      this.contexts.compactionCommand(threadId) === 'supported' ||
      openCodeSupportsVerifiedContext(this.version)
    return known ? 'supported' : 'unknown'
  }

  protected override hasPendingInstructions(threadId: string): boolean {
    return !!this.threads.get(threadId)?.instructions
  }

  async startTurn(request: StartTurnRequest, signal?: AbortSignal): Promise<StartedTurn> {
    this.assertUsable(signal)
    const thread = this.threads.get(request.threadId)
    if (!thread) throw new UserFacingError('OpenCode Thread is not open.')
    if (thread.turn?.active)
      throw new UserFacingError('OpenCode Thread already has an active Turn.')
    const client = await this.connect(signal)
    const targetModel = request.model ?? thread.pendingModel
    if (targetModel && targetModel !== thread.model) {
      await client.request(
        'session/set_model',
        { sessionId: thread.id, modelId: targetModel },
        z.unknown(),
        requestTimeoutMs,
        signal
      )
      thread.model = targetModel
      thread.pendingModel = undefined
      this.contexts.selectModel(thread.id, targetModel)
    } else if (targetModel === thread.model) {
      thread.pendingModel = undefined
    }
    // Another Turn or a compaction can have started during the requests above.
    if (thread.turn) throw new UserFacingError('OpenCode Thread already has an active Turn.')
    const prompt = buildAcpPrompt(
      // OpenCode loads skills by name; their files may lie outside the workspace it may read.
      request.input.map((item) => (item.type === 'skill' ? { ...item, path: undefined } : item)),
      thread.instructions,
      request.outputSchema
    )
    thread.instructions = undefined
    const turn = new OpenCodeTurn({
      client,
      sessionId: thread.id,
      turnId: randomUUID(),
      cwd: thread.cwd,
      sandbox: request.sandbox ?? thread.sandbox,
      readableFiles: request.readableFiles,
      prompt,
      structuredOutput: Boolean(request.outputSchema),
      emit: (message) => {
        const completed = message.method === 'turn/completed'
        if (completed) {
          thread.turn = undefined
          this.onBusyChanged?.()
        }
        const handled = this.emit(message)
        if (completed && thread.deleteAfter === 'turn') this.deleteSession(thread.id)
        return handled
      }
    })
    thread.turn = turn
    this.onBusyChanged?.()
    return { id: turn.id, status: 'inProgress' }
  }

  async interruptTurn(threadId: string, turnId: string): Promise<void> {
    this.assertUsable()
    const turn = this.threads.get(threadId)?.turn
    if (turn?.id === turnId) turn.interrupt()
  }

  async closeThread(threadId: string): Promise<void> {
    this.assertUsable()
    const thread = this.threads.get(threadId)
    if (!thread || thread.turn?.active) return
    if (thread.deleteAfter) this.deleteSession(threadId)
    else this.forgetThread(threadId)
  }

  /** OpenCode loads the same personal and project `.claude/skills` as Claude Code. */
  async listSkills(cwd: string): Promise<RuntimeSkill[]> {
    this.assertUsable()
    return listClaudeSkills(cwd, join(homedir(), '.claude'))
  }

  approve(id: number | string): void {
    this.respond(id, true)
  }

  decline(id: number | string): void {
    this.respond(id, false)
  }

  async stop(): Promise<void> {
    this.stopped = true
    for (const { turn } of this.threads.values()) turn?.stop()
    this.threads.clear()
    this.contextScope.clear()
    this.version = null
    const client = await this.client?.catch(() => undefined)
    await client?.stop()
  }

  private async launch(signal?: AbortSignal): Promise<AcpClient> {
    const client = new AcpClient({
      name: 'OpenCode',
      executable: this.options.executable,
      args: [...(this.options.args ?? []), 'acp'],
      env: this.options.env,
      cwd: homedir(),
      onMessage: (message) => this.receive(message),
      // Its pending prompts reject, which fails their Turns. Sessions resume in a new process.
      onExit: () => {
        this.client = undefined
        this.version = null
        this.threads.clear()
        this.contextScope.clear()
      }
    })
    try {
      const { agentInfo } = await client.request(
        'initialize',
        { protocolVersion: 1, clientCapabilities: {} },
        acpInitializeSchema,
        requestTimeoutMs,
        signal
      )
      this.version = agentInfo?.version ?? null
      return client
    } catch (error) {
      await client.stop()
      throw error
    }
  }

  /** Removes a session from OpenCode's own history, for which ACP has no request. */
  private deleteSession(id: string): void {
    this.forgetThread(id)
    const { executable, args = [], env } = this.options
    // Best effort: after a failure, OpenCode only keeps listing the session.
    execFile(
      executable,
      [...args, 'session', 'delete', id],
      { env, cwd: homedir(), timeout: requestTimeoutMs, windowsHide: true },
      () => {}
    )
  }

  /** Resumes the given session, or creates one, and returns its id and active model. */
  private async openSession(
    resumed: string | undefined,
    cwd: string,
    signal?: AbortSignal
  ): Promise<{ id: string; model?: string }> {
    const client = await this.connect(signal)
    const params = { cwd, mcpServers: [] }
    if (!resumed) {
      const session = await client.request(
        'session/new',
        params,
        acpSessionSchema,
        requestTimeoutMs,
        signal
      )
      return { id: session.sessionId, model: acpSelectedModel(session.configOptions) }
    }
    const session = await client.request(
      'session/resume',
      { sessionId: resumed, ...params },
      acpSessionResumeSchema,
      requestTimeoutMs,
      signal
    )
    return { id: resumed, model: acpSelectedModel(session.configOptions) }
  }

  private receive({ method, id, params }: AcpIncomingMessage): boolean {
    if (method === 'session/update') {
      const parsed = acpSessionUpdateSchema.safeParse(params)
      if (parsed.success) {
        const { sessionId, update } = parsed.data
        const thread = this.threads.get(sessionId)
        this.contextScope.trackUpdate(sessionId, update, Boolean(thread))
        if (thread && update.sessionUpdate === 'config_option_update') {
          const nextModel = acpSelectedModel(update.configOptions)
          if (nextModel && nextModel !== thread.model) {
            thread.model = nextModel
            this.contexts.selectModel(sessionId, nextModel)
          }
        }
        thread?.turn?.update(update)
      }
      return true
    }
    if (method !== 'session/request_permission' || id === undefined) return false
    const parsed = acpPermissionRequestSchema.safeParse(params)
    const turn = parsed.success && this.threads.get(parsed.data.sessionId)?.turn
    // Without an active Turn, the client declines the request as unsupported.
    if (!turn || !turn.active) return false
    turn.requestPermission(id, parsed.data)
    return true
  }

  private respond(id: number | string, allow: boolean): void {
    for (const { turn } of this.threads.values()) if (turn?.respond(String(id), allow)) return
  }
}
