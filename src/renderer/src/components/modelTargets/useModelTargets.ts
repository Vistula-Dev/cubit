import type { AvailableModelTarget } from '../../../../shared/modelTargets'
import { useMemo } from 'react'
import { availableModelTargets } from '../../../../shared/modelTargets'
import { useProviderStatuses } from './useProviderStatuses'

export function useModelTargets(): AvailableModelTarget[] {
  const { statuses } = useProviderStatuses()
  return useMemo(() => availableModelTargets(statuses), [statuses])
}
