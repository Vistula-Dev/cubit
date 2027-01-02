import { z } from 'zod'
import { codexAllowanceSchema, type ProviderModel } from '../../../shared/providers.ts'
import type {
  AgentRuntimeProcess,
  OpenedThread,
  OpenThreadRequest,
  RuntimeMessageListener,
  StartedTurn,
  StartTurnRequest,
  SteerOutcome,
  SteerTurnRequest
} from '../AgentRuntimeProcess.ts'
import type { ProviderInspection } from '../Provider.ts'
import { OwnedProcess, type OwnedProcessOptions } from '../OwnedProcess.ts'
import { isNewerRelease } from '../ProviderUpdates.ts'
import {
  accountSchema,
  codexInitializeParams,
  emptyResultSchema,
  featuresSchema,
  initializeSchema,
  installedPluginSchema,
  loginStartSchema,
  skillsListSchema,
  threadItemsSchema,
  threadStartSchema,
  turnStartSchema,
  type RuntimeSkill
} from '../runtimeMessages.ts'
import { UserFacingError, userMessage } from '../../UserFacingError.ts'
import {
  compactionEnd,
  tokenReading,
  type CompactionOutcome,
  type RuntimeSupport,
  type ThreadContext,
  type ThreadContextRequest
} from '../threadContext.ts'
import { ContextMeasurements } from '../ContextMeasurements.ts'
import { CodexCompactions } from './CodexCompactions.ts'
import {
  codexContextMessageSchema,
  codexSteerRefusal,
  isUnknownCodexRequest,
  readCodexContextConfig,
  type CodexContextMessage
} from './codexContext.ts'
import { listCodexModels } from './codexModels.ts'
import { packageCacheEnvironment, preparePackageCaches } from './packageCaches.ts'

const requestTimeoutMs = 15_000
const shortTimeoutMs = 5000
const compactionTimeoutMs = 10 * 60 * 1000
// The oldest version known to compact on request. Others are asked, and may refuse.
const compactMinVersion = '0.180.0'
const threadMessageSchema = z.object({ params: z.object({ threadId: z.string() }) })

/** The Codex app-server, whose protocol is the one that Cubit uses for every runtime. */
export class CodexProcess implements AgentRuntimeProcess {
  /** Known once the connection is initialized. */
  version: string | null = null
  onBusyChanged?: () => void
  private readonly rpc: OwnedProcess
  /** The Threads with a Turn that is starting or running. */
  private readonly busyThreads = new Set<string>()
  private readonly contexts = new ContextMeasurements()
  private readonly compactions: CodexCompactions
  private readonly listeners = new Set<RuntimeMessageListener>()
  /** Whether this Codex took or refused a request to compact, once it was asked. */
  private compactsOnRequest?: boolean

  constructor(options: Omit<OwnedProcessOptions, 'output'>) {
    this.compactions = new CodexCompactions({
      report: (update) => void this.emit(update),
      // A refused interrupt leaves the compaction running, which then reports its own end.
      interrupt: (threadId, turnId) =>
        void this.interruptTurn(threadId, turnId).catch(() => undefined)
    })
    this.rpc = new OwnedProcess({
      ...options,
      output: 'rpc',
      onExit: () => {
        this.compactions.exited()
        options.onExit?.()
      }
    })
    this.rpc.onMessage((message) => {
      const { data } = threadMessageSchema.safeParse(message)
      // Asked first, because the message may be the one that ends the compaction.
      const compacting = !!data && !!this.compactions.ended(data.params.threadId)
      const parsed = codexContextMessageSchema.safeParse(message)
      if (parsed.success) this.receive(parsed.data)
      // Listeners would take the Turn of a compaction for one of their own.
      return compacting ? false : this.emit(message)
    })
  }

  private receive(message: CodexContextMessage): void {
    const { method, params } = message
    if (method === 'thread/tokenUsage/updated') {
      // Codex repeats the usage of an earlier Turn, maybe of another model, for a resumed Thread.
      if (!this.busyThreads.has(params.threadId)) return
      const { last, modelContextWindow } = params.tokenUsage
      this.contexts.report(params.threadId, {
        used: last.totalTokens,
        maximum: modelContextWindow ?? undefined
      })
      return
    }
    if (method === 'turn/completed') this.setBusy(params.threadId, false)
    this.compactions.receive(message)
  }

  private emit(message: unknown): boolean {
    let handled = false
    for (const listener of this.listeners) handled = listener(message) === true || handled
    return handled
  }

  private setBusy(threadId: string, busy: boolean): void {
    if (this.busyThreads.has(threadId) === busy) return
    if (busy) this.busyThreads.add(threadId)
    else this.busyThreads.delete(threadId)
    this.onBusyChanged?.()
  }

  get running(): boolean {
    return this.rpc.running
  }

  get busy(): boolean {
    return this.running && this.busyThreads.size > 0
  }

  onMessage(listener: RuntimeMessageListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  stop(): Promise<void> {
    return this.rpc.stop()
  }

  /** Must complete before any other request. */
  async initialize(signal: AbortSignal): Promise<void> {
    const { userAgent } = await this.rpc.request(
      'initialize',
      codexInitializeParams,
      initializeSchema,
      requestTimeoutMs,
      signal
    )
    this.version = userAgent.match(/\/([^\s]+)/)?.[1]?.slice(0, 200) ?? null
    this.rpc.send({ method: 'initialized' })
  }

  async useApiKey(apiKey: string, signal: AbortSignal): Promise<void> {
    await this.rpc.request(
      'account/login/start',
      { type: 'apiKey', apiKey },
      z.object({ type: z.literal('apiKey') }),
      requestTimeoutMs,
      signal
    )
  }

  /** Starts a ChatGPT sign-in and returns the page on which the user completes it. */
  async startLogin(signal: AbortSignal): Promise<string> {
    const { authUrl } = await this.rpc.request(
      'account/login/start',
      { type: 'chatgpt', useHostedLoginSuccessPage: true, appBrand: 'codex' },
      loginStartSchema,
      requestTimeoutMs,
      signal
    )
    return authUrl
  }

  async readAccount(
    signal: AbortSignal
  ): Promise<Pick<ProviderInspection, 'authenticated' | 'plan'>> {
    const { account, requiresOpenaiAuth } = await this.rpc.request(
      'account/read',
      {},
      accountSchema,
      requestTimeoutMs,
      signal
    )
    return { authenticated: !!account || !requiresOpenaiAuth, plan: account?.planType }
  }

  listModels(signal: AbortSignal): Promise<ProviderModel[]> {
    return listCodexModels(this.rpc, signal)
  }

  readAllowance(signal: AbortSignal): Promise<import('zod').z.infer<typeof codexAllowanceSchema>> {
    return this.rpc.request(
      'account/rateLimits/read',
      {},
      codexAllowanceSchema,
      shortTimeoutMs,
      signal
    )
  }

  async openThread(
    { threadId, temporary, singleTurn, ...options }: OpenThreadRequest,
    signal?: AbortSignal
  ): Promise<OpenedThread> {
    if (threadId) await compactionEnd(this.compactions.ended(threadId), signal)
    const { thread } = await this.rpc.request(
      threadId ? 'thread/resume' : 'thread/start',
      {
        serviceName: 'cubit',
        ...options,
        ...(threadId ? { threadId } : {}),
        ...(singleTurn ? { ephemeral: true } : {}),
        ...(temporary
          ? {
              config: temporary.config,
              ephemeral: true,
              personality: 'none',
              threadSource: temporary.source
            }
          : {
              config: { shell_environment_policy: { set: packageCacheEnvironment(options.cwd) } }
            })
      },
      threadStartSchema,
      requestTimeoutMs,
      signal
    )
    this.contexts.open(thread.id, options.model)
    return thread
  }

  async startTurn(
    { cwd, sandbox, metadata, ...options }: StartTurnRequest,
    signal?: AbortSignal
  ): Promise<StartedTurn> {
    const { threadId } = options
    if (this.compactions.ended(threadId))
      throw new UserFacingError('Codex is compacting this Thread.')
    // Set before the request, because the Turn can complete before its answer is read.
    this.setBusy(threadId, true)
    try {
      if (sandbox === 'workspace-write') await preparePackageCaches(cwd)
      this.contexts.selectModel(threadId, options.model)
      const { turn } = await this.rpc.request(
        'turn/start',
        {
          ...options,
          // Both sandboxes let Codex read every file, and its protocol does not know this field.
          readableFiles: undefined,
          ...(sandbox === 'read-only'
            ? { sandboxPolicy: { type: 'readOnly', networkAccess: false } }
            : {}),
          ...(sandbox === 'workspace-write'
            ? {
                sandboxPolicy: {
                  type: 'workspaceWrite',
                  writableRoots: [cwd],
                  // With `on-request` Codex would go online without asking.
                  networkAccess:
                    options.approvalPolicy === 'never' || options.approvalPolicy === 'untrusted',
                  excludeTmpdirEnvVar: true,
                  excludeSlashTmp: true
                }
              }
            : {}),
          ...(metadata ? { responsesapiClientMetadata: metadata } : {})
        },
        turnStartSchema,
        requestTimeoutMs,
        signal
      )
      if (turn.status !== 'inProgress') this.setBusy(threadId, false)
      return turn
    } catch (error) {
      this.setBusy(threadId, false)
      throw error
    }
  }

  async steerTurn({ threadId, turnId, input }: SteerTurnRequest): Promise<SteerOutcome> {
    try {
      await this.rpc.request(
        'turn/steer',
        { threadId, expectedTurnId: turnId, input },
        // Any answer but an error means that Codex took the input.
        z.unknown(),
        requestTimeoutMs
      )
      return 'accepted'
    } catch (error) {
      const refusal = codexSteerRefusal(error)
      if (!refusal) throw error
      return refusal
    }
  }

  async interruptTurn(threadId: string, turnId: string): Promise<void> {
    await this.rpc.request(
      'turn/interrupt',
      { threadId, turnId },
      emptyResultSchema,
      shortTimeoutMs
    )
  }

  async closeThread(threadId: string): Promise<void> {
    this.compactions.cancel(threadId)
    await this.compactions.ended(threadId)
    await this.rpc.request('thread/unsubscribe', { threadId }, emptyResultSchema, shortTimeoutMs)
    this.contexts.close(threadId)
  }

  private get manualCompaction(): RuntimeSupport {
    if (this.compactsOnRequest === false) return 'unsupported'
    const known =
      this.compactsOnRequest ||
      this.version === compactMinVersion ||
      isNewerRelease(compactMinVersion, this.version ?? '')
    return known ? 'supported' : 'unknown'
  }

  async readContext(
    { threadId, cwd, model }: ThreadContextRequest,
    signal?: AbortSignal
  ): Promise<ThreadContext> {
    const config = await readCodexContextConfig(this.rpc, cwd, signal)
    const { maximum, used } = this.contexts.read(threadId, model)
    return {
      // With a configured window, Codex reports that one instead of what the model can hold.
      maximum: tokenReading(config.window ? null : maximum),
      configured: tokenReading(config.window),
      // Codex may lower the configured limit, and does not report its own default.
      threshold: tokenReading(config.compactionLimit, 'estimated'),
      used: tokenReading(used),
      compaction: {
        automatic: 'supported',
        manual: this.manualCompaction,
        background: 'unknown'
      }
    }
  }

  async compactThread(
    { threadId }: ThreadContextRequest,
    signal?: AbortSignal
  ): Promise<CompactionOutcome> {
    if (signal?.aborted) return { status: 'cancelled' }
    if (this.compactsOnRequest === false) return { status: 'unsupported' }
    if (this.busyThreads.has(threadId))
      return { status: 'failed', message: 'Codex Thread already has an active Turn.' }
    this.setBusy(threadId, true)
    const outcome = this.compactions.expect(threadId)
    const cancel = (): void => this.compactions.cancel(threadId)
    signal?.addEventListener('abort', cancel, { once: true })
    const deadline = setTimeout(cancel, compactionTimeoutMs)
    // Its messages tell how the compaction ends. Without a refusal, Codex may have accepted it.
    this.rpc
      .request('thread/compact/start', { threadId }, emptyResultSchema, compactionTimeoutMs)
      .then(
        () => (this.compactsOnRequest = true),
        (error: unknown) => {
          if (isUnknownCodexRequest(error)) this.compactsOnRequest = false
          this.compactions.finish(
            threadId,
            this.compactsOnRequest === false
              ? { status: 'unsupported' }
              : {
                  status: 'failed',
                  message: userMessage(error, 'Codex could not compact the Thread.')
                }
          )
        }
      )
    try {
      return await outcome
    } finally {
      clearTimeout(deadline)
      signal?.removeEventListener('abort', cancel)
      this.setBusy(threadId, false)
    }
  }

  async listSkills(cwd: string, reload: boolean): Promise<RuntimeSkill[]> {
    const list = async (forceReload: boolean): Promise<RuntimeSkill[]> => {
      const { data } = await this.rpc.request(
        'skills/list',
        { cwds: [cwd], forceReload },
        skillsListSchema
      )
      return data.find((entry) => entry.cwd === cwd)?.skills ?? []
    }
    const skills = await list(reload)
    const hydrated = skills.some(({ name }) => name === 'superpowers:brainstorming')
    return !hydrated && (await this.hydratePluginSkills()) ? list(true).catch(() => skills) : skills
  }

  async supportsDelegation(): Promise<boolean> {
    try {
      let cursor: string | undefined
      for (let page = 0; page < 10; page++) {
        const result = await this.rpc.request(
          'experimentalFeature/list',
          { limit: 100, ...(cursor ? { cursor } : {}) },
          featuresSchema,
          1500
        )
        if (
          result.data.some(
            ({ name, enabled, stage }) =>
              ['multi_agent', 'multi_agent_v2'].includes(name) && enabled && stage !== 'removed'
          )
        )
          return true
        if (!result.nextCursor) break
        cursor = result.nextCursor
      }
    } catch {
      // Older versions cannot attest to delegation support; keep dependent methods blocked.
    }
    return false
  }

  async readThreadItems(threadId: string): Promise<unknown[][]> {
    const { thread } = await this.rpc.request(
      'thread/read',
      { threadId, includeTurns: true },
      threadItemsSchema
    )
    return thread.turns.map(({ items }) => items)
  }

  approve(id: number | string): void {
    this.rpc.reply({ id, result: { decision: 'accept' } })
  }

  decline(id: number | string): void {
    this.rpc.reply({ id, result: { decision: 'decline' } })
  }

  declineElicitation(id: number | string): void {
    this.rpc.reply({ id, result: { action: 'decline', content: null } })
  }

  /** Reading the installed plugin hydrates its native catalog on a fresh CLI connection. */
  private async hydratePluginSkills(): Promise<boolean> {
    try {
      const { plugin } = await this.rpc.request(
        'plugin/read',
        { remoteMarketplaceName: 'openai-curated-remote', pluginName: 'superpowers' },
        installedPluginSchema,
        shortTimeoutMs
      )
      return plugin.summary.installed && plugin.summary.enabled
    } catch {
      // The native catalog stays usable when the optional plugin or endpoint is unavailable.
      return false
    }
  }
}
