import { UserFacingError } from '../UserFacingError.ts'
import type { ProviderId, ProviderStatus } from '../../shared/providers.ts'
import type { AgentRuntimeProcess } from './AgentRuntimeProcess.ts'
import type { HarnessUpdate } from './ProviderUpdates.ts'

/** What Cubit currently knows about one provider and the process it started for it. */
export interface ProviderRuntime {
  status: Omit<
    ProviderStatus,
    'config' | 'running' | 'busy' | 'available' | 'update' | 'hasCredential' | 'secureStorage'
  >
  update?: HarnessUpdate
  process?: AgentRuntimeProcess
  controller?: AbortController
  operation?: Promise<void>
}

export function newProviderRuntime(id: ProviderId): ProviderRuntime {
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

export function requireExecutable({ status }: ProviderRuntime): string {
  if (!status.executable)
    throw new UserFacingError(
      'Executable not found. Install the provider or select its executable.'
    )
  return status.executable
}
