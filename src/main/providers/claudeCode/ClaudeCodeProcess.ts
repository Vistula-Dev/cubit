import { UserFacingError } from '../../UserFacingError.ts'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { ProviderModel } from '../../../shared/providers.ts'
import type { AgentRuntimeProcess, RuntimeMessageListener } from '../AgentRuntimeProcess.ts'
import type { EmittedRuntimeMessage } from '../runtimeMessages.ts'
import {
  resolveRuntimeSandbox,
  runtimeInterruptSchema,
  runtimeSkillsParamsSchema,
  runtimeThreadIdSchema,
  runtimeThreadParamsSchema,
  runtimeTurnParamsSchema,
  type RuntimeSandbox
} from '../runtimeRequests.ts'
import { ClaudeCodeTurn } from './ClaudeCodeTurn.ts'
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

const resumeParamsSchema = runtimeThreadParamsSchema.extend({ threadId: z.uuid() })

interface ClaudeThread {
  id: string
  cwd: string
  sandbox: RuntimeSandbox
  instructions?: string
  // Whether Claude Code already persisted this session, so later Turns resume it.
  started: boolean
  turn?: ClaudeCodeTurn
}

export interface ClaudeCodeProcessOptions {
  executable: string
  /** Arguments that come before those of every Turn. */
  args?: string[]
  env: NodeJS.ProcessEnv
  configDirectory: string
}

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
    if (signal?.aborted) throw new UserFacingError('Provider operation cancelled.')
    if (this.stopped) throw new UserFacingError('Provider is stopped.')
    const result = schema.safeParse(await this.handle(method, params))
    if (!result.success)
      throw new UserFacingError('Provider response did not match the expected protocol.')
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

  private emit(message: EmittedRuntimeMessage): boolean {
    let handled = false
    for (const listener of this.listeners) handled = listener(message) === true || handled
    return handled
  }

  private async handle(method: string, params: object): Promise<unknown> {
    switch (method) {
      case 'thread/start':
        return this.openThread(runtimeThreadParamsSchema.parse(params), randomUUID(), false)
      case 'thread/resume': {
        const resume = resumeParamsSchema.parse(params)
        return this.openThread(resume, resume.threadId, true)
      }
      case 'turn/start':
        return this.startTurn(runtimeTurnParamsSchema.parse(params))
      case 'turn/interrupt': {
        const { threadId, turnId } = runtimeInterruptSchema.parse(params)
        const turn = this.threads.get(threadId)?.turn
        if (turn?.id === turnId) turn.interrupt()
        return {}
      }
      case 'thread/unsubscribe': {
        const { threadId } = runtimeThreadIdSchema.parse(params)
        if (!this.threads.get(threadId)?.turn?.active) this.threads.delete(threadId)
        return {}
      }
      case 'skills/list': {
        const { cwds } = runtimeSkillsParamsSchema.parse(params)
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
        throw new UserFacingError('Claude Code does not support this request.')
    }
  }

  private openThread(
    params: z.infer<typeof runtimeThreadParamsSchema>,
    id: string,
    resumed: boolean
  ): { thread: { id: string; cwd: string } } {
    const existing = this.threads.get(id)
    if (existing?.turn?.active)
      throw new UserFacingError('Claude Code Thread already has an active Turn.')
    this.threads.set(id, {
      id,
      cwd: params.cwd,
      sandbox: params.sandbox ?? 'read-only',
      instructions: params.developerInstructions || undefined,
      started: existing?.started ?? resumed
    })
    return { thread: { id, cwd: params.cwd } }
  }

  private startTurn(params: z.infer<typeof runtimeTurnParamsSchema>): {
    turn: { id: string; status: 'inProgress'; error: null }
  } {
    const thread = this.threads.get(params.threadId)
    if (!thread) throw new UserFacingError('Claude Code Thread is not open.')
    if (thread.turn?.active)
      throw new UserFacingError('Claude Code Thread already has an active Turn.')
    const sandbox: RuntimeSandbox = resolveRuntimeSandbox(params.sandboxPolicy, thread.sandbox)
    const args = [
      ...(this.options.args ?? []),
      '--print',
      '--verbose',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--include-partial-messages',
      '--permission-prompt-tool',
      'stdio',
      // Overrides a personal bypassPermissions mode. Tools that personal or project settings allow
      // by rule still run without asking Cubit.
      '--permission-mode',
      'default',
      ...(thread.started ? ['--resume', thread.id] : ['--session-id', thread.id]),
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

function turnContent(input: z.infer<typeof runtimeTurnParamsSchema>['input']): object[] {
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
