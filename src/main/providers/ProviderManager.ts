import { execFile } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import type { AppSettings } from '../../shared/settings.ts'
import {
  agentRunSnapshotSchema,
  type AgentRunSnapshot,
  type DifficultyEstimateRunRequest,
  type ImplementationPlanRunRequest
} from '../../shared/agentRuns.ts'
import type { DifficultyEstimate } from '../../shared/difficultyEstimate.ts'
import type { ImplementationPlan } from '../../shared/implementationPlan.ts'
import {
  providerIds,
  providerNames,
  type Allowance,
  type ProviderConfig,
  type ProviderId,
  type ProviderStatus
} from '../../shared/providers.ts'
import { AgentRunManager } from '../agents/AgentRunManager.ts'
import {
  runCodexDifficultyEstimate,
  type CodexDifficultyEstimateResult
} from '../agents/CodexDifficultyEstimate.ts'
import { runCodexImplementationPlan } from '../agents/CodexImplementationPlan.ts'
import {
  startCodexReadOnlyProcess,
  type LocalModelMetadata
} from '../agents/CodexReadOnlyProcess.ts'
import type { AvailableModelTarget, ConversationModelTarget } from '../../shared/conversations.ts'
import type { CodexConnection } from '../conversations/CodexConversation.ts'
import type { AgentRuntimeProcess } from './AgentRuntimeProcess.ts'
import { AntigravityProcess } from './antigravity/AntigravityProcess.ts'
import { readAntigravityUsage } from './antigravity/antigravityUsage.ts'
import { ClaudeCodeProcess, claudeCodeModels } from './claudeCode/ClaudeCodeProcess.ts'
import { claudeAuthStatusSchema } from './claudeCode/claudeCodeProtocol.ts'
import { readClaudeCodeUsage } from './claudeCode/claudeCodeUsage.ts'
import { mergeAllowance, rateLimitsUpdatedSchema } from './allowance.ts'
import {
  antigravityEnvironment,
  claudeCodeEnvironment,
  discoverExecutable,
  expandPath,
  providerEnvironment
} from './discovery.ts'
import { OwnedProcess } from './OwnedProcess.ts'
import { findHarnessUpdate, installHarnessUpdate, type HarnessUpdate } from './HarnessUpdates.ts'
import { ProviderStore } from './ProviderStore.ts'
import {
  accountSchema,
  allowanceSchema,
  codexInitializeParams,
  initializeSchema,
  loginStartSchema,
  lmStudioModelsSchema,
  modelsPageSchema,
  ollamaModelsSchema,
  ollamaShowSchema,
  ollamaVersionSchema,
  openAiModelsSchema
} from './protocol.ts'

const allowanceRefreshMs = 15000

interface Runtime {
  status: Omit<
    ProviderStatus,
    'config' | 'running' | 'busy' | 'available' | 'update' | 'hasCredential' | 'secureStorage'
  >
  update?: HarnessUpdate
  process?: OwnedProcess
  controller?: AbortController
  operation?: Promise<void>
}

interface StartingRun {
  id: string
  workItemId?: string
  done: Promise<void>
}

type DifficultyEstimateSelection = DifficultyEstimateRunRequest & {
  cwd: string
  workItemName: string
  workItemDescription: string
}

type ImplementationPlanSelection = ImplementationPlanRunRequest & {
  cwd: string
  workItemName: string
  workItemDescription: string
  difficultyEstimate: DifficultyEstimate
  previousPlan?: ImplementationPlan
  rejectionComment?: string
}

type LocalProviderId = Exclude<ProviderId, 'codex' | 'claude' | 'antigravity'>
type AgentRunResult = DifficultyEstimate | ImplementationPlan
type AgentRunKind = 'difficulty_estimate' | 'implementation_plan'

function isLocalProvider(id: ProviderId): id is LocalProviderId {
  return id === 'ollama' || id === 'lmstudio'
}

function runtime(id: ProviderId): Runtime {
  return {
    status: {
      id,
      executable: null,
      health: 'unchecked',
      connection: 'stopped',
      version: null,
      authenticated: null,
      models: [],
      allowance: null,
      allowanceFailure: null,
      allowanceCheckedAt: null,
      lastFailure: null,
      checkedAt: null
    }
  }
}

export class ProviderManager {
  private agentRuns = new AgentRunManager<AgentRunResult, AgentRunKind>()
  private runtimes = Object.fromEntries(providerIds.map((id) => [id, runtime(id)])) as Record<
    ProviderId,
    Runtime
  >
  private store: ProviderStore
  private beforeShutdown: () => Promise<void> = async () => {}
  private hasActiveConversation: () => boolean = () => false
  private shuttingDown = false
  private startingRun: StartingRun | undefined
  private agentRunProvider: ProviderId | undefined
  private implementationRunId: string | undefined
  private difficultyEstimateTools = new Map<string, CodexDifficultyEstimateResult['toolCalls']>()
  private codexExitListeners = new Set<() => void>()
  private claudeCode: ClaudeCodeProcess | undefined
  private antigravityRuntime: AntigravityProcess | undefined

  constructor(store: ProviderStore) {
    this.store = store
  }

  setBeforeShutdown(callback: () => Promise<void>): void {
    this.beforeShutdown = callback
  }

  setConversationActivity(callback: () => boolean): void {
    this.hasActiveConversation = callback
  }

  statuses(): ProviderStatus[] {
    return this.store.redact(
      providerIds.map((id) => {
        const runtime = this.runtimes[id]
        const config = this.store.config(id)
        return {
          ...runtime.status,
          config,
          health: config.enabled ? runtime.status.health : 'disabled',
          running:
            (runtime.process?.running ?? false) ||
            (id === 'antigravity' && (this.antigravityRuntime?.running ?? false)) ||
            runtime.status.connection !== 'stopped',
          busy:
            !!runtime.operation ||
            (id === 'claude' && (this.claudeCode?.busy ?? false)) ||
            (id === 'antigravity' && (this.antigravityRuntime?.busy ?? false)),
          available: config.enabled && runtime.status.health === 'healthy',
          update: runtime.update
            ? { latest: runtime.update.latest, command: runtime.update.command }
            : null,
          hasCredential: id === 'codex' && this.store.hasCredential,
          secureStorage: this.store.secure
        }
      })
    )
  }

  conversationTargets(): AvailableModelTarget[] {
    return this.statuses().flatMap((status) =>
      status.available
        ? status.models.map((model) => ({
            providerId: status.id,
            modelId: model.id,
            name: `${model.name} · ${providerNames[status.id]}`,
            efforts: model.efforts,
            defaultEffort: model.defaultEffort,
            capabilities: model.capabilities
          }))
        : []
    )
  }

  defaultConversationTarget(): ConversationModelTarget | null {
    const provider =
      this.store.settings?.snapshot().settings['conversation.defaultProvider'] ?? 'codex'
    const config = this.store.config(provider)
    const available = this.conversationTargets().filter(({ providerId }) => providerId === provider)
    const target = available.find(({ modelId }) => modelId === config.model) ?? available[0]
    if (!target) return null
    return {
      providerId: target.providerId,
      modelId: target.modelId,
      effort:
        config.effort && target.efforts?.includes(config.effort)
          ? config.effort
          : target.defaultEffort
    }
  }

  private failure(runtime: Runtime, message: string): void {
    runtime.status.lastFailure = { message, at: new Date().toISOString() }
  }

  async configure(id: ProviderId, config: ProviderConfig): Promise<void> {
    await this.validateConfiguration(id, config)
    if (!this.store.settings) await this.prepareConfiguration(id, this.store.config(id), config)
    await this.store.configure(id, config)
    await this.discover(id)
  }

  async prepareSettings(previous: AppSettings, next: AppSettings): Promise<void> {
    const changed = providerIds.filter(
      (id) => JSON.stringify(previous.providers[id]) !== JSON.stringify(next.providers[id])
    )
    for (const id of changed) await this.validateConfiguration(id, next.providers[id])
    for (const id of changed)
      await this.prepareConfiguration(id, previous.providers[id], next.providers[id])
  }

  private async validateConfiguration(id: ProviderId, config: ProviderConfig): Promise<void> {
    const runtime = this.runtimes[id]
    if (this.shuttingDown || runtime.operation || this.governedRunActive)
      throw new Error('Provider is busy. Stop it before changing settings.')
    if (
      (id === 'codex' || id === 'claude' || id === 'antigravity') &&
      config.home &&
      (!isAbsolute(expandPath(config.home)) || !(await stat(expandPath(config.home))).isDirectory())
    )
      throw new Error(
        id === 'codex'
          ? 'Choose an existing absolute Codex home directory.'
          : id === 'claude'
            ? 'Choose an existing absolute Claude Code configuration directory.'
            : 'Choose an existing absolute Antigravity home directory.'
      )
    if (config.executable && !(await discoverExecutable(id, config.executable)))
      throw new Error(
        'Executable was not found. Choose a native executable or the Codex npm launcher.'
      )
    const model = runtime.status.models.find((model) => model.id === config.model)
    if (config.model && !model && config.model !== this.store.config(id).model)
      throw new Error('Refresh models before selecting one.')
    if (
      config.effort &&
      !model?.efforts?.includes(config.effort) &&
      (config.effort !== this.store.config(id).effort ||
        config.model !== this.store.config(id).model)
    )
      throw new Error('Choose a reasoning effort supported by the selected model.')
  }

  private async prepareConfiguration(
    id: ProviderId,
    previous: ProviderConfig,
    config: ProviderConfig
  ): Promise<void> {
    const runtime = this.runtimes[id]
    const reconnect =
      config.enabled !== previous.enabled ||
      config.executable !== previous.executable ||
      config.home !== previous.home ||
      config.port !== previous.port
    if (reconnect && this.hasActiveConversation())
      throw new Error('Provider is busy while a Conversation Turn is active.')
    if (reconnect) await this.stop(id)
    // Local models run through Codex, so Codex reconnects to their new location.
    if (reconnect && isLocalProvider(id)) await this.stop('codex')
    if (reconnect) runtime.status.models = []
  }

  agentRunSnapshots(): AgentRunSnapshot[] {
    return this.agentRuns.snapshots().map((snapshot) => agentRunSnapshotSchema.parse(snapshot))
  }

  onAgentRun(listener: (snapshot: AgentRunSnapshot) => void): () => void {
    return this.agentRuns.subscribe((snapshot) => listener(agentRunSnapshotSchema.parse(snapshot)))
  }

  difficultyEstimateToolCalls(runId: string): CodexDifficultyEstimateResult['toolCalls'] {
    return [...(this.difficultyEstimateTools.get(runId) ?? [])]
  }

  async startDifficultyEstimate(selection: DifficultyEstimateSelection): Promise<void> {
    if (this.shuttingDown) throw new Error('Application is shutting down.')
    if (this.startingRun || this.agentRuns.hasActiveRun || this.implementationRunId)
      throw new Error('An Agent Run is already active.')
    let started!: () => void
    const done = new Promise<void>((resolve) => {
      started = resolve
    })
    this.startingRun = { id: selection.runId, workItemId: selection.workItemId, done }
    try {
      const metadata = await this.localModel(selection)
      this.agentRunProvider = selection.provider
      this.difficultyEstimateTools.set(selection.runId, [])
      const run = this.agentRuns.start(
        'difficulty_estimate',
        selection.runId,
        selection.workItemId,
        (signal) => this.difficultyEstimate(selection, metadata, signal),
        'Difficulty estimate generation failed.'
      )
      void run.done.then(() => {
        if (this.agentRunProvider === selection.provider) this.agentRunProvider = undefined
      })
    } finally {
      this.startingRun = undefined
      started()
    }
  }

  async startImplementationPlan(selection: ImplementationPlanSelection): Promise<void> {
    if (this.shuttingDown) throw new Error('Application is shutting down.')
    if (this.startingRun || this.agentRuns.hasActiveRun)
      throw new Error('An Agent Run is already active.')
    let started!: () => void
    const done = new Promise<void>((resolve) => {
      started = resolve
    })
    this.startingRun = { id: selection.runId, workItemId: selection.workItemId, done }
    try {
      const metadata = await this.implementationPlanModel(selection)
      this.agentRunProvider = selection.target.providerId
      this.difficultyEstimateTools.set(selection.runId, [])
      const run = this.agentRuns.start(
        'implementation_plan',
        selection.runId,
        selection.workItemId,
        (signal) => this.implementationPlan(selection, metadata, signal),
        'Implementation plan generation failed.'
      )
      void run.done.then(() => {
        if (this.agentRunProvider === selection.target.providerId) this.agentRunProvider = undefined
      })
    } finally {
      this.startingRun = undefined
      started()
    }
  }

  claimImplementationRun(runId: string): void {
    if (
      this.shuttingDown ||
      this.startingRun ||
      this.agentRuns.hasActiveRun ||
      this.implementationRunId
    )
      throw new Error('An Agent Run is already active.')
    this.implementationRunId = runId
  }

  releaseImplementationRun(runId: string): void {
    if (this.implementationRunId === runId) this.implementationRunId = undefined
  }

  get governedRunActive(): boolean {
    return Boolean(this.implementationRunId)
  }

  async cancelAgentRun(runId: string): Promise<void> {
    const starting = this.startingRun
    if (starting?.id === runId) await starting.done
    this.agentRuns.cancel(runId)
  }

  async discardAgentRuns(workItemId: string): Promise<void> {
    const starting = this.startingRun
    if (starting?.workItemId === workItemId) await starting.done
    const run = this.agentRuns.latest(workItemId)
    this.agentRuns.discard(workItemId)
    if (run) this.difficultyEstimateTools.delete(run.runId)
  }

  async connectConversation(
    signal: AbortSignal,
    target: ConversationModelTarget | null
  ): Promise<CodexConnection> {
    if (!target) throw new Error('Select an available Model Target.')
    await this.check(target.providerId, true, signal)
    const status = this.statuses().find(({ id }) => id === target.providerId)
    const model = status?.models.find(({ id }) => id === target.modelId)
    if (!status?.available || !model) throw new Error('The selected Model Target is unavailable.')
    if (target.effort && !model.efforts?.includes(target.effort))
      throw new Error('The selected reasoning effort is unavailable.')
    if (target.providerId === 'claude')
      return {
        process: this.claudeProcess(),
        model: target.modelId,
        ...(target.effort ? { effort: target.effort } : {})
      }
    if (target.providerId === 'antigravity')
      return {
        process: this.antigravityProcess(),
        model: target.modelId,
        ...(target.effort ? { effort: target.effort } : {})
      }
    const process = await this.codexProcess(this.runtimes.codex, signal)
    return {
      process,
      model: target.modelId,
      ...(target.effort ? { effort: target.effort } : {}),
      modelProvider: target.providerId === 'codex' ? 'openai' : target.providerId
    }
  }

  onCodexExit(listener: () => void): () => void {
    this.codexExitListeners.add(listener)
    return () => this.codexExitListeners.delete(listener)
  }

  async login(signal = new AbortController().signal): Promise<string> {
    const process = await this.codexProcess(this.runtimes.codex, signal)
    const login = await process.request(
      'account/login/start',
      { type: 'chatgpt', useHostedLoginSuccessPage: true, appBrand: 'codex' },
      loginStartSchema,
      15000,
      signal
    )
    return login.authUrl
  }

  async discover(id: ProviderId): Promise<void> {
    const runtime = this.runtimes[id]
    runtime.status.executable = await discoverExecutable(id, this.store.config(id).executable)
    if (!runtime.status.executable) {
      runtime.status.health = 'unavailable'
      this.failure(runtime, 'Executable not found. Install the provider or select its executable.')
    } else if (runtime.status.health === 'unavailable') runtime.status.health = 'unchecked'
  }

  async check(id: ProviderId, start: boolean, externalSignal?: AbortSignal): Promise<void> {
    const runtime = this.runtimes[id]
    if (this.shuttingDown) throw new Error('Application is shutting down.')
    if (runtime.operation) return runtime.operation
    if (!this.store.config(id).enabled) return
    const controller = new AbortController()
    runtime.controller = controller
    const signal = externalSignal
      ? AbortSignal.any([controller.signal, externalSignal])
      : controller.signal
    const operation = (async () => {
      try {
        await this.discover(id)
        signal.throwIfAborted()
        if (id === 'codex') await this.codex(runtime, signal)
        else if (id === 'claude') await this.claude(runtime, signal)
        else if (id === 'antigravity') await this.antigravity(runtime, signal)
        else if (id === 'ollama') await this.ollama(runtime, signal, start)
        else await this.lmStudio(runtime, signal, start)
        signal.throwIfAborted()
        runtime.status.health = 'healthy'
      } catch (error) {
        if (!signal.aborted) {
          runtime.status.health = 'unavailable'
          runtime.status.allowance = null
          runtime.status.allowanceCheckedAt = null
          // All messages created here or in OwnedProcess are fixed, never provider output.
          this.failure(
            runtime,
            error instanceof Error && error.name === 'Error'
              ? error.message
              : 'Provider check failed. Verify its executable and local configuration.'
          )
          const child = runtime.process
          runtime.process = undefined
          await child?.stop()
          runtime.status.connection = 'stopped'
        } else if (externalSignal?.aborted && !controller.signal.aborted) {
          const child = runtime.process
          runtime.process = undefined
          await child?.stop()
          runtime.status.connection = 'stopped'
        }
      } finally {
        // A CLI that fails its check (e.g. signed out) can still be outdated.
        if (!signal.aborted) await this.findUpdate(id, runtime, signal)
        runtime.status.checkedAt = new Date().toISOString()
      }
    })()
    runtime.operation = operation
    try {
      await operation
    } finally {
      runtime.operation = undefined
      runtime.controller = undefined
    }
  }

  private launch(
    id: ProviderId,
    runtime: Runtime,
    args: string[],
    env: NodeJS.ProcessEnv
  ): OwnedProcess {
    if (!runtime.status.executable)
      throw new Error('Executable not found. Install the provider or select its executable.')
    const child = new OwnedProcess(
      runtime.status.executable,
      args,
      env,
      homedir(),
      id === 'codex',
      () => {
        if (id === 'codex') for (const listener of this.codexExitListeners) listener()
        if (runtime.process !== child) return
        runtime.status.connection = 'stopped'
        if (!runtime.controller?.signal.aborted && !this.shuttingDown) {
          runtime.status.health = 'unavailable'
          this.failure(runtime, 'Provider process exited. Refresh to reconnect.')
        }
      }
    )
    runtime.process = child
    runtime.status.connection = 'owned'
    return child
  }

  private async codex(runtime: Runtime, signal: AbortSignal): Promise<void> {
    const child = await this.codexProcess(runtime, signal)
    signal.throwIfAborted()
    const account = await child.request('account/read', {}, accountSchema, 15000, signal)
    runtime.status.authenticated = !!account.account || !account.requiresOpenaiAuth
    if (!runtime.status.authenticated)
      throw new Error(
        'Codex is not signed in. Run codex login for this Codex home, then refresh, or import an API key.'
      )
    const models: ProviderStatus['models'] = []
    const cursors = new Set<string>()
    let cursor: string | null | undefined
    do {
      signal.throwIfAborted()
      const page = await child.request(
        'model/list',
        { limit: 100, ...(cursor ? { cursor } : {}) },
        modelsPageSchema,
        15000,
        signal
      )
      models.push(
        ...page.data.map((model) => ({
          id: model.model,
          name: model.displayName,
          efforts: model.supportedReasoningEfforts.map((effort) => effort.reasoningEffort),
          defaultEffort: model.defaultReasoningEffort ?? null,
          thinking: null,
          capabilities: {
            // Codex documents text + image as the compatibility default for older catalogs.
            images: (model.inputModalities ?? ['text', 'image']).includes('image'),
            fileReferences: true,
            imageMimeTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
            maxContextTokens: null,
            configuredContextTokens: null
          }
        }))
      )
      cursor = page.nextCursor
      if (models.length > 10000 || (cursor && cursors.has(cursor)))
        throw new Error('Provider model pagination exceeded its limit.')
      if (cursor) cursors.add(cursor)
    } while (cursor)
    runtime.status.models = [...new Map(models.map((model) => [model.id, model])).values()]
    runtime.status.allowance = null
    runtime.status.allowanceCheckedAt = null
    await this.readAllowance('codex', signal)
  }

  /** Re-reads account limits of healthy providers without a full check; recent reads are reused. */
  async refreshAllowances(): Promise<void> {
    const signal = AbortSignal.timeout(20000)
    await Promise.all(
      (['codex', 'claude', 'antigravity'] as const).map((id) => {
        const { status, operation } = this.runtimes[id]
        const checkedAt = status.allowanceCheckedAt ? Date.parse(status.allowanceCheckedAt) : 0
        if (
          operation ||
          status.health !== 'healthy' ||
          !this.store.config(id).enabled ||
          Date.now() - checkedAt < allowanceRefreshMs
        )
          return undefined
        return this.readAllowance(id, signal).catch(() => undefined)
      })
    )
  }

  // A failed read keeps the last known limits; their read time shows how old they are.
  private async readAllowance(
    id: 'codex' | 'claude' | 'antigravity',
    signal: AbortSignal
  ): Promise<void> {
    const runtime = this.runtimes[id]
    try {
      let allowance: Allowance | null
      if (id === 'codex') {
        const child = runtime.process
        if (!child?.running) throw new Error()
        allowance = await child.request(
          'account/rateLimits/read',
          {},
          allowanceSchema,
          5000,
          signal
        )
      } else if (id === 'claude') {
        const executable = runtime.status.executable
        if (!executable) throw new Error()
        allowance = await readClaudeCodeUsage(
          executable,
          claudeCodeEnvironment(this.claudeConfigDirectory()),
          signal
        )
      } else {
        const executable = runtime.status.executable
        if (!executable) throw new Error()
        allowance = await readAntigravityUsage(
          executable,
          antigravityEnvironment(this.antigravityHomeDirectory()),
          signal
        )
      }
      runtime.status.allowance = allowance
      runtime.status.allowanceFailure = allowance
        ? null
        : `This ${providerNames[id]} account has no subscription limits.`
      runtime.status.allowanceCheckedAt = new Date().toISOString()
    } catch {
      signal.throwIfAborted()
      runtime.status.allowanceFailure =
        'Allowance information is unavailable for this account or provider version.'
    }
  }

  // Codex reports limit changes as it works; Claude Code Turns translate theirs into the same shape.
  private trackAllowance(id: 'codex' | 'claude', process: AgentRuntimeProcess): void {
    process.onMessage((message) => {
      const update = rateLimitsUpdatedSchema.safeParse(message)
      if (!update.success) return
      const { status } = this.runtimes[id]
      status.allowance = mergeAllowance(status.allowance, update.data.params.rateLimits, id)
      status.allowanceFailure = null
      status.allowanceCheckedAt = new Date().toISOString()
    })
  }

  private async codexProcess(runtime: Runtime, signal: AbortSignal): Promise<OwnedProcess> {
    if (runtime.process?.running) return runtime.process
    if (runtime.process) {
      const previous = runtime.process
      runtime.process = undefined
      await previous.stop()
    }
    const config = this.store.config('codex')
    const credential = this.store.credential()
    const args = ['app-server', '--listen', 'stdio://']
    // An imported API key is never written into Codex's own auth.json.
    if (credential) args.push('-c', 'cli_auth_credentials_store="ephemeral"')
    const child = this.launch('codex', runtime, args, {
      ...providerEnvironment(),
      ...(config.home ? { CODEX_HOME: expandPath(config.home) } : {})
    })
    this.trackAllowance('codex', child)
    const initialized = await child.request(
      'initialize',
      codexInitializeParams,
      initializeSchema,
      15000,
      signal
    )
    runtime.status.version = initialized.userAgent.match(/\/([^\s]+)/)?.[1]?.slice(0, 200) ?? null
    child.initialized()
    if (credential)
      await child.request(
        'account/login/start',
        { type: 'apiKey', apiKey: credential },
        z.object({ type: z.literal('apiKey') }),
        15000,
        signal
      )
    return child
  }

  private claudeConfigDirectory(): string | null {
    const { home } = this.store.config('claude')
    return home ? expandPath(home) : null
  }

  private claudeProcess(): ClaudeCodeProcess {
    if (this.claudeCode?.running) return this.claudeCode
    const executable = this.runtimes.claude.status.executable
    if (!executable)
      throw new Error('Executable not found. Install the provider or select its executable.')
    const configDirectory = this.claudeConfigDirectory()
    this.claudeCode = new ClaudeCodeProcess({
      executable,
      env: claudeCodeEnvironment(configDirectory),
      configDirectory: configDirectory ?? join(homedir(), '.claude')
    })
    this.trackAllowance('claude', this.claudeCode)
    this.runtimes.claude.status.connection = 'owned'
    return this.claudeCode
  }

  private claudeCommand(args: string[], signal: AbortSignal): Promise<string> {
    const executable = this.runtimes.claude.status.executable
    if (!executable)
      return Promise.reject(
        new Error('Executable not found. Install the provider or select its executable.')
      )
    return new Promise((resolve, reject) => {
      execFile(
        executable,
        args,
        {
          env: claudeCodeEnvironment(this.claudeConfigDirectory()),
          cwd: homedir(),
          signal,
          timeout: 15000,
          windowsHide: true,
          maxBuffer: 1024 * 1024
        },
        (error, stdout) => (error ? reject(error) : resolve(stdout))
      )
    })
  }

  private async claude(runtime: Runtime, signal: AbortSignal): Promise<void> {
    let version: string
    let authenticated: boolean
    try {
      version = await this.claudeCommand(['--version'], signal)
      authenticated = claudeAuthStatusSchema.parse(
        JSON.parse(await this.claudeCommand(['auth', 'status', '--json'], signal))
      ).loggedIn
    } catch {
      signal.throwIfAborted()
      throw new Error('Claude Code did not respond. Check the selected claude executable.')
    }
    runtime.status.version = version.trim().split(/\s/)[0]?.slice(0, 200) || null
    runtime.status.authenticated = authenticated
    if (!authenticated)
      throw new Error('Claude Code is not signed in. Run claude auth login, then refresh.')
    runtime.status.models = claudeCodeModels
    runtime.status.allowance = null
    runtime.status.allowanceCheckedAt = null
    await this.readAllowance('claude', signal)
    this.claudeProcess()
  }

  private antigravityHomeDirectory(): string | null {
    const { home } = this.store.config('antigravity')
    return home ? expandPath(home) : null
  }

  private antigravityProcess(): AntigravityProcess {
    if (this.antigravityRuntime?.running) return this.antigravityRuntime
    const executable = this.runtimes.antigravity.status.executable
    if (!executable)
      throw new Error('Executable not found. Install the provider or select its executable.')
    const homeDirectory = this.antigravityHomeDirectory()
    const runtime = this.runtimes.antigravity
    const process = new AntigravityProcess({
      executable,
      env: antigravityEnvironment(homeDirectory),
      homeDirectory,
      geminiHome: homeDirectory ?? join(homedir(), '.gemini'),
      onExit: () => {
        if (this.antigravityRuntime !== process) return
        runtime.status.connection = 'stopped'
        if (!runtime.controller?.signal.aborted && !this.shuttingDown) {
          runtime.status.health = 'unavailable'
          this.failure(runtime, 'Provider process exited. Refresh to reconnect.')
        }
      }
    })
    this.antigravityRuntime = process
    runtime.status.connection = 'owned'
    return process
  }

  private async antigravity(runtime: Runtime, signal: AbortSignal): Promise<void> {
    const process = this.antigravityProcess()
    const result = await process.probe(signal)
    runtime.status.version = result.version
    runtime.status.authenticated = result.authenticated
    if (!result.authenticated)
      throw new Error('Antigravity is not signed in. Run agy login in a terminal, then refresh.')
    runtime.status.models = result.models
    runtime.status.allowance = null
    runtime.status.allowanceCheckedAt = null
    await this.readAllowance('antigravity', signal)
  }

  private async fetch<T>(
    port: number,
    endpoint: string,
    schema: z.ZodType<T>,
    signal: AbortSignal,
    body?: object,
    timeout = 5000
  ): Promise<T> {
    try {
      const path = endpoint.startsWith('/') ? endpoint : `/api/${endpoint}`
      const response = await fetch(`http://127.0.0.1:${port}${path}`, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
        redirect: 'error',
        ...(body
          ? {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body)
            }
          : {})
      })
      if (!response.ok || !response.body) throw new Error()
      const reader = response.body.getReader()
      const chunks: Uint8Array[] = []
      let size = 0
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          size += value.byteLength
          if (size > 4 * 1024 * 1024) throw new Error()
          chunks.push(value)
        }
      } finally {
        await reader.cancel()
      }
      return schema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')))
    } catch {
      throw new Error('Provider did not return a valid local response. Check its port and version.')
    }
  }

  private async localModel(selection: {
    cwd: string
    provider: LocalProviderId
    model: string
  }): Promise<LocalModelMetadata> {
    if (
      !isAbsolute(selection.cwd) ||
      !(await stat(selection.cwd).then(
        (details) => details.isDirectory(),
        () => false
      ))
    )
      throw new Error('Choose an existing absolute project directory.')
    await this.check(selection.provider, true)
    const provider = this.statuses().find(({ id }) => id === selection.provider)
    const model = provider?.models.find(({ id }) => id === selection.model)
    if (!provider?.available || !model) throw new Error('The selected local model is unavailable.')
    const port = this.store.config(selection.provider).port
    if (selection.provider === 'ollama') {
      const details = await this.fetch(
        port,
        'show',
        ollamaShowSchema,
        new AbortController().signal,
        {
          model: selection.model
        }
      )
      if (details.capabilities && !details.capabilities.includes('tools'))
        throw new Error('The selected local model does not support tool calling.')
      const contextWindows = Object.entries(details.model_info ?? {})
        .filter(
          ([key, value]) =>
            key.endsWith('.context_length') &&
            typeof value === 'number' &&
            Number.isSafeInteger(value) &&
            value > 0 &&
            value <= 10_000_000
        )
        .map(([, value]) => value as number)
      return { contextWindow: contextWindows.length ? Math.max(...contextWindows) : 32_768 }
    }
    const details = await this.fetch(
      port,
      '/api/v1/models',
      lmStudioModelsSchema,
      new AbortController().signal
    )
    const selected = details.models.find(({ key }) => key === selection.model)
    if (!selected) throw new Error('The selected local model is unavailable.')
    if (selected.capabilities?.trained_for_tool_use === false)
      throw new Error('The selected local model does not support tool calling.')
    const loadedContextWindows = (selected.loaded_instances ?? []).flatMap(({ config }) =>
      config.context_length ? [config.context_length] : []
    )
    return {
      contextWindow: loadedContextWindows.length
        ? Math.max(...loadedContextWindows)
        : (selected.max_context_length ?? 32_768)
    }
  }

  private async implementationPlanModel(
    selection: Pick<ImplementationPlanSelection, 'cwd' | 'target'>
  ): Promise<LocalModelMetadata | null> {
    const provider = selection.target.providerId
    if (isLocalProvider(provider)) {
      const metadata = await this.localModel({
        cwd: selection.cwd,
        provider,
        model: selection.target.modelId
      })
      const model = this.statuses()
        .find(({ id }) => id === selection.target.providerId)
        ?.models.find(({ id }) => id === selection.target.modelId)
      if (selection.target.effort && !model?.efforts?.includes(selection.target.effort))
        throw new Error('The selected reasoning effort is unavailable.')
      return metadata
    }
    await this.check(provider, true)
    const status = this.statuses().find(({ id }) => id === provider)
    const model = status?.models.find(({ id }) => id === selection.target.modelId)
    if (!status?.available || !model) throw new Error('The selected online model is unavailable.')
    if (selection.target.effort && !model.efforts?.includes(selection.target.effort))
      throw new Error('The selected reasoning effort is unavailable.')
    return null
  }

  async estimateDifficulty(
    input: {
      cwd: string
      workItemName: string
      workItemDescription: string
      workItemId: string
      runId: string
      target: ConversationModelTarget
    },
    signal: AbortSignal
  ): Promise<DifficultyEstimate> {
    const metadata = await this.implementationPlanModel(input)
    signal.throwIfAborted()
    const provider = input.target.providerId
    const run = async (process: AgentRuntimeProcess): Promise<DifficultyEstimate> =>
      (
        await runCodexDifficultyEstimate(
          process,
          {
            ...input,
            model: input.target.modelId,
            effort: input.target.effort ?? undefined,
            provider,
            port: isLocalProvider(provider) ? this.store.config(provider).port : undefined
          },
          signal
        )
      ).estimate
    if (provider === 'codex') return run(await this.codexProcess(this.runtimes.codex, signal))
    if (provider === 'claude') return run(this.claudeProcess())
    if (provider === 'antigravity') return run(this.antigravityProcess())
    if (!metadata || !this.store.config('codex').enabled)
      throw new Error('Enable Codex before planning.')
    await this.discover('codex')
    const executable = this.runtimes.codex.status.executable
    if (!executable) throw new Error('Codex is unavailable.')
    const session = await startCodexReadOnlyProcess(
      executable,
      input.target.modelId,
      metadata,
      signal
    )
    try {
      return await run(session.process)
    } finally {
      await session.close()
    }
  }

  private async difficultyEstimate(
    selection: DifficultyEstimateSelection,
    metadata: LocalModelMetadata,
    signal: AbortSignal
  ): Promise<DifficultyEstimate> {
    if (!this.store.config('codex').enabled)
      throw new Error('Enable Codex before generating an difficulty estimate.')
    await this.discover('codex')
    const executable = this.runtimes.codex.status.executable
    if (!executable) throw new Error('Codex is unavailable.')
    const session = await startCodexReadOnlyProcess(executable, selection.model, metadata, signal)
    const toolCalls = this.difficultyEstimateTools.get(selection.runId)
    try {
      const result = await runCodexDifficultyEstimate(
        session.process,
        { ...selection, port: this.store.config(selection.provider).port },
        signal,
        (toolCall) => toolCalls?.push(toolCall)
      )
      return result.estimate
    } finally {
      await session.close()
    }
  }

  private async implementationPlan(
    selection: ImplementationPlanSelection,
    metadata: LocalModelMetadata | null,
    signal: AbortSignal
  ): Promise<ImplementationPlan> {
    const provider = selection.target.providerId
    const toolCalls = this.difficultyEstimateTools.get(selection.runId)
    if (provider === 'codex' || provider === 'claude' || provider === 'antigravity') {
      const process =
        provider === 'claude'
          ? this.claudeProcess()
          : provider === 'antigravity'
            ? this.antigravityProcess()
            : await this.codexProcess(this.runtimes.codex, signal)
      const result = await runCodexImplementationPlan(
        process,
        {
          ...selection,
          effort: selection.target.effort ?? undefined,
          model: selection.target.modelId,
          provider
        },
        signal,
        (toolCall) => toolCalls?.push(toolCall)
      )
      return result.plan
    }

    if (!metadata) throw new Error('Local model metadata is unavailable.')
    if (!this.store.config('codex').enabled)
      throw new Error('Enable Codex before generating an implementation plan.')
    await this.discover('codex')
    const executable = this.runtimes.codex.status.executable
    if (!executable) throw new Error('Codex is unavailable.')
    const session = await startCodexReadOnlyProcess(
      executable,
      selection.target.modelId,
      metadata,
      signal
    )
    try {
      const result = await runCodexImplementationPlan(
        session.process,
        {
          ...selection,
          model: selection.target.modelId,
          port: this.store.config(provider).port,
          provider
        },
        signal,
        (toolCall) => toolCalls?.push(toolCall)
      )
      return result.plan
    } finally {
      await session.close()
    }
  }

  private async ollama(runtime: Runtime, signal: AbortSignal, start: boolean): Promise<void> {
    const { port } = this.store.config('ollama')
    let version: z.infer<typeof ollamaVersionSchema>
    try {
      version = await this.fetch(port, 'version', ollamaVersionSchema, signal)
    } catch {
      signal.throwIfAborted()
      if (!start)
        throw new Error(
          'Ollama is not responding. Start its local server or check the configured port.'
        )
      if (!runtime.process?.running)
        this.launch('ollama', runtime, ['serve'], {
          ...providerEnvironment(),
          OLLAMA_HOST: `127.0.0.1:${port}`,
          OLLAMA_NO_CLOUD: '1'
        })
      const deadline = Date.now() + 15000
      for (;;) {
        signal.throwIfAborted()
        if (!runtime.process?.running)
          throw new Error('Ollama exited during startup. Check that its port is free.')
        try {
          version = await this.fetch(port, 'version', ollamaVersionSchema, signal)
          break
        } catch {
          if (Date.now() >= deadline)
            throw new Error('Ollama startup timed out. Check that its port is free.')
        }
        await delay(250, undefined, { signal })
      }
    }
    runtime.status.version = version.version
    runtime.status.connection = runtime.process?.running ? 'owned' : 'external'
    const result = await this.fetch(port, 'tags', ollamaModelsSchema, signal)
    const models: ProviderStatus['models'] = []
    for (const model of result.models) {
      signal.throwIfAborted()
      const details = await this.fetch(port, 'show', ollamaShowSchema, signal, {
        model: model.name
      })
      if (details.capabilities && !details.capabilities.includes('completion')) continue
      // Ollama exposes thinking capability, but no catalog of supported effort levels.
      models.push({
        id: model.name,
        name: model.name,
        efforts: null,
        defaultEffort: null,
        thinking: details.capabilities ? details.capabilities.includes('thinking') : null,
        capabilities: {
          images: details.capabilities ? details.capabilities.includes('vision') : null,
          fileReferences: details.capabilities ? details.capabilities.includes('tools') : null,
          maxContextTokens: Object.entries(details.model_info ?? {}).reduce<number | null>(
            (context, [key, value]) =>
              key.endsWith('.context_length') &&
              typeof value === 'number' &&
              Number.isSafeInteger(value) &&
              value > 0
                ? context === null
                  ? value
                  : Math.min(context, value)
                : context,
            null
          ),
          configuredContextTokens: null
        }
      })
    }
    runtime.status.models = models
    const executableModels = await this.fetch(port, '/v1/models', openAiModelsSchema, signal)
    const executableIds = new Set(executableModels.data.map(({ id }) => id))
    runtime.status.models = models.filter(({ id }) => executableIds.has(id))
    runtime.status.allowance = null
    runtime.status.allowanceFailure = 'Local Ollama does not expose an account allowance.'
  }

  private async command(runtime: Runtime, args: string[], signal: AbortSignal): Promise<void> {
    if (!runtime.status.executable)
      throw new Error('Executable not found. Install the provider or select its executable.')
    const child = new OwnedProcess(
      runtime.status.executable,
      args,
      providerEnvironment(),
      homedir(),
      false,
      () => {}
    )
    const cancel = (): void => void child.stop()
    signal.addEventListener('abort', cancel, { once: true })
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        child.wait(),
        new Promise<void>((_, reject) => {
          timer = setTimeout(() => reject(new Error('LM Studio command timed out.')), 15000)
        })
      ])
      signal.throwIfAborted()
    } catch {
      await child.stop()
      signal.throwIfAborted()
      throw new Error('LM Studio command failed. Check the selected lms executable.')
    } finally {
      if (timer) clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
    }
  }

  private async lmStudio(runtime: Runtime, signal: AbortSignal, start: boolean): Promise<void> {
    const { port } = this.store.config('lmstudio')
    let result: z.infer<typeof lmStudioModelsSchema>
    try {
      result = await this.fetch(port, '/api/v1/models', lmStudioModelsSchema, signal)
      if (runtime.status.connection !== 'owned') runtime.status.connection = 'external'
    } catch {
      signal.throwIfAborted()
      if (!start)
        throw new Error(
          'LM Studio is not responding. Start its local server or check the configured port.'
        )
      await this.command(
        runtime,
        ['server', 'start', '--port', String(port), '--bind', '127.0.0.1'],
        signal
      )
      const deadline = Date.now() + 15000
      for (;;) {
        signal.throwIfAborted()
        try {
          result = await this.fetch(port, '/api/v1/models', lmStudioModelsSchema, signal)
          break
        } catch {
          if (Date.now() >= deadline)
            throw new Error('LM Studio startup timed out. Check that its port is free.')
        }
        await delay(250, undefined, { signal })
      }
    }
    runtime.status.connection = 'external'
    runtime.status.version = null
    runtime.status.authenticated = null
    const executableModels = await this.fetch(port, '/v1/models', openAiModelsSchema, signal)
    const executableIds = new Set(executableModels.data.map(({ id }) => id))
    runtime.status.models = result.models
      .filter((model) => model.type === 'llm')
      .filter((model) => executableIds.has(model.key))
      .map((model) => ({
        id: model.key,
        name: model.display_name,
        efforts: null,
        defaultEffort: null,
        thinking: null,
        capabilities: {
          images: model.capabilities?.vision ?? null,
          fileReferences: model.capabilities?.trained_for_tool_use ?? null,
          imageMimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
          maxContextTokens: model.max_context_length ?? null,
          configuredContextTokens:
            model.loaded_instances?.length === 1
              ? (model.loaded_instances[0].config.context_length ?? null)
              : null
        }
      }))
    runtime.status.allowance = null
    runtime.status.allowanceFailure = 'Local LM Studio does not expose an account allowance.'
  }

  private async findUpdate(id: ProviderId, runtime: Runtime, signal: AbortSignal): Promise<void> {
    const { executable, version } = runtime.status
    runtime.update =
      (id === 'codex' || id === 'claude' || id === 'antigravity') && executable && version
        ? ((await findHarnessUpdate(
            id,
            executable,
            version,
            this.claudeConfigDirectory(),
            signal
          )) ?? undefined)
        : undefined
  }

  /** Stops the provider, installs its offered CLI update the way it was installed, then reconnects. */
  async update(id: ProviderId): Promise<void> {
    const runtime = this.runtimes[id]
    const update = runtime.update
    if (!update || this.shuttingDown || runtime.operation) return
    if (this.governedRunActive || this.hasActiveConversation()) {
      this.failure(runtime, 'Finish the active Run or Conversation Turn before updating.')
      return
    }
    // Windows locks a running executable, so the CLI must not be in use while it is replaced.
    await this.stop(id)
    const env =
      id === 'claude'
        ? claudeCodeEnvironment(this.claudeConfigDirectory())
        : id === 'antigravity'
          ? antigravityEnvironment(this.antigravityHomeDirectory())
          : providerEnvironment()
    const operation = installHarnessUpdate(update, env).then(
      () => {
        runtime.update = undefined
      },
      () =>
        this.failure(runtime, 'Update failed. Run the update command in a terminal, then refresh.')
    )
    runtime.operation = operation
    try {
      await operation
    } finally {
      runtime.operation = undefined
    }
    await this.check(id, false)
  }

  async stop(id: ProviderId): Promise<void> {
    const runtime = this.runtimes[id]
    // Local-model Agent Runs execute through Codex; Claude Code runs never touch it.
    if (
      this.agentRunProvider === id ||
      (id === 'codex' && this.agentRunProvider && isLocalProvider(this.agentRunProvider))
    )
      this.agentRuns.cancelActive()
    runtime.controller?.abort()
    const child = runtime.process
    runtime.process = undefined
    await child?.stop()
    if (id === 'claude') {
      const claude = this.claudeCode
      this.claudeCode = undefined
      await claude?.stop()
    }
    if (id === 'antigravity') {
      const antigravity = this.antigravityRuntime
      this.antigravityRuntime = undefined
      await antigravity?.stop()
    }
    await runtime.operation
    runtime.status.connection = 'stopped'
    runtime.status.health = 'unchecked'
    runtime.status.allowance = null
    runtime.status.allowanceCheckedAt = null
  }

  async shutdown(): Promise<void> {
    this.shuttingDown = true
    this.agentRuns.cancelActive()
    await this.stopAll()
    await this.beforeShutdown()
  }

  async stopAll(): Promise<void> {
    await Promise.all(providerIds.map((id) => this.stop(id)))
  }
}
