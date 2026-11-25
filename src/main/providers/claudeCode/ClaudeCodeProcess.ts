import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { ProviderModel } from '../../../shared/providers.ts'
import type { AgentRuntimeProcess, RuntimeMessageListener } from '../AgentRuntimeProcess.ts'
import { ClaudeCodeTurn, type ClaudeSandbox } from './ClaudeCodeTurn.ts'
import { listClaudeSkills } from './claudeCodeSkills.ts'

const efforts = ['low', 'medium', 'high', 'xhigh', 'max']
const capabilities = {
  images: true,
  fileReferences: true,
  imageMimeTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
  maxContextTokens: null,
  configuredContextTokens: null
}
// Claude Code resolves these aliases to the newest model of each family available to the account.
export const claudeCodeModels: ProviderModel[] = [
  ['fable', 'Fable'],
  ['opus', 'Opus'],
  ['sonnet', 'Sonnet'],
  ['haiku', 'Haiku']
].map(([id, name]) => ({
  id,
  name,
  efforts,
  defaultEffort: null,
  thinking: true,
  capabilities
}))

// Tools that need an interactive Claude Code terminal or act outside the Cubit worktree.
const unsupportedTools = [
  'AskUserQuestion',
  'EnterPlanMode',
  'ExitPlanMode',
  'EnterWorktree',
  'ExitWorktree',
  'CronCreate',
  'CronDelete',
  'ScheduleWakeup',
  'RemoteTrigger',
  'PushNotification'
]
const readOnlyTools = ['Read', 'Glob', 'Grep', 'Skill', 'Task']

const sandboxSchema = z.enum(['read-only', 'workspace-write', 'danger-full-access'])
const threadParamsSchema = z.object({
  cwd: z.string().min(1).max(4096),
  sandbox: sandboxSchema.optional(),
  developerInstructions: z.string().max(200_000).optional(),
  ephemeral: z.boolean().nullish()
})
const resumeParamsSchema = threadParamsSchema.extend({ threadId: z.uuid() })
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
  effort: z.string().min(1).max(100).optional(),
  sandboxPolicy: z
    .object({ type: z.enum(['readOnly', 'workspaceWrite', 'dangerFullAccess']) })
    .optional(),
  outputSchema: z.record(z.string(), z.unknown()).optional()
})
const threadIdSchema = z.object({ threadId: z.string() })
const interruptSchema = threadIdSchema.extend({ turnId: z.string() })
const skillsParamsSchema = z.object({ cwds: z.array(z.string().min(1).max(4096)).max(100) })

interface ClaudeThread {
  id: string
  cwd: string
  sandbox: ClaudeSandbox
  instructions?: string
  // Whether Claude Code already persisted this session, so later Turns resume it.
  started: boolean
  // Kept out of Claude Code's session history; such Threads hold a single Turn.
  ephemeral: boolean
  turn?: ClaudeCodeTurn
}

export interface ClaudeCodeProcessOptions {
  executable: string
  env: NodeJS.ProcessEnv
  configDirectory: string
  /** Read per Turn so a settings change applies to the next Turn. */
  removeAgentCredits?: () => boolean
}

// `attribution` replaces the deprecated `includeCoAuthoredBy`; both cover older CLIs.
const noAgentCredits = JSON.stringify({
  attribution: { commit: '', pr: '' },
  includeCoAuthoredBy: false
})

/**
 * Presents Claude Code as a Codex app-server runtime. Each Thread is a Claude Code session and
 * each Turn runs one `claude --print` process in stream-json mode.
 */
export class ClaudeCodeProcess implements AgentRuntimeProcess {
  private readonly options: ClaudeCodeProcessOptions
  private readonly threads = new Map<string, ClaudeThread>()
  private readonly listeners = new Set<RuntimeMessageListener>()
  private stopped = false

  constructor(options: ClaudeCodeProcessOptions) {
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
    const result = schema.safeParse(await this.handle(method, params))
    if (!result.success) throw new Error('Provider response did not match the expected protocol.')
    return result.data
  }

  approve(id: number | string): void {
    this.respond(id, true)
  }

  decline(id: number | string): void {
    this.respond(id, false)
  }

  // Claude Code has no MCP elicitation channel in print mode, so no elicitation is ever pending.
  acceptElicitation(): void {
    return
  }

  declineElicitation(): void {
    return
  }

  async stop(): Promise<void> {
    this.stopped = true
    await Promise.all([...this.threads.values()].map(({ turn }) => turn?.stop()))
    this.threads.clear()
  }

  private respond(id: number | string, allow: boolean): void {
    for (const { turn } of this.threads.values()) if (turn?.respond(String(id), allow)) return
  }

  private emit(message: object): boolean {
    let handled = false
    for (const listener of this.listeners) handled = listener(message) === true || handled
    return handled
  }

  private async handle(method: string, params: object): Promise<unknown> {
    switch (method) {
      case 'thread/start':
        return this.openThread(threadParamsSchema.parse(params), randomUUID(), false)
      case 'thread/resume': {
        const resume = resumeParamsSchema.parse(params)
        return this.openThread(resume, resume.threadId, true)
      }
      case 'turn/start':
        return this.startTurn(turnParamsSchema.parse(params))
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
        const { cwds } = skillsParamsSchema.parse(params)
        return {
          data: await Promise.all(
            cwds.map((cwd) => listClaudeSkills(cwd, this.options.configDirectory))
          )
        }
      }
      case 'experimentalFeature/list':
        // Claude Code delegates natively through its Task tool.
        return { data: [{ name: 'multi_agent', enabled: true, stage: 'stable' }], nextCursor: null }
      default:
        throw new Error('Claude Code does not support this request.')
    }
  }

  private openThread(
    params: z.infer<typeof threadParamsSchema>,
    id: string,
    resumed: boolean
  ): { thread: { id: string; cwd: string } } {
    const existing = this.threads.get(id)
    if (existing?.turn?.active) throw new Error('Claude Code Thread already has an active Turn.')
    this.threads.set(id, {
      id,
      cwd: params.cwd,
      sandbox: params.sandbox ?? 'read-only',
      instructions: params.developerInstructions || undefined,
      started: existing?.started ?? resumed,
      ephemeral: params.ephemeral ?? existing?.ephemeral ?? false
    })
    return { thread: { id, cwd: params.cwd } }
  }

  private startTurn(params: z.infer<typeof turnParamsSchema>): {
    turn: { id: string; status: 'inProgress'; error: null }
  } {
    const thread = this.threads.get(params.threadId)
    if (!thread) throw new Error('Claude Code Thread is not open.')
    if (thread.turn?.active) throw new Error('Claude Code Thread already has an active Turn.')
    const sandbox: ClaudeSandbox =
      params.sandboxPolicy?.type === 'readOnly'
        ? 'read-only'
        : params.sandboxPolicy?.type === 'workspaceWrite'
          ? 'workspace-write'
          : params.sandboxPolicy?.type === 'dangerFullAccess'
            ? 'danger-full-access'
            : thread.sandbox
    const args = [
      '--print',
      '--verbose',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--include-partial-messages',
      '--permission-prompt-tool',
      'stdio',
      // Explicit so personal settings such as bypassPermissions never skip Cubit's approvals.
      '--permission-mode',
      'default',
      ...(thread.started ? ['--resume', thread.id] : ['--session-id', thread.id]),
      ...(thread.ephemeral ? ['--no-session-persistence'] : []),
      ...(this.options.removeAgentCredits?.() ? ['--settings', noAgentCredits] : []),
      '--disallowedTools',
      unsupportedTools.join(','),
      ...(sandbox === 'read-only' ? ['--tools', readOnlyTools.join(',')] : []),
      ...(params.model ? ['--model', params.model] : []),
      ...(params.effort ? ['--effort', params.effort] : []),
      ...(thread.instructions ? ['--append-system-prompt', thread.instructions] : []),
      ...(params.outputSchema ? ['--json-schema', JSON.stringify(params.outputSchema)] : [])
    ]
    const turn = new ClaudeCodeTurn({
      executable: this.options.executable,
      args,
      env: this.options.env,
      cwd: thread.cwd,
      threadId: thread.id,
      turnId: randomUUID(),
      sandbox,
      content: turnContent(params.input),
      structuredOutput: Boolean(params.outputSchema),
      emit: (message) => this.emit(message),
      onSessionStarted: () => {
        thread.started = true
      }
    })
    thread.turn = turn
    return { turn: { id: turn.id, status: 'inProgress', error: null } }
  }
}

function turnContent(input: z.infer<typeof turnParamsSchema>['input']): object[] {
  const skills = input.flatMap((item) => (item.type === 'skill' ? [item.name] : []))
  const content: object[] = skills.length
    ? [
        {
          type: 'text',
          text: `Use these skills for this request, invoking each with the Skill tool: ${skills.join(', ')}`
        }
      ]
    : []
  for (const item of input) {
    if (item.type === 'text' && item.text) content.push({ type: 'text', text: item.text })
    if (item.type !== 'image') continue
    const image = item.url.match(/^data:(image\/[\w.+-]+);base64,(.+)$/)
    if (image)
      content.push({
        type: 'image',
        source: { type: 'base64', media_type: image[1], data: image[2] }
      })
  }
  return content
}
