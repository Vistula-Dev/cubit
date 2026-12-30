import { useCallback, useEffect, useRef, useState } from 'react'
import type { FieldValues } from './CompareVersions'

/** What the user decided in a comparison. */
export interface Resolution {
  values: FieldValues
  /** The other version that the user saw. */
  base: FieldValues
  /** The drafted values that the decision replaces. */
  mine: FieldValues
}

export interface WriteResult {
  error: string | null
  /** The drafted values of the fields that were saved with other values in the meantime. */
  refused?: FieldValues
}

export interface VersionComparison {
  /** The drafted values to compare, or null while no comparison is open. */
  mine: FieldValues | null
  /** Saves the draft. After a refusal it answers once the user has finished the comparison. */
  save: () => Promise<string | null>
  confirm: (values: FieldValues, compared: FieldValues) => Promise<string | null>
  cancel: () => void
}

const notSaved = 'Not saved, because this was changed elsewhere. Your draft is kept.'

/** Opens a comparison when `write` is refused, and writes again only what the user decided. */
export function useVersionComparison(
  write: (resolution?: Resolution) => Promise<WriteResult>
): VersionComparison {
  const [mine, setMine] = useState<FieldValues | null>(null)
  // Several saves can be refused for one draft. They all wait for the same comparison.
  const waiting = useRef<PromiseWithResolvers<string | null> | null>(null)
  const finish = useCallback((message: string | null) => {
    waiting.current?.resolve(message)
    waiting.current = null
    setMine(null)
  }, [])
  useEffect(() => () => waiting.current?.resolve(notSaved), [])
  // Text typed after the first refusal is refused again, and the newest text is compared.
  const compare = (refused: FieldValues): void => setMine((current) => ({ ...current, ...refused }))
  return {
    mine,
    save: async () => {
      const { error, refused } = await write()
      if (!refused) return error
      compare(refused)
      if (!waiting.current) waiting.current = Promise.withResolvers()
      return waiting.current.promise
    },
    confirm: async (values, compared) => {
      const { error, refused } = await write({ values, base: compared, mine: mine ?? {} })
      if (refused) compare(refused)
      if (!error) finish(null)
      return error
    },
    cancel: () => finish(notSaved)
  }
}
