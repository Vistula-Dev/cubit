import { UserFacingError, userMessage } from '../UserFacingError.ts'
import { availableModelTargets } from '../../shared/modelTargets.ts'
import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { z } from 'zod'
import type { AppSettings } from '../../shared/settings.ts'
import type { SettingsHooks } from '../settings/SettingsStore.ts'
import {
  hostedProviderIds,
  hostedHomeDescriptions,
  isHostedProvider,
  providerIds,
  providerNames,
  type Allowance,
  type HostedProviderId,
  type LocalProviderId,
  type ProviderConfig,
  type ProviderId,
  type ProviderStatus
} from '../../shared/providers.ts'
import type { AvailableModelTarget, ConversationModelTarget } from '../../shared/conversations.ts'
import type { AgentRunSlot } from '../AgentRunSlot.ts'
import type { AgentRuntimeProcess } from './AgentRuntimeProcess.ts'
import { AntigravityProcess } from './antigravity/AntigravityProcess.ts'
import { readAntigravityUsage } from './antigravity/antigravityUsage.ts'
import { ClaudeCodeProcess, claudeCodeModels } from './claudeCode/ClaudeCodeProcess.ts'
import { readClaudeCodeStatus } from './claudeCode/claudeCodeStatus.ts'
import { readClaudeCodeUsage } from './claudeCode/claudeCodeUsage.ts'
import { listCodexModels } from './codex/codexModels.ts'
import { startCodexReadOnlyProcess } from './codex/CodexReadOnlyProcess.ts'
import { mergeAllowance, rateLimitsUpdatedSchema } from './allowance.ts'
import {
  antigravityEnvironment,
  claudeCodeEnvironment,
  discoverExecutable,
  expandPath,
  providerEnvironment
} from './discovery.ts'
import { findProviderUpdate, installProviderUpdate } from './ProviderUpdates.ts'
import { checkLmStudio, readLmStudioModelMetadata } from './local/lmStudio.ts'
import { checkOllama, readOllamaModelMetadata } from './local/ollama.ts'
import { OwnedProcess } from './OwnedProcess.ts'
import { newProviderRuntime, requireExecutable, type ProviderRuntime } from './ProviderRuntime.ts'
import { ProviderStore } from './ProviderStore.ts'
import {
  accountSchema,
  allowanceSchema,
  codexInitializeParams,
  initializeSchema,
  loginStartSchema
} from './runtimeMessages.ts'
import type { ReadOnlyConnection } from './readOnlyRun.ts'
import type { RuntimeConnection } from './RuntimeConnection.ts'

const allowanceRefreshMs = 15000

function isLocalProvider(id: ProviderId): id is LocalProviderId {
  return !isHostedProvider(id)
}

function changedProviders(previous: AppSettings, next: AppSettings): ProviderId[] {
  return providerIds.filter(
    (id) => JSON.stringify(previous.providers[id]) !== JSON.stringify(next.providers[id])
  )
}

interface ProviderHooks {
  conversationActive: () => boolean
  codexExited: () => void
  beforeShutdown: () => Promise<void>
}

export class ProviderManager {
  private runtimes = Object.fromEntries(
    providerIds.map((id) => [id, newProviderRuntime(id)])
  ) as Record<ProviderId, ProviderRuntime>
  private store: ProviderStore
  private runs: AgentRunSlot
  private hooks: ProviderHooks = {
    conversationActive: () => {
      throw new UserFacingError('Conversations are not connected to the providers.')
    },
    codexExited: () => {},
    beforeShutdown: async () => {}
  }
  private shuttingDown = false

  constructor(store: ProviderStore, runs: AgentRunSlot) {
    this.store = store
    this.runs = runs
  }

  /** Connects the Conversations that run on these providers. */
  connect(hooks: ProviderHooks): void {
    this.hooks = hooks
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
          running: (runtime.process?.running ?? false) || runtime.status.connection !== 'stopped',
          busy: !!runtime.operation || (runtime.process?.busy ?? false),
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
    return availableModelTargets(this.statuses())
  }

  defaultConversationTarget(): ConversationModelTarget | null {
    const provider = this.store.settings.snapshot().settings['conversation.defaultProvider']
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

  private failure(runtime: ProviderRuntime, message: string): void {
    runtime.status.lastFailure = { message, at: new Date().toISOString() }
  }

  /** Accepts and applies changed settings, however they were changed. */
  readonly settingsHooks: SettingsHooks = {
    beforeChange: async (previous, next) => {
      const changed = changedProviders(previous, next)
      for (const id of changed) await this.validateConfiguration(id, next.providers[id])
      for (const id of changed)
        await this.prepareConfiguration(id, previous.providers[id], next.providers[id])
    },
    afterChange: async (previous, next) => {
      for (const id of changedProviders(previous, next)) await this.discover(id)
    }
  }

  private async validateConfiguration(id: ProviderId, config: ProviderConfig): Promise<void> {
    const runtime = this.runtimes[id]
    if (this.shuttingDown || runtime.operation || this.runs.active)
      throw new UserFacingError('Provider is busy. Stop it before changing settings.')
    if (
      isHostedProvider(id) &&
      config.home &&
      (!isAbsolute(expandPath(config.home)) || !(await stat(expandPath(config.home))).isDirectory())
    )
      throw new UserFacingError(`Choose an existing absolute ${hostedHomeDescriptions[id]}.`)
    if (config.executable && !(await discoverExecutable(id, config.executable)))
      throw new UserFacingError(
        'Executable was not found. Choose a native executable or the Codex npm launcher.'
      )
    const model = runtime.status.models.find((model) => model.id === config.model)
    if (config.model && !model && config.model !== this.store.config(id).model)
      throw new UserFacingError('Refresh models before selecting one.')
    if (
      config.effort &&
      !model?.efforts?.includes(config.effort) &&
      (config.effort !== this.store.config(id).effort ||
        config.model !== this.store.config(id).model)
    )
      throw new UserFacingError('Choose a reasoning effort supported by the selected model.')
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
    if (reconnect && this.hooks.conversationActive())
      throw new UserFacingError('Provider is busy while a Conversation Turn is active.')
    if (reconnect) await this.stop(id)
    // Local models run through Codex, so Codex reconnects to their new location.
    if (reconnect && isLocalProvider(id)) await this.stop('codex')
    if (reconnect) runtime.status.models = []
  }

  async connectConversation(
    target: ConversationModelTarget | null,
    signal: AbortSignal
  ): Promise<RuntimeConnection> {
    if (!target) throw new UserFacingError('Select an available Model Target.')
    await this.requireModel(target, signal)
    return {
      process: await this.ensureRuntimeProcess(target.providerId, signal),
      model: target.modelId,
      ...(target.effort ? { effort: target.effort } : {}),
      ...(target.providerId === 'codex' ? { modelProvider: 'openai' } : {}),
      ...(isLocalProvider(target.providerId) ? { modelProvider: target.providerId } : {})
    }
  }

  /**
   * Connects the runtime of a read-only run, which the caller closes. The restriction itself comes
   * from `runReadOnly`: hosted providers share the process that also serves writing Turns.
   */
  async connectReadOnly(
    target: ConversationModelTarget,
    cwd: string,
    signal: AbortSignal
  ): Promise<ReadOnlyConnection> {
    const isDirectory =
      isAbsolute(cwd) &&
      (await stat(cwd).then(
        (details) => details.isDirectory(),
        () => false
      ))
    if (!isDirectory) throw new UserFacingError('Choose an existing absolute project directory.')
    await this.requireModel(target)
    const provider = target.providerId
    if (!isLocalProvider(provider)) {
      signal.throwIfAborted()
      return { process: await this.ensureRuntimeProcess(provider, signal), close: async () => {} }
    }
    const { port } = this.store.config(provider)
    const metadata = await (
      provider === 'ollama' ? readOllamaModelMetadata : readLmStudioModelMetadata
    )(port, target.modelId)
    signal.throwIfAborted()
    if (!this.store.config('codex').enabled)
      throw new UserFacingError('Enable Codex before planning.')
    await this.discover('codex')
    const session = await startCodexReadOnlyProcess(
      requireExecutable(this.runtimes.codex),
      target.modelId,
      metadata,
      signal
    )
    return { ...session, port }
  }

  private async requireModel(target: ConversationModelTarget, signal?: AbortSignal): Promise<void> {
    await this.check(target.providerId, true, signal)
    const status = this.statuses().find(({ id }) => id === target.providerId)
    const model = status?.models.find(({ id }) => id === target.modelId)
    if (!status?.available || !model)
      throw new UserFacingError('The selected Model Target is unavailable.')
    if (target.effort && !model.efforts?.includes(target.effort))
      throw new UserFacingError('The selected reasoning effort is unavailable.')
  }

  async login(signal = new AbortController().signal): Promise<string> {
    const process = await this.ensureCodexProcess(this.runtimes.codex, signal)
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

  /**
   * Checks a provider, or joins the operation it is busy with. With `start`, a local server that
   * does not run is started. Rejects when `externalSignal` aborts before the check is complete.
   */
  async check(id: ProviderId, start: boolean, externalSignal?: AbortSignal): Promise<void> {
    const runtime = this.runtimes[id]
    while (runtime.operation) {
      const { operation, starting } = runtime
      await operation
      externalSignal?.throwIfAborted()
      if (!start || starting || runtime.status.health === 'healthy') return
    }
    if (this.shuttingDown) throw new UserFacingError('Application is shutting down.')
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
        if (id === 'codex') await this.checkCodex(runtime, signal)
        else if (id === 'claude') await this.checkClaude(runtime, signal)
        else if (id === 'antigravity') await this.checkAntigravity(runtime, signal)
        else if (id === 'ollama')
          await checkOllama(
            runtime,
            this.store.config(id).port,
            signal,
            start ? () => this.serveOllama(runtime) : undefined
          )
        else await checkLmStudio(runtime, this.store.config(id).port, signal, start)
        signal.throwIfAborted()
        runtime.status.health = 'healthy'
      } catch (error) {
        if (!signal.aborted) {
          runtime.status.health = 'unavailable'
          runtime.status.allowance = null
          runtime.status.allowanceCheckedAt = null
          this.failure(
            runtime,
            userMessage(
              error,
              'Provider check failed. Verify its executable and local configuration.'
            )
          )
          await this.stopProcess(runtime)
          runtime.status.connection = 'stopped'
        } else if (externalSignal?.aborted && !controller.signal.aborted) {
          await this.stopProcess(runtime)
          runtime.status.connection = 'stopped'
        }
      } finally {
        // A CLI that fails its check (e.g. signed out) can still be outdated.
        if (!signal.aborted) await this.findUpdate(id, runtime, signal)
        runtime.status.checkedAt = new Date().toISOString()
      }
    })()
    runtime.operation = operation
    runtime.starting = start
    try {
      await operation
      externalSignal?.throwIfAborted()
    } finally {
      runtime.operation = undefined
      runtime.starting = undefined
      runtime.controller = undefined
    }
  }

  private processExited(runtime: ProviderRuntime, process: AgentRuntimeProcess): void {
    if (runtime.process !== process) return
    runtime.status.connection = 'stopped'
    if (runtime.controller?.signal.aborted || this.shuttingDown) return
    runtime.status.health = 'unavailable'
    this.failure(runtime, 'Provider process exited. Refresh to reconnect.')
  }

  private launch(
    id: ProviderId,
    runtime: ProviderRuntime,
    args: string[],
    env: NodeJS.ProcessEnv
  ): OwnedProcess {
    const child = new OwnedProcess({
      executable: requireExecutable(runtime),
      args,
      env,
      cwd: homedir(),
      output: id === 'codex' ? 'rpc' : 'ignore',
      onExit: () => {
        if (id === 'codex') this.hooks.codexExited()
        this.processExited(runtime, child)
      }
    })
    runtime.process = child
    runtime.status.connection = 'owned'
    return child
  }

  private async checkCodex(runtime: ProviderRuntime, signal: AbortSignal): Promise<void> {
    const child = await this.ensureCodexProcess(runtime, signal)
    signal.throwIfAborted()
    const account = await child.request('account/read', {}, accountSchema, 15000, signal)
    runtime.status.authenticated = !!account.account || !account.requiresOpenaiAuth
    if (!runtime.status.authenticated)
      throw new UserFacingError(
        'Codex is not signed in. Run codex login for this Codex home, then refresh, or import an API key.'
      )
    runtime.status.models = await listCodexModels(child, signal)
    runtime.status.allowance = null
    runtime.status.allowanceCheckedAt = null
    await this.readAllowance('codex', signal)
  }

  /** Re-reads account limits of healthy providers without a full check; recent reads are reused. */
  async refreshAllowances(): Promise<void> {
    const signal = AbortSignal.timeout(20000)
    await Promise.all(
      hostedProviderIds.map((id) => {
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
  private async readAllowance(id: HostedProviderId, signal: AbortSignal): Promise<void> {
    const runtime = this.runtimes[id]
    try {
      let allowance: Allowance | null
      if (id === 'codex') {
        const child = runtime.process
        if (!child?.running) throw new UserFacingError('Codex is not running.')
        allowance = await child.request(
          'account/rateLimits/read',
          {},
          allowanceSchema,
          5000,
          signal
        )
      } else {
        const read = id === 'claude' ? readClaudeCodeUsage : readAntigravityUsage
        allowance = await read(requireExecutable(runtime), this.hostedEnvironment(id), signal)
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

  private async ensureCodexProcess(
    runtime: ProviderRuntime,
    signal: AbortSignal
  ): Promise<AgentRuntimeProcess> {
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

  private hostedHomeDirectory(id: HostedProviderId): string | null {
    const { home } = this.store.config(id)
    return home ? expandPath(home) : null
  }

  private hostedEnvironment(id: HostedProviderId): NodeJS.ProcessEnv {
    if (id === 'claude') return claudeCodeEnvironment(this.hostedHomeDirectory('claude'))
    if (id === 'antigravity') return antigravityEnvironment(this.hostedHomeDirectory('antigravity'))
    return providerEnvironment()
  }

  /** The runtime a provider's Turns use; local models run through Codex. */
  private async ensureRuntimeProcess(
    id: ProviderId,
    signal: AbortSignal
  ): Promise<AgentRuntimeProcess> {
    if (id === 'claude') return this.ensureClaudeProcess()
    if (id === 'antigravity') return this.ensureAntigravityProcess()
    return this.ensureCodexProcess(this.runtimes.codex, signal)
  }

  private async stopProcess(runtime: ProviderRuntime): Promise<void> {
    const { process } = runtime
    runtime.process = undefined
    await process?.stop()
  }

  private ensureClaudeProcess(): AgentRuntimeProcess {
    const runtime = this.runtimes.claude
    if (runtime.process?.running) return runtime.process
    const configDirectory = this.hostedHomeDirectory('claude')
    const process = new ClaudeCodeProcess({
      executable: requireExecutable(runtime),
      env: claudeCodeEnvironment(configDirectory),
      configDirectory: configDirectory ?? join(homedir(), '.claude')
    })
    this.trackAllowance('claude', process)
    runtime.process = process
    runtime.status.connection = 'owned'
    return process
  }

  private async checkClaude(runtime: ProviderRuntime, signal: AbortSignal): Promise<void> {
    const { version, authenticated } = await readClaudeCodeStatus(
      requireExecutable(runtime),
      this.hostedEnvironment('claude'),
      signal
    )
    runtime.status.version = version
    runtime.status.authenticated = authenticated
    if (!authenticated)
      throw new UserFacingError(
        'Claude Code is not signed in. Run claude auth login, then refresh.'
      )
    runtime.status.models = claudeCodeModels
    runtime.status.allowance = null
    runtime.status.allowanceCheckedAt = null
    await this.readAllowance('claude', signal)
    this.ensureClaudeProcess()
  }

  private ensureAntigravityProcess(): AntigravityProcess {
    const runtime = this.runtimes.antigravity
    if (runtime.process instanceof AntigravityProcess && runtime.process.running)
      return runtime.process
    const homeDirectory = this.hostedHomeDirectory('antigravity')
    const process = new AntigravityProcess({
      executable: requireExecutable(runtime),
      env: antigravityEnvironment(homeDirectory),
      homeDirectory,
      onExit: () => this.processExited(runtime, process)
    })
    runtime.process = process
    runtime.status.connection = 'owned'
    return process
  }

  private async checkAntigravity(runtime: ProviderRuntime, signal: AbortSignal): Promise<void> {
    const result = await this.ensureAntigravityProcess().probe(signal)
    runtime.status.version = result.version
    runtime.status.authenticated = result.authenticated
    if (!result.authenticated)
      throw new UserFacingError(
        'Antigravity is not signed in. Run agy login in a terminal, then refresh.'
      )
    runtime.status.models = result.models
    runtime.status.allowance = null
    runtime.status.allowanceCheckedAt = null
    await this.readAllowance('antigravity', signal)
  }

  private serveOllama(runtime: ProviderRuntime): void {
    this.launch('ollama', runtime, ['serve'], {
      ...providerEnvironment(),
      OLLAMA_HOST: `127.0.0.1:${this.store.config('ollama').port}`,
      OLLAMA_NO_CLOUD: '1'
    })
  }

  private async findUpdate(
    id: ProviderId,
    runtime: ProviderRuntime,
    signal: AbortSignal
  ): Promise<void> {
    const { executable, version } = runtime.status
    runtime.update =
      isHostedProvider(id) && executable && version
        ? ((await findProviderUpdate(
            id,
            executable,
            version,
            this.hostedHomeDirectory('claude'),
            signal
          )) ?? undefined)
        : undefined
  }

  /** Stops the provider, installs its offered CLI update the way it was installed, then reconnects. */
  async update(id: ProviderId): Promise<void> {
    const runtime = this.runtimes[id]
    const update = runtime.update
    if (!update || this.shuttingDown || runtime.operation) return
    if (this.runs.active || this.hooks.conversationActive()) {
      this.failure(runtime, 'Finish the active Run or Conversation Turn before updating.')
      return
    }
    // Windows locks a running executable, so the CLI must not be in use while it is replaced.
    await this.stop(id)
    const env = isHostedProvider(id) ? this.hostedEnvironment(id) : providerEnvironment()
    const operation = installProviderUpdate(update, env).then(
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
    runtime.controller?.abort()
    await this.stopProcess(runtime)
    await runtime.operation
    runtime.status.connection = 'stopped'
    runtime.status.health = 'unchecked'
    runtime.status.allowance = null
    runtime.status.allowanceCheckedAt = null
  }

  async shutdown(): Promise<void> {
    this.shuttingDown = true
    await this.stopAll()
    await this.hooks.beforeShutdown()
  }

  async stopAll(): Promise<void> {
    await Promise.all(providerIds.map((id) => this.stop(id)))
  }
}
