import { homedir } from 'node:os'
import type { AllowanceAnswer } from '../../../shared/providers.ts'
import { AllowanceReadingError } from '../providerAllowances.ts'
import { providerEnvironment } from '../discovery.ts'
import type { Provider, ProviderHost, ProviderInspection } from '../Provider.ts'
import { requireExecutable } from '../ProviderRuntime.ts'
import { CodexProcess } from './CodexProcess.ts'

export class CodexProvider implements Provider {
  readonly signInMessage =
    'Codex is not signed in. Run codex login for this Codex home, then refresh, or import an API key.'
  private readonly host: ProviderHost
  /** The API key that the user imported, if any. */
  private readonly credential: () => string | null

  constructor(host: ProviderHost, credential: () => string | null) {
    this.host = host
    this.credential = credential
  }

  environment(): NodeJS.ProcessEnv {
    const home = this.host.home()
    return { ...providerEnvironment(), ...(home ? { CODEX_HOME: home } : {}) }
  }

  async connect(signal: AbortSignal): Promise<CodexProcess> {
    const { runtime } = this.host
    const previous = runtime.process
    if (previous instanceof CodexProcess && previous.running) return previous
    runtime.process = undefined
    await previous?.stop()
    const credential = this.credential()
    const args = ['app-server', '--listen', 'stdio://']
    // An imported API key is never written into Codex's own auth.json.
    if (credential) args.push('-c', 'cli_auth_credentials_store="ephemeral"')
    const process = new CodexProcess({
      executable: requireExecutable(runtime),
      args,
      env: this.environment(),
      cwd: homedir(),
      onExit: () => this.host.exited(process)
    })
    this.host.adopt(process)
    await process.initialize(signal)
    if (credential) await process.useApiKey(credential, signal)
    return process
  }

  async inspect(signal: AbortSignal): Promise<ProviderInspection> {
    const process = await this.connect(signal)
    signal.throwIfAborted()
    const { authenticated, plan } = await process.readAccount(signal)
    return {
      version: process.version,
      authenticated,
      plan,
      models: authenticated ? await process.listModels(signal) : []
    }
  }

  async readAllowance(signal: AbortSignal): Promise<AllowanceAnswer> {
    const { process } = this.host.runtime
    if (!(process instanceof CodexProcess) || !process.running)
      throw new AllowanceReadingError({ reason: 'notRunning' })
    const result = await process.readAllowance(signal)
    const entries =
      result.rateLimitsByLimitId && Object.keys(result.rateLimitsByLimitId).length
        ? Object.entries(result.rateLimitsByLimitId)
        : result.rateLimits
          ? [['codex', result.rateLimits] as [string, NonNullable<typeof result.rateLimits>]]
          : []
    const at = new Date().toISOString()
    const groups = entries.map(([id, limits]) => ({
      id,
      name: id === 'codex' ? null : id,
      kind: (id === 'codex' ? 'plan' : 'separate') as 'plan' | 'separate',
      windows: (['primary', 'secondary'] as const).flatMap((position) => {
        const window = limits[position]
        return window
          ? [
              {
                id: position,
                name: null,
                usedPercent: window.usedPercent,
                windowDurationMins: window.windowDurationMins ?? null,
                resetsAt: window.resetsAt ?? null,
                readAt: at
              }
            ]
          : []
      })
    }))
    return groups.some((group) => group.windows.length)
      ? { groups }
      : { reason: this.credential() ? 'apiKey' : 'notReported' }
  }
}
