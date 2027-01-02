import { UserFacingError } from '../../UserFacingError.ts'
import { openCodeEnvironment } from '../discovery.ts'
import type { Provider, ProviderHost, ProviderInspection } from '../Provider.ts'
import { requireExecutable } from '../ProviderRuntime.ts'
import { OpenCodeProcess } from './OpenCodeProcess.ts'
import { listOpenCodeModels } from './openCodeModels.ts'

export class OpenCodeProvider implements Provider {
  readonly signInMessage = 'OpenCode has no models. Run opencode auth login, then refresh.'
  private readonly host: ProviderHost

  constructor(host: ProviderHost) {
    this.host = host
  }

  environment(): NodeJS.ProcessEnv {
    return openCodeEnvironment()
  }

  async connect(): Promise<OpenCodeProcess> {
    const { runtime } = this.host
    if (runtime.process instanceof OpenCodeProcess && runtime.process.running)
      return runtime.process
    const process = new OpenCodeProcess({
      executable: requireExecutable(runtime),
      env: this.environment()
    })
    this.host.adopt(process)
    return process
  }

  /** OpenCode reads credentials from many sources, so its model list is the sign-in check. */
  async inspect(signal: AbortSignal): Promise<ProviderInspection> {
    const process = await this.connect()
    try {
      await process.connect(signal)
      const models = await listOpenCodeModels(
        requireExecutable(this.host.runtime),
        this.environment(),
        signal
      )
      return { version: process.version, authenticated: models.length > 0, models }
    } catch (error) {
      signal.throwIfAborted()
      throw new UserFacingError(
        'OpenCode did not respond. Check the selected opencode executable.',
        {
          cause: error
        }
      )
    }
  }

  /** OpenCode reports cost rather than limits. */
  async readAllowance(): Promise<{ reason: 'notSupported' }> {
    return { reason: 'notSupported' }
  }
}
