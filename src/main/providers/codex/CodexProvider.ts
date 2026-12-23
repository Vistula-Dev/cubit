import { homedir } from 'node:os'
import type { Allowance } from '../../../shared/providers.ts'
import { UserFacingError } from '../../UserFacingError.ts'
import { providerEnvironment } from '../discovery.ts'
import type { HostedProvider, ProviderHost, ProviderInspection } from '../HostedProvider.ts'
import { requireExecutable } from '../ProviderRuntime.ts'
import { CodexProcess } from './CodexProcess.ts'

export class CodexProvider implements HostedProvider {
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

  async readAllowance(signal: AbortSignal): Promise<Allowance> {
    const { process } = this.host.runtime
    if (!(process instanceof CodexProcess) || !process.running)
      throw new UserFacingError('Codex is not running.')
    return process.readAllowance(signal)
  }
}
