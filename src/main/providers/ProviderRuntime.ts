import { UserFacingError } from '../UserFacingError.ts'
import type { ProviderId, ProviderStatus } from '../../shared/providers.ts'
import type { ProviderProcess } from './AgentRuntimeProcess.ts'
import type { ProviderUpdate } from './ProviderUpdates.ts'

/** What Cubit currently knows about one provider and the process it started for it. */
export interface ProviderRuntime {
  status: Omit<
    ProviderStatus,
    'config' | 'running' | 'busy' | 'available' | 'update' | 'hasCredential' | 'secureStorage'
  >
  update?: ProviderUpdate
  process?: ProviderProcess
  controller?: AbortController
  /** The check or update in progress. */
  operation?: Promise<void>
  /** Whether the check in progress may start a local server. */
  starting?: boolean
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
      plan: null,
      models: [],
      allowance: null,
      allowanceFailure: null,
      allowanceCheckedAt: null,
      lastFailure: null,
      checkedAt: null
    }
  }
}

/** Forgets the account limits, which a stopped or failed provider cannot confirm. */
export function clearAllowance({ status }: ProviderRuntime): void {
  status.allowance = null
  status.allowanceCheckedAt = null
}

export function requireExecutable({ status }: ProviderRuntime): string {
  if (!status.executable)
    throw new UserFacingError(
      'Executable not found. Install the provider or select its executable.'
    )
  return status.executable
}
