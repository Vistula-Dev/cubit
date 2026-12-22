import { useCallback, useState } from 'react'
import type { EditingRequest } from '../../../../shared/editing'

/** Performs text editing actions in the main process and says when one failed. */
export function useEditingRequest(): {
  error: string | null
  execute: (request: EditingRequest) => void
} {
  const [error, setError] = useState<string | null>(null)
  const execute = useCallback((request: EditingRequest): void => {
    setError(null)
    void window.api.editing
      .execute(request)
      .catch(() => setError('The editing action could not be completed.'))
  }, [])
  return { error, execute }
}
