import type { AvailableModelTarget } from '../../../../shared/modelTargets'
import { providerNames } from '../../../../shared/providers'

/** The provider is shown separately, so its suffix is dropped from model names. */
export function modelTargetName(target: Pick<AvailableModelTarget, 'name' | 'providerId'>): string {
  return target.name.replace(` · ${providerNames[target.providerId]}`, '')
}
