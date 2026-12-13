import type { AvailableModelTarget } from '../../../shared/conversations'
import { providerNames } from '../../../shared/providers'

/** Hosted runtimes show their provider separately, so their suffix is dropped from model names. */
export function modelTargetName(target: Pick<AvailableModelTarget, 'name' | 'providerId'>): string {
  return target.providerId === 'codex' ||
    target.providerId === 'claude' ||
    target.providerId === 'antigravity'
    ? target.name.replace(` · ${providerNames[target.providerId]}`, '')
    : target.name
}
