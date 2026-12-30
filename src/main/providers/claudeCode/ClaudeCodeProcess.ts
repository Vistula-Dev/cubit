import { UserFacingError } from '../../UserFacingError.ts'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { ProviderModel } from '../../../shared/providers.ts'
import type {
  OpenedThread,
  OpenThreadRequest,
  RuntimeInput,
  RuntimeSandbox,
  StartedTurn,
  StartTurnRequest
} from '../AgentRuntimeProcess.ts'
import { idleThreads } from '../idleThreads.ts'
import { RuntimeAdapter } from '../RuntimeAdapter.ts'
import type { RuntimeSkill } from '../runtimeMessages.ts'
import type {
  CompactionOutcome,
  RuntimeSupport,
  ThreadContext,
  ThreadContextRequest
} from '../threadContext.ts'
import { ClaudeCodeTurn } from './ClaudeCodeTurn.ts'
import { claudeThreadContext } from './claudeCodeContext.ts'
import { ClaudeContextQuery } from './ClaudeContextQuery.ts'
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

interface ClaudeThread {
  id: string
  cwd: string
  sandbox: RuntimeSandbox
  model?: string
  instructions?: string
  // Whether Claude Code already persisted this session, so later Turns resume it.
  started: boolean
  singleTurn?: boolean
  turn?: ClaudeCodeTurn
}

export interface ClaudeCodeProcessOptions {
  executable: string
  /** Arguments that come before those of every Turn. */
  args?: string[]
  env: NodeJS.ProcessEnv
  configDirectory: string
  /** Read for every Turn, so a changed setting applies to the next one. */
  removeAgentCredits: () => boolean
}

// `attribution` replaced `includeCoAuthoredBy`, which older versions still need.
const withoutAgentCredits = JSON.stringify({
  attribution: { commit: '', pr: '' },
  includeCoAuthoredBy: false
})

/**
 * Translates Claude Code for Cubit. Each Thread is a Claude Code session and
 * each Turn runs one `claude --print` process in stream-json mode.
 */
export class ClaudeCodeProcess extends RuntimeAdapter {
  private readonly options: ClaudeCodeProcessOptions
  private readonly threads = new Map<string, ClaudeThread>()
  /** Turns whose process still runs, also after they completed. */
  private readonly runningTurns = new Set<ClaudeCodeTurn>()
  private readonly contextQueries = new Set<ClaudeContextQuery>()

  constructor(options: ClaudeCodeProcessOptions) {
    super()
    this.options = options
  }

  get running(): boolean {
    return !this.stopped
  }

  get busy(): boolean {
    return [...this.threads.values()].some(({ turn }) => turn?.active)
  }

  async interruptTurn(threadId: string, turnId: string): Promise<void> {
    this.assertUsable()
    const turn = this.threads.get(threadId)?.turn
    if (turn?.id === turnId) turn.interrupt()
  }

  async closeThread(threadId: string): Promise<void> {
    this.assertUsable()
    if (!this.threads.get(threadId)?.turn?.active) this.threads.delete(threadId)
  }

  async listSkills(cwd: string): Promise<RuntimeSkill[]> {
    this.assertUsable()
    return listClaudeSkills(cwd, this.options.configDirectory)
  }

  approve(id: number | string): void {
    this.respond(id, true)
  }

  decline(id: number | string): void {
    this.respond(id, false)
  }

  async stop(): Promise<void> {
    this.stopped = true
    await Promise.all(
      [...this.runningTurns, ...this.contextQueries].map((running) => running.stop())
    )
    this.threads.clear()
  }

  private respond(id: number | string, allow: boolean): void {
    for (const { turn } of this.threads.values()) if (turn?.respond(String(id), allow)) return
  }

  async openThread(request: OpenThreadRequest, signal?: AbortSignal): Promise<OpenedThread> {
    await this.compactionEnd(request.threadId, signal)
    this.assertUsable(signal)
    const id = request.threadId ? z.uuid().parse(request.threadId) : randomUUID()
    const existing = this.threads.get(id)
    if (existing?.turn?.active)
      throw new UserFacingError('Claude Code Thread already has an active Turn.')
    // Deleted first, so that the order of the Threads is the order in which they were last used.
    this.threads.delete(id)
    this.threads.set(id, {
      id,
      cwd: request.cwd,
      sandbox: request.sandbox,
      model: request.model,
      instructions: request.developerInstructions || undefined,
      started: existing?.started ?? !!request.threadId,
      singleTurn: request.singleTurn
    })
    for (const idle of idleThreads(this.threads, ({ started, turn }) => started && !turn))
      this.threads.delete(idle)
    return { id, cwd: request.cwd }
  }

  /** The arguments that decide what is in the context of a session. */
  private sessionArguments(
    thread: ClaudeThread,
    sandbox: RuntimeSandbox,
    model = thread.model
  ): string[] {
    return [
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
      ...(thread.singleTurn ? ['--no-session-persistence'] : []),
      ...(this.options.removeAgentCredits() ? ['--settings', withoutAgentCredits] : []),
      '--disallowedTools',
      unsupportedTools.join(','),
      ...(sandbox === 'read-only' ? ['--tools', readOnlyTools.join(',')] : []),
      ...(model ? ['--model', model] : []),
      ...(thread.instructions ? ['--append-system-prompt', thread.instructions] : [])
    ]
  }

  /** Asks a process of its own, so a Turn that runs meanwhile is not disturbed. */
  async readContext(
    { threadId, model }: ThreadContextRequest,
    signal?: AbortSignal
  ): Promise<ThreadContext> {
    this.assertUsable(signal)
    const thread = this.threads.get(threadId)
    if (!thread) throw new UserFacingError('Claude Code Thread is not open.')
    const { executable, env } = this.options
    const query = new ClaudeContextQuery({
      executable,
      args: [
        ...this.sessionArguments(thread, thread.sandbox, model),
        ...(thread.singleTurn ? [] : ['--no-session-persistence'])
      ],
      env,
      cwd: thread.cwd
    })
    this.contextQueries.add(query)
    try {
      return claudeThreadContext(await query.read(signal))
    } finally {
      this.contextQueries.delete(query)
    }
  }

  protected manualCompaction(): RuntimeSupport {
    return 'supported'
  }

  /** Claude Code also completes the command when there was nothing to compact. */
  protected override compactionOutcome(
    ...[turn, reported]: Parameters<RuntimeAdapter['compactionOutcome']>
  ): CompactionOutcome {
    return super.compactionOutcome(
      turn,
      reported ?? { status: 'failed', message: 'Claude Code did not compact the Thread.' }
    )
  }

  async startTurn(params: StartTurnRequest, signal?: AbortSignal): Promise<StartedTurn> {
    this.assertUsable(signal)
    const thread = this.threads.get(params.threadId)
    if (!thread) throw new UserFacingError('Claude Code Thread is not open.')
    if (thread.turn?.active)
      throw new UserFacingError('Claude Code Thread already has an active Turn.')
    const sandbox = params.sandbox ?? thread.sandbox
    thread.model = params.model ?? thread.model
    const args = [
      ...this.sessionArguments(thread, sandbox),
      ...(params.effort ? ['--effort', params.effort] : []),
      // Claude Code exits at startup when `$schema` names a draft it cannot resolve, such as 2020-12.
      ...(params.outputSchema
        ? ['--json-schema', JSON.stringify({ ...params.outputSchema, $schema: undefined })]
        : [])
    ]
    const turn = new ClaudeCodeTurn({
      executable: this.options.executable,
      args,
      env: { ...this.options.env, CLAUDE_CODE_ENTRYPOINT: 'cubit' },
      cwd: thread.cwd,
      threadId: thread.id,
      turnId: randomUUID(),
      sandbox,
      readableFiles: params.readableFiles,
      content: turnContent(params.input),
      structuredOutput: Boolean(params.outputSchema),
      emit: (message) => {
        if (message.method === 'turn/completed') {
          thread.turn = undefined
          this.onBusyChanged?.()
        }
        return this.emit(message)
      },
      onSessionStarted: () => {
        thread.started = true
      },
      onCompaction: (step) => this.reportCompaction(thread.id, step),
      onExit: (exited) => this.runningTurns.delete(exited)
    })
    this.runningTurns.add(turn)
    thread.turn = turn
    this.onBusyChanged?.()
    return { id: turn.id, status: 'inProgress' }
  }
}

function turnContent(input: RuntimeInput[]): object[] {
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
