import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Allowance } from '../../../shared/providers.ts'
import { claudeCodeEnvironment } from '../discovery.ts'
import type { HostedProvider, ProviderHost, ProviderInspection } from '../HostedProvider.ts'
import { requireExecutable } from '../ProviderRuntime.ts'
import { ClaudeCodeProcess, claudeCodeModels } from './ClaudeCodeProcess.ts'
import { readClaudeCodeStatus } from './claudeCodeStatus.ts'
import { readClaudeCodeUsage } from './claudeCodeUsage.ts'

export class ClaudeCodeProvider implements HostedProvider {
  readonly signInMessage = 'Claude Code is not signed in. Run claude auth login, then refresh.'
  private readonly host: ProviderHost

  constructor(host: ProviderHost) {
    this.host = host
  }

  environment(): NodeJS.ProcessEnv {
    return claudeCodeEnvironment(this.host.home())
  }

  async connect(): Promise<ClaudeCodeProcess> {
    const { runtime } = this.host
    if (runtime.process instanceof ClaudeCodeProcess && runtime.process.running)
      return runtime.process
    const process = new ClaudeCodeProcess({
      executable: requireExecutable(runtime),
      env: this.environment(),
      configDirectory: this.host.home() ?? join(homedir(), '.claude'),
      removeAgentCredits: this.host.removeAgentCredits
    })
    this.host.adopt(process)
    return process
  }

  async inspect(signal: AbortSignal): Promise<ProviderInspection> {
    const status = await readClaudeCodeStatus(
      requireExecutable(this.host.runtime),
      this.environment(),
      signal
    )
    if (!status.authenticated) return { ...status, models: [] }
    await this.connect()
    return { ...status, models: claudeCodeModels }
  }

  readAllowance(signal: AbortSignal): Promise<Allowance | null> {
    return readClaudeCodeUsage(requireExecutable(this.host.runtime), this.environment(), signal)
  }
}
