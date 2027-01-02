import { allowanceErrorSchema, type ProviderId } from '../../shared/providers.ts'
import type { AgentRuntimeProcess } from './AgentRuntimeProcess.ts'
import { mergeAllowance, rateLimitsUpdatedSchema } from './allowance.ts'
import type { Provider } from './Provider.ts'
import type { ProviderRuntime } from './ProviderRuntime.ts'

export class AllowanceReadingError extends Error {
  readonly detail: import('../../shared/providers.ts').AllowanceError
  constructor(detail: import('../../shared/providers.ts').AllowanceError) {
    super(detail.reason)
    this.detail = detail
  }
}
export function wasAllowanceReadRecently(runtime: ProviderRuntime): boolean {
  return (
    !!runtime.lastAllowanceReadAt && Date.now() - Date.parse(runtime.lastAllowanceReadAt) < 15000
  )
}
export async function readAllowance(
  _id: ProviderId,
  provider: Provider,
  runtime: ProviderRuntime,
  signal: AbortSignal,
  changed?: () => void
): Promise<void> {
  const { status } = runtime
  status.allowanceReading = true
  changed?.()
  try {
    const answer = await provider.readAllowance(signal)
    signal.throwIfAborted()
    const at = new Date().toISOString()
    runtime.lastAllowanceReadAt = at
    if ('groups' in answer) {
      status.allowance = {
        groups: answer.groups.map((group) => ({
          ...group,
          windows: group.windows.map((window) => ({ ...window, readAt: at }))
        }))
      }
      status.allowanceStatus = null
    } else {
      status.allowance = null
      status.allowanceStatus = { ...answer, at }
    }
  } catch (error) {
    signal.throwIfAborted()
    const at = new Date().toISOString()
    runtime.lastAllowanceReadAt = at
    const parsed = allowanceErrorSchema.safeParse(
      error instanceof AllowanceReadingError ? error.detail : null
    )
    // A failed read keeps the last known limits; their read times show how old they are.
    status.allowanceStatus = {
      ...(parsed.success ? parsed.data : { reason: 'failed' as const }),
      at
    }
  } finally {
    status.allowanceReading = false
  }
}
export function trackAllowance(
  id: ProviderId,
  runtime: ProviderRuntime,
  process: AgentRuntimeProcess,
  changed?: () => void
): void {
  process.onMessage((message) => {
    const update = rateLimitsUpdatedSchema.safeParse(message)
    if (!update.success) return
    const previous = runtime.status.allowance
    const next = mergeAllowance(
      previous,
      update.data.params.rateLimits,
      id,
      (runtime.liveAllowanceValues ??= new Map()),
      new Date().toISOString()
    )
    if (next === previous) return
    runtime.status.allowance = next
    runtime.status.allowanceStatus = null
    changed?.()
  })
}
