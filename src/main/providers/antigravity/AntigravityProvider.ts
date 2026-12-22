import type { Allowance } from '../../../shared/providers.ts'
import { antigravityEnvironment } from '../discovery.ts'
import type { HostedProvider, ProviderHost, ProviderInspection } from '../HostedProvider.ts'
import { requireExecutable } from '../ProviderRuntime.ts'
import { AntigravityProcess } from './AntigravityProcess.ts'
import { readAntigravityUsage } from './antigravityUsage.ts'

export class AntigravityProvider implements HostedProvider {
  readonly signInMessage =
    'Antigravity is not signed in. Run agy login in a terminal, then refresh.'
  private readonly host: ProviderHost

  constructor(host: ProviderHost) {
    this.host = host
  }

  environment(): NodeJS.ProcessEnv {
    return antigravityEnvironment(this.host.home())
  }

  async connect(): Promise<AntigravityProcess> {
    const { runtime } = this.host
    if (runtime.process instanceof AntigravityProcess && runtime.process.running)
      return runtime.process
    const process = new AntigravityProcess({
      executable: requireExecutable(runtime),
      env: this.environment(),
      homeDirectory: this.host.home(),
      onExit: () => this.host.exited(process)
    })
    this.host.adopt(process)
    return process
  }

  async inspect(signal: AbortSignal): Promise<ProviderInspection> {
    return (await this.connect()).probe(signal)
  }

  readAllowance(signal: AbortSignal): Promise<Allowance | null> {
    return readAntigravityUsage(requireExecutable(this.host.runtime), this.environment(), signal)
  }
}
