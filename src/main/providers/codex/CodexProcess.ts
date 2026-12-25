import { z } from 'zod'
import { allowanceSchema, type Allowance, type ProviderModel } from '../../../shared/providers.ts'
import type {
  AgentRuntimeProcess,
  OpenedThread,
  OpenThreadRequest,
  RuntimeMessageListener,
  StartedTurn,
  StartTurnRequest
} from '../AgentRuntimeProcess.ts'
import type { ProviderInspection } from '../Provider.ts'
import { OwnedProcess, type OwnedProcessOptions } from '../OwnedProcess.ts'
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
import { listCodexModels } from './codexModels.ts'
import { packageCacheEnvironment, preparePackageCaches } from './packageCaches.ts'

const requestTimeoutMs = 15_000
const shortTimeoutMs = 5000
const turnCompletedSchema = z.object({
  method: z.literal('turn/completed'),
  params: z.object({ threadId: z.string() })
})

/** The Codex app-server, whose protocol is the one that Cubit uses for every runtime. */
export class CodexProcess implements AgentRuntimeProcess {
  /** Known once the connection is initialized. */
  version: string | null = null
  onBusyChanged?: () => void
  private readonly rpc: OwnedProcess
  /** The Threads with a Turn that is starting or running. */
  private readonly busyThreads = new Set<string>()

  constructor(options: Omit<OwnedProcessOptions, 'output'>) {
    this.rpc = new OwnedProcess({ ...options, output: 'rpc' })
    this.rpc.onMessage((message) => {
      const completed = turnCompletedSchema.safeParse(message)
      if (completed.success) this.setBusy(completed.data.params.threadId, false)
    })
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
    return this.rpc.onMessage(listener)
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

  readAllowance(signal: AbortSignal): Promise<Allowance> {
    return this.rpc.request('account/rateLimits/read', {}, allowanceSchema, shortTimeoutMs, signal)
  }

  async openThread(
    { threadId, temporary, singleTurn, ...options }: OpenThreadRequest,
    signal?: AbortSignal
  ): Promise<OpenedThread> {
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
    return thread
  }

  async startTurn(
    { cwd, sandbox, metadata, ...options }: StartTurnRequest,
    signal?: AbortSignal
  ): Promise<StartedTurn> {
    if (sandbox === 'workspace-write') await preparePackageCaches(cwd)
    const { threadId } = options
    // Set before the request, because the Turn can complete before its answer is read.
    this.setBusy(threadId, true)
    const request = this.rpc.request(
      'turn/start',
      {
        ...options,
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
    try {
      const { turn } = await request
      if (turn.status !== 'inProgress') this.setBusy(threadId, false)
      return turn
    } catch (error) {
      this.setBusy(threadId, false)
      throw error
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
    await this.rpc.request('thread/unsubscribe', { threadId }, emptyResultSchema, shortTimeoutMs)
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
