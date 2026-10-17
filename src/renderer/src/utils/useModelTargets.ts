import { useEffect, useState } from 'react'
import type { AvailableModelTarget } from '../../../shared/conversations'
import { providerNames } from '../../../shared/providers'

export function useModelTargets(): AvailableModelTarget[] {
  const [targets, setTargets] = useState<AvailableModelTarget[]>([])
  useEffect(() => {
    let disposed = false
    const refresh = async (): Promise<void> => {
      try {
        const { statuses } = await window.api.providers.request({ action: 'status' })
        if (!disposed)
          setTargets(
            statuses.flatMap((status) =>
              status.available
                ? status.models.map((model) => ({
                    providerId: status.id,
                    modelId: model.id,
                    name: `${model.name} · ${providerNames[status.id]}`,
                    efforts: model.efforts,
                    defaultEffort: model.defaultEffort,
                    capabilities: model.capabilities
                  }))
                : []
            )
          )
      } catch {
        if (!disposed) setTargets([])
      }
    }
    void refresh()
    const timer = setInterval(() => void refresh(), 2000)
    return () => {
      disposed = true
      clearInterval(timer)
    }
  }, [])
  return targets
}
