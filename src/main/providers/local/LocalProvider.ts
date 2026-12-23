import type { LocalProviderId } from '../../../shared/providers.ts'
import type { ProviderProcess } from '../AgentRuntimeProcess.ts'
import type { ProviderRuntime } from '../ProviderRuntime.ts'
import type { LocalModelMetadata } from './localServer.ts'
import { checkLmStudio, readLmStudioModelMetadata } from './lmStudio.ts'
import { checkOllama, readOllamaModelMetadata } from './ollama.ts'

export interface LocalCheck {
  runtime: ProviderRuntime
  port: number
  signal: AbortSignal
  /** Whether a server that does not run is started. */
  start: boolean
  exited: (process: ProviderProcess) => void
}

/** A server on this computer whose models run through Codex. */
interface LocalProvider {
  /** Reads the state of the server into the status of the provider. */
  check: (check: LocalCheck) => Promise<void>
  /** Confirms that a model can call tools and returns the context window Codex may use. */
  readModel: (port: number, model: string) => Promise<LocalModelMetadata>
}

export const localProviders: Record<LocalProviderId, LocalProvider> = {
  ollama: { check: checkOllama, readModel: readOllamaModelMetadata },
  lmstudio: { check: checkLmStudio, readModel: readLmStudioModelMetadata }
}
