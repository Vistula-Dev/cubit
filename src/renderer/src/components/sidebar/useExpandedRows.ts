import { savedIds } from '../../utils/savedValues'
import { useSavedState } from '../../utils/useSavedState'

export interface ExpandedRows {
  has: (id: string) => boolean
  set: (id: string, expanded: boolean) => void
}

/** Remembers which sidebar rows are open. */
export function useExpandedRows(key: string): ExpandedRows {
  const [ids, setIds] = useSavedState(key, savedIds, [])
  return {
    has: (id) => ids.includes(id),
    set: (id, expanded) =>
      setIds((current) => {
        const others = current.filter((item) => item !== id)
        return expanded ? [...others, id] : others
      })
  }
}
