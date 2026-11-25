import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import type { AgentRuntimeProcess, RuntimeMessageListener } from '../AgentRuntimeProcess.ts'
import { OwnedProcess } from '../OwnedProcess.ts'
import type { ClaudeSandbox } from '../claudeCode/ClaudeCodeTurn.ts'
import { listClaudeSkills } from '../claudeCode/claudeCodeSkills.ts'
import { OpenCodeTurn } from './OpenCodeTurn.ts'
import {
  acpEmptySchema,
  acpInitializeSchema,
  acpPermissionRequestSchema,
  acpSessionSchema,
  acpSessionUpdateSchema
} from './openCodeProtocol.ts'

// OpenCode runs edits and commands without asking by default. Inline config overrides a
// project's opencode.json, so every write and command reaches Cubit's approval flow.
export const openCodeConfig = JSON.stringify({
  permission: { edit: 'ask', bash: 'ask', webfetch: 'ask', external_directory: 'ask' }
})

const sandboxSchema = z.enum(['read-only', 'workspace-write', 'danger-full-access'])
const threadParamsSchema = z.object({
  cwd: z.string().min(1).max(4096),
  sandbox: sandboxSchema.optional(),
  developerInstructions: z.string().max(200_000).optional(),
  ephemeral: z.boolean().nullish()
})
const resumeParamsSchema = threadParamsSchema.extend({ threadId: z.string().min(1).max(500) })
const inputSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string() }),
  z.object({ type: z.literal('image'), url: z.string() }),
  z.object({ type: z.literal('skill'), name: z.string().min(1).max(200) }),
  z.object({ type: z.literal('audio') }).passthrough()
])
const turnParamsSchema = z.object({
  threadId: z.string(),
  input: z.array(inputSchema).max(1000),
  model: z.string().min(1).max(200).optional(),
  sandboxPolicy: z
    .object({ type: z.enum(['readOnly', 'workspaceWrite', 'dangerFullAccess']) })
    .optional(),
  outputSchema: z.record(z.string(), z.unknown()).optional()
})
const threadIdSchema = z.object({ threadId: z.string() })
const interruptSchema = threadIdSchema.extend({ turnId: z.string() })
const skillsParamsSchema = z.object({ cwds: z.array(z.string().min(1).max(4096)).max(100) })

interface OpenCodeThread {
  id: string
  cwd: string
  sandbox: ClaudeSandbox
  // Sent once, ahead of the first prompt of a new session; resumed sessions already hold them.
  instructions?: string
  model?: string
  // Deleted from OpenCode's session history once its single Turn finishes.
  ephemeral: boolean
  turn?: OpenCodeTurn
}

export interface OpenCodeProcessOptions {
  executable: string
  env: NodeJS.ProcessEnv
}

/**
 * Presents OpenCode as a Codex app-server runtime over one `opencode acp` process. Each Thread
 * is an OpenCode session and each Turn is one ACP `session/prompt`.
 */
export class OpenCodeProcess implements AgentRuntimeProcess {
  private readonly options: OpenCodeProcessOptions
  private readonly threads = new Map<string, OpenCodeThread>()
  private readonly listeners = new Set<RuntimeMessageListener>()
  private child?: Promise<OwnedProcess>
  private stopped = false
  version: string | null = null

  constructor(options: OpenCodeProcessOptions) {
    this.options = options
  }

  get running(): boolean {
    return !this.stopped
  }

  get busy(): boolean {
    return [...this.threads.values()].some(({ turn }) => turn?.active)
  }

  onMessage(listener: RuntimeMessageListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  async request<T>(
    method: string,
    params: object,
    schema: z.ZodType<T>,
    _timeout?: number,
    signal?: AbortSignal
  ): Promise<T> {
    if (signal?.aborted) throw new Error('Provider operation cancelled.')
    if (this.stopped) throw new Error('Provider is stopped.')
    const result = schema.safeParse(await this.handle(method, params, signal))
    if (!result.success) throw new Error('Provider response did not match the expected protocol.')
    return result.data
  }

  approve(id: number | string): void {
    this.respond(id, true)
  }

  decline(id: number | string): void {
    this.respond(id, false)
  }

  // ACP has no MCP elicitation channel, so no elicitation is ever pending.
  acceptElicitation(): void {
    return
  }

  declineElicitation(): void {
    return
  }

  async stop(): Promise<void> {
    this.stopped = true
    for (const { turn } of this.threads.values()) turn?.stop()
    this.threads.clear()
    const child = await this.child?.catch(() => undefined)
    await child?.stop()
  }

  /** Removes a session from OpenCode's history; ACP has no request for it. */
  private deleteSession(id: string): void {
    this.threads.delete(id)
    // Best effort: a failure only leaves the session listed in OpenCode.
    execFile(
      this.options.executable,
      ['session', 'delete', id],
      { env: this.options.env, cwd: homedir(), timeout: 30000, windowsHide: true },
      () => undefined
    )
  }

  /** Starts `opencode acp` once and completes the ACP handshake. */
  connect(signal?: AbortSignal): Promise<OwnedProcess> {
    this.child ??= this.launch(signal).catch((error: unknown) => {
      this.child = undefined
      throw error
    })
    return this.child
  }

  private async launch(signal?: AbortSignal): Promise<OwnedProcess> {
    const child = new OwnedProcess(
      this.options.executable,
      ['acp'],
      this.options.env,
      homedir(),
      true,
      // Its pending prompts reject, which fails their Turns. Sessions resume in a new process.
      () => {
        this.child = undefined
        this.threads.clear()
      }
    )
    child.onMessage((message) => this.receive(message))
    try {
      const initialized = await child.request(
        'initialize',
        { protocolVersion: 1, clientCapabilities: {} },
        acpInitializeSchema,
        30000,
        signal
      )
      this.version = initialized.agentInfo?.version?.slice(0, 200) ?? null
      return child
    } catch (error) {
      await child.stop()
      throw error
    }
  }

  private receive(message: unknown): boolean {
    const update = acpSessionUpdateSchema.safeParse(message)
    if (update.success) {
      this.threads.get(update.data.params.sessionId)?.turn?.update(update.data.params.update)
      return true
    }
    const permission = acpPermissionRequestSchema.safeParse(message)
    if (!permission.success) return false
    const turn = this.threads.get(permission.data.params.sessionId)?.turn
    // Without an active Turn, OwnedProcess declines the request as unsupported.
    if (!turn?.active) return false
    turn.permission(permission.data)
    return true
  }

  private respond(id: number | string, allow: boolean): void {
    for (const { turn } of this.threads.values()) if (turn?.respond(String(id), allow)) return
  }

  private emit(message: object): boolean {
    let handled = false
    for (const listener of this.listeners) handled = listener(message) === true || handled
    return handled
  }

  private async handle(method: string, params: object, signal?: AbortSignal): Promise<unknown> {
    switch (method) {
      case 'thread/start': {
        const thread = threadParamsSchema.parse(params)
        const child = await this.connect(signal)
        const { sessionId } = await child.request(
          'session/new',
          { cwd: thread.cwd, mcpServers: [] },
          acpSessionSchema,
          30000,
          signal
        )
        return this.openThread(thread, sessionId, thread.developerInstructions)
      }
      case 'thread/resume': {
        const thread = resumeParamsSchema.parse(params)
        const existing = this.threads.get(thread.threadId)
        if (existing?.turn?.active) throw new Error('OpenCode Thread already has an active Turn.')
        // A session this process already opened needs no resume.
        if (!existing) {
          const child = await this.connect(signal)
          await child.request(
            'session/resume',
            { sessionId: thread.threadId, cwd: thread.cwd, mcpServers: [] },
            acpEmptySchema,
            30000,
            signal
          )
        }
        return this.openThread(thread, thread.threadId, existing?.instructions)
      }
      case 'turn/start':
        return this.startTurn(turnParamsSchema.parse(params), signal)
      case 'turn/interrupt': {
        const { threadId, turnId } = interruptSchema.parse(params)
        const turn = this.threads.get(threadId)?.turn
        if (turn?.id === turnId) turn.interrupt()
        return {}
      }
      case 'thread/unsubscribe': {
        const { threadId } = threadIdSchema.parse(params)
        if (!this.threads.get(threadId)?.turn?.active) this.threads.delete(threadId)
        return {}
      }
      case 'skills/list': {
        // OpenCode loads the same personal and project `.claude/skills` as Claude Code.
        const { cwds } = skillsParamsSchema.parse(params)
        const configDirectory = join(homedir(), '.claude')
        return {
          data: await Promise.all(cwds.map((cwd) => listClaudeSkills(cwd, configDirectory)))
        }
      }
      case 'experimentalFeature/list':
        // OpenCode delegates natively through its task tool.
        return { data: [{ name: 'multi_agent', enabled: true, stage: 'stable' }], nextCursor: null }
      default:
        throw new Error('OpenCode does not support this request.')
    }
  }

  private openThread(
    params: z.infer<typeof threadParamsSchema>,
    id: string,
    instructions: string | undefined
  ): { thread: { id: string; cwd: string } } {
    const existing = this.threads.get(id)
    this.threads.set(id, {
      id,
      cwd: params.cwd,
      sandbox: params.sandbox ?? 'read-only',
      instructions: instructions || undefined,
      model: existing?.model,
      ephemeral: params.ephemeral ?? existing?.ephemeral ?? false
    })
    return { thread: { id, cwd: params.cwd } }
  }

  private async startTurn(
    params: z.infer<typeof turnParamsSchema>,
    signal?: AbortSignal
  ): Promise<{ turn: { id: string; status: 'inProgress'; error: null } }> {
    const thread = this.threads.get(params.threadId)
    if (!thread) throw new Error('OpenCode Thread is not open.')
    if (thread.turn?.active) throw new Error('OpenCode Thread already has an active Turn.')
    const child = await this.connect(signal)
    if (params.model && params.model !== thread.model) {
      await child.request(
        'session/set_model',
        { sessionId: thread.id, modelId: params.model },
        acpEmptySchema,
        30000,
        signal
      )
      thread.model = params.model
    }
    const sandbox: ClaudeSandbox =
      params.sandboxPolicy?.type === 'readOnly'
        ? 'read-only'
        : params.sandboxPolicy?.type === 'workspaceWrite'
          ? 'workspace-write'
          : params.sandboxPolicy?.type === 'dangerFullAccess'
            ? 'danger-full-access'
            : thread.sandbox
    const prompt = turnPrompt(params.input, thread.instructions, params.outputSchema)
    thread.instructions = undefined
    const turn = new OpenCodeTurn({
      process: child,
      sessionId: thread.id,
      turnId: randomUUID(),
      cwd: thread.cwd,
      sandbox,
      prompt,
      structuredOutput: Boolean(params.outputSchema),
      emit: (message) => {
        const handled = this.emit(message)
        if (thread.ephemeral && 'method' in message && message.method === 'turn/completed')
          this.deleteSession(thread.id)
        return handled
      }
    })
    thread.turn = turn
    return { turn: { id: turn.id, status: 'inProgress', error: null } }
  }
}

/** Builds the ACP prompt: instructions, skill hints, user content, then any output contract. */
export function turnPrompt(
  input: z.infer<typeof turnParamsSchema>['input'],
  instructions?: string,
  outputSchema?: Record<string, unknown>
): object[] {
  const prompt: object[] = instructions ? [{ type: 'text', text: instructions }] : []
  const skills = input.flatMap((item) => (item.type === 'skill' ? [item.name] : []))
  if (skills.length)
    prompt.push({
      type: 'text',
      text: `Use these skills for this request, loading each with the skill tool: ${skills.join(', ')}`
    })
  for (const item of input) {
    if (item.type === 'text' && item.text) prompt.push({ type: 'text', text: item.text })
    if (item.type !== 'image') continue
    const image = item.url.match(/^data:(image\/[\w.+-]+);base64,(.+)$/)
    if (image) prompt.push({ type: 'image', mimeType: image[1], data: image[2] })
  }
  if (outputSchema)
    prompt.push({
      type: 'text',
      text: `Reply with only one JSON value, without prose or a code fence, that matches this JSON Schema:\n${JSON.stringify(outputSchema)}`
    })
  return prompt
}

/** Model ids from `opencode models`, which prints one `provider/model` per line. */
export function openCodeModelIds(stdout: string): string[] {
  const ids = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length <= 200 && /^[\w.@-]+\/\S+$/.test(line))
  return [...new Set(ids)].slice(0, 10000)
}
