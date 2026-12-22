import { useEffect, useState } from 'react'
import type { AvailableModelTarget } from '../../../../shared/conversations'
import { availableModelTargets } from '../../../../shared/modelTargets'

export function useModelTargets(): AvailableModelTarget[] {
  const [targets, setTargets] = useState<AvailableModelTarget[]>([])
  useEffect(() => {
    let disposed = false
    const refresh = async (): Promise<void> => {
      try {
        const reply = await window.api.providers.request({ action: 'status' })
        if (!disposed) setTargets(reply.ok ? availableModelTargets(reply.statuses) : [])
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
