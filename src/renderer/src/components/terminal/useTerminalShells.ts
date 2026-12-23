import { useEffect, useState } from 'react'
import type { TerminalShell } from '../../../../shared/terminal'

export interface TerminalShells {
  shells: TerminalShell[]
  /** The shell that a new terminal opens with. */
  shellId: string | null
  setShellId: (id: string | null) => void
  error: string | null
}

export function useTerminalShells(): TerminalShells {
  const [shells, setShells] = useState<TerminalShell[]>([])
  const [shellId, setShellId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    void window.api.terminal
      .request({ action: 'shells' })
      .then((reply) => {
        if (!current) return
        if (!reply.ok) setError(reply.error)
        else {
          setShells(reply.shells)
          setShellId(reply.shells[0]?.id ?? null)
          if (!reply.shells.length) setError('No supported shells were found.')
        }
      })
      .catch(() => {
        if (current) setError('Could not discover installed shells.')
      })
    return () => {
      current = false
    }
  }, [])
  return { shells, shellId, setShellId, error }
}
