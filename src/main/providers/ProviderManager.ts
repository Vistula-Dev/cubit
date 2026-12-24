import type { AvailableModelTarget, ConversationModelTarget } from '../../shared/modelTargets.ts'
import { UserFacingError, reportUnexpectedError, userMessage } from '../UserFacingError.ts'
import { availableModelTargets } from '../../shared/modelTargets.ts'
import { stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import type { AppSettings } from '../../shared/settings.ts'
import type { SettingsHooks } from '../settings/SettingsStore.ts'
import {
  hostedProviderIds,
  hasProviderHome,
  hostedHomeDescriptions,
  isHostedProvider,
  providerIds,
  type HostedProviderId,
  type LocalProviderId,
  type ProviderConfig,
  type ProviderId,
  type ProviderStatus
} from '../../shared/providers.ts'
import type { AgentRunSlot } from '../AgentRunSlot.ts'
import type { PerformanceTracker } from '../performance/PerformanceTracker.ts'
import type { ProviderProcess } from './AgentRuntimeProcess.ts'
import { AntigravityProvider } from './antigravity/AntigravityProvider.ts'
import { ClaudeCodeProvider } from './claudeCode/ClaudeCodeProvider.ts'
import { CodexProvider } from './codex/CodexProvider.ts'
import { startCodexReadOnlyProcess } from './codex/CodexReadOnlyProcess.ts'
import { discoverExecutable, expandPath, providerEnvironment } from './discovery.ts'
import type { HostedProvider, ProviderHost } from './HostedProvider.ts'
import { localProviders } from './local/LocalProvider.ts'
import { offersLocalModel } from './local/localServer.ts'
import { OpenCodeProvider } from './openCode/OpenCodeProvider.ts'
import { readAllowance, trackAllowance, wasAllowanceReadRecently } from './providerAllowances.ts'
import {
  clearAllowance,
  newProviderRuntime,
  requireExecutable,
  type ProviderRuntime
} from './ProviderRuntime.ts'
import { ProviderStore } from './ProviderStore.ts'
import { findProviderUpdate, installProviderUpdate, isNewerRelease } from './ProviderUpdates.ts'
import type { ReadOnlyConnection } from './readOnlyRun.ts'
import type { RuntimeConnection } from './RuntimeConnection.ts'

/** How long a successful check vouches for the version, sign-in and models of a provider. */
const checkLifetimeMs = 15 * 60 * 1000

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
}

export class ProviderManager {
  private runtimes = Object.fromEntries(
    providerIds.map((id) => [id, newProviderRuntime(id)])
  ) as Record<ProviderId, ProviderRuntime>
  private store: ProviderStore
  private runs: AgentRunSlot
  private readonly performance?: PerformanceTracker
  private hooks: ProviderHooks = {
    conversationActive: () => {
      throw new UserFacingError('Conversations are not connected to the providers.')
    },
    codexExited: () => {}
  }
  private shuttingDown = false
  private readonly hosted: Record<Exclude<HostedProviderId, 'codex'>, HostedProvider> & {
    codex: CodexProvider
  }

  constructor(store: ProviderStore, runs: AgentRunSlot, performance?: PerformanceTracker) {
    this.store = store
    this.runs = runs
    this.performance = performance
    this.hosted = {
      codex: new CodexProvider(this.host('codex'), () => store.credential()),
      claude: new ClaudeCodeProvider(this.host('claude')),
      antigravity: new AntigravityProvider(this.host('antigravity')),
      opencode: new OpenCodeProvider(this.host('opencode'))
    }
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
          // An offer outlives the version it was made for, such as after an update by hand.
          update:
            runtime.update && isNewerRelease(runtime.status.version ?? '', runtime.update.latest)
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
      hasProviderHome(id) &&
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
    if (!reconnect) return
    runtime.status.models = []
    // The offered command updates the previous executable.
    runtime.update = undefined
  }

  async connectConversation(
    target: ConversationModelTarget | null,
    signal: AbortSignal
  ): Promise<RuntimeConnection> {
    if (!target) throw new UserFacingError('Select an available Model Target.')
    await this.requireModel(target, signal)
    return {
      process: await this.runtimeProvider(target.providerId).connect(signal),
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
    await this.requireModel(target, signal)
    const provider = target.providerId
    if (!isLocalProvider(provider)) {
      signal.throwIfAborted()
      return { process: await this.hosted[provider].connect(signal), close: async () => {} }
    }
    const { port } = this.store.config(provider)
    const metadata = await localProviders[provider].readModel(port, target.modelId)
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

  private async requireModel(target: ConversationModelTarget, signal: AbortSignal): Promise<void> {
    if (await this.isReady(target, signal)) return
    await this.check(target.providerId, true, signal)
    const status = this.statuses().find(({ id }) => id === target.providerId)
    const model = status?.models.find(({ id }) => id === target.modelId)
    if (!status?.available || !model)
      throw new UserFacingError('The selected Model Target is unavailable.')
    if (target.effort && !model.efforts?.includes(target.effort))
      throw new UserFacingError('The selected reasoning effort is unavailable.')
  }

  /** Whether a recent check still vouches for a Model Target, so that a Turn needs no other one. */
  private async isReady(
    { providerId, modelId, effort }: ConversationModelTarget,
    signal: AbortSignal
  ): Promise<boolean> {
    const { status, process } = this.runtimes[providerId]
    const { enabled, port } = this.store.config(providerId)
    const model = status.models.find(({ id }) => id === modelId)
    if (
      this.shuttingDown ||
      !enabled ||
      status.health !== 'healthy' ||
      !status.checkedAt ||
      Date.now() - Date.parse(status.checkedAt) >= checkLifetimeMs ||
      !model ||
      (effort && !model.efforts?.includes(effort))
    )
      return false
    // Nothing reports the exit of a local server that Cubit does not own.
    if (isLocalProvider(providerId)) return offersLocalModel(port, modelId, signal)
    return process?.running ?? false
  }

  async login(signal = new AbortController().signal): Promise<string> {
    return (await this.hosted.codex.connect(signal)).startLogin(signal)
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
    this.performance?.increment(`provider.check.${id}`)
    const run = (): Promise<void> => this.performCheck(id, start, controller.signal, externalSignal)
    const operation = this.performance
      ? this.performance.measure('provider', `provider.check.${id}`, run)
      : run()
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

  private async performCheck(
    id: ProviderId,
    start: boolean,
    stopSignal: AbortSignal,
    externalSignal: AbortSignal | undefined
  ): Promise<void> {
    const runtime = this.runtimes[id]
    const signal = externalSignal ? AbortSignal.any([stopSignal, externalSignal]) : stopSignal
    try {
      await this.discover(id)
      signal.throwIfAborted()
      if (isLocalProvider(id))
        await localProviders[id].check({
          runtime,
          port: this.store.config(id).port,
          signal,
          start,
          exited: (process) => this.processExited(runtime, process)
        })
      else await this.checkHosted(id, signal)
      signal.throwIfAborted()
      runtime.status.health = 'healthy'
    } catch (error) {
      if (!signal.aborted) {
        runtime.status.health = 'unavailable'
        clearAllowance(runtime)
        this.failure(
          runtime,
          userMessage(
            error,
            'Provider check failed. Verify its executable and local configuration.'
          )
        )
      }
      // Whoever aborts through `stopSignal` stops the process itself.
      if (!stopSignal.aborted) {
        await this.stopProcess(runtime)
        runtime.status.connection = 'stopped'
      }
    } finally {
      runtime.status.checkedAt = new Date().toISOString()
    }
  }

  private async checkHosted(id: HostedProviderId, signal: AbortSignal): Promise<void> {
    const runtime = this.runtimes[id]
    const provider = this.hosted[id]
    const { version, authenticated, plan, models } = await provider.inspect(signal)
    runtime.status.version = version
    runtime.status.authenticated = authenticated
    runtime.status.plan = plan ?? null
    if (!authenticated) throw new UserFacingError(provider.signInMessage)
    runtime.status.models = models
    if (wasAllowanceReadRecently(runtime)) return
    clearAllowance(runtime)
    await readAllowance(id, provider, runtime, signal)
  }

  private processExited(runtime: ProviderRuntime, process: ProviderProcess): void {
    if (runtime.process !== process) return
    runtime.status.connection = 'stopped'
    if (runtime.controller?.signal.aborted || this.shuttingDown) return
    runtime.status.health = 'unavailable'
    this.failure(runtime, 'Provider process exited. Refresh to reconnect.')
  }

  /** Re-reads account limits of healthy providers without a full check; recent reads are reused. */
  async refreshAllowances(): Promise<void> {
    const signal = AbortSignal.timeout(20000)
    await Promise.all(
      hostedProviderIds.map((id) => {
        const runtime = this.runtimes[id]
        if (
          runtime.operation ||
          runtime.status.health !== 'healthy' ||
          !this.store.config(id).enabled ||
          wasAllowanceReadRecently(runtime)
        )
          return undefined
        return readAllowance(id, this.hosted[id], runtime, signal).catch(() => undefined)
      })
    )
  }

  /** Connects a provider to the state that the manager keeps for it. */
  private host(id: HostedProviderId): ProviderHost {
    const runtime = this.runtimes[id]
    return {
      runtime,
      home: () => {
        const { home } = this.store.config(id)
        return home ? expandPath(home) : null
      },
      removeAgentCredits: () => this.store.settings.snapshot().settings['git.removeAgentCredits'],
      adopt: (process) => {
        trackAllowance(id, runtime, process)
        runtime.process = process
        runtime.status.connection = 'owned'
      },
      exited: (process) => {
        if (id === 'codex') this.hooks.codexExited()
        this.processExited(runtime, process)
      }
    }
  }

  /** The provider whose runtime the Turns of another provider use; local models run through Codex. */
  private runtimeProvider(id: ProviderId): HostedProvider {
    return this.hosted[isLocalProvider(id) ? 'codex' : id]
  }

  private async stopProcess(runtime: ProviderRuntime): Promise<void> {
    const { process } = runtime
    runtime.process = undefined
    await process?.stop()
  }

  /** Looks for a newer CLI release. It asks a remote server, so no check or Turn may wait for it. */
  async findUpdate(id: ProviderId): Promise<void> {
    const runtime = this.runtimes[id]
    const { executable, version } = runtime.status
    if (!isHostedProvider(id) || !this.store.config(id).enabled || !executable || !version) return
    const update = await findProviderUpdate(id, executable, version, this.host('claude').home())
    if (runtime.status.executable === executable) runtime.update = update ?? undefined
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
    const env = isLocalProvider(id) ? providerEnvironment() : this.hosted[id].environment()
    const operation = installProviderUpdate(update, env).then(
      () => {
        runtime.update = undefined
      },
      (error) => {
        reportUnexpectedError(error)
        this.failure(runtime, 'Update failed. Run the update command in a terminal, then refresh.')
      }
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
    clearAllowance(runtime)
  }

  async shutdown(): Promise<void> {
    this.shuttingDown = true
    await this.stopAll()
  }

  async stopAll(): Promise<void> {
    await Promise.all(providerIds.map((id) => this.stop(id)))
  }
}
