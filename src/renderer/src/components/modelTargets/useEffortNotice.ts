import { useEffect, useState } from 'react'
import type { ConversationModelTarget } from '../../../../shared/modelTargets'

const noticeMs = 4000

/**
 * Whether the selected effort was just changed by choosing another model. It stays false until that
 * choice is really selected, because the main process can refuse it.
 */
export function useEffortNotice(
  selected: ConversationModelTarget | null | undefined
): [changed: boolean, notify: (target: ConversationModelTarget) => void] {
  const [target, setTarget] = useState<ConversationModelTarget | null>(null)
  useEffect(() => {
    if (!target) return
    const timer = setTimeout(() => setTarget(null), noticeMs)
    return () => clearTimeout(timer)
  }, [target])
  const changed =
    !!target &&
    target.providerId === selected?.providerId &&
    target.modelId === selected.modelId &&
    target.effort === selected.effort
  return [changed, setTarget]
}
