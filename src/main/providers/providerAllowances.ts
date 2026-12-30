import { providerNames, type ProviderId } from '../../shared/providers.ts'
import type { AgentRuntimeProcess } from './AgentRuntimeProcess.ts'
import { mergeAllowance, rateLimitsUpdatedSchema } from './allowance.ts'
import type { Provider } from './Provider.ts'
import type { ProviderRuntime } from './ProviderRuntime.ts'

const refreshMs = 15000

export function wasAllowanceReadRecently({ status }: ProviderRuntime): boolean {
  const checkedAt = status.allowanceCheckedAt ? Date.parse(status.allowanceCheckedAt) : 0
  return Date.now() - checkedAt < refreshMs
}

/** A failed read keeps the last known limits; their read time shows how old they are. */
export async function readAllowance(
  id: ProviderId,
  provider: Provider,
  { status }: ProviderRuntime,
  signal: AbortSignal
): Promise<void> {
  try {
    const allowance = await provider.readAllowance(signal)
    status.allowance = allowance
    status.allowanceFailure = allowance
      ? null
      : `This ${providerNames[id]} account has no subscription limits.`
    status.allowanceCheckedAt = new Date().toISOString()
  } catch {
    signal.throwIfAborted()
    status.allowanceFailure =
      'Allowance information is unavailable for this account or provider version.'
  }
}

/** Applies the limit changes that a runtime reports as it works. */
export function trackAllowance(
  id: ProviderId,
  { status }: ProviderRuntime,
  process: AgentRuntimeProcess,
  changed?: () => void
): void {
  process.onMessage((message) => {
    const update = rateLimitsUpdatedSchema.safeParse(message)
    if (!update.success) return
    status.allowance = mergeAllowance(status.allowance, update.data.params.rateLimits, id)
    status.allowanceFailure = null
    status.allowanceCheckedAt = new Date().toISOString()
    changed?.()
  })
}
