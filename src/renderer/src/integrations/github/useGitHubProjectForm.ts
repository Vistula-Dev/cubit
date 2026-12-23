import { useEffect, useState } from 'react'
import type { GitHubBinding } from '../../../../shared/integrations/github/contracts'
import { useGitHubAction } from './useGitHub'
import { useGitHubRepository } from './useGitHubRepository'

interface GitHubProjectFormProps {
  projectId: string
  binding: GitHubBinding | null | undefined
  initialRemote: string | null
  refreshVersion: number
  onSaved: (configured: boolean) => void
}

export interface GitHubProjectForm {
  remote: string | null
  baseBranch: string | null
  discovery: ReturnType<typeof useGitHubRepository>
  ready: boolean
  busy: boolean
  error: string | null
  selectRemote: (value: string | null) => void
  selectBranch: (value: string | null) => void
  requestSave: () => void
  save: (force?: boolean) => Promise<void>
  disconnect: () => Promise<void>
}

export function useGitHubProjectForm({
  projectId,
  binding,
  initialRemote,
  refreshVersion,
  onSaved
}: GitHubProjectFormProps): GitHubProjectForm {
  const [remote, setRemote] = useState(initialRemote)
  const [selection, setSelection] = useState<string | null>(binding?.baseBranch ?? null)
  const [requested, setRequested] = useState(false)
  const discovery = useGitHubRepository(projectId, remote ?? '', refreshVersion)
  const action = useGitHubAction()
  const baseBranch = selection ?? discovery.defaultBranch
  const ready = Boolean(
    remote &&
    !discovery.loading &&
    !discovery.error &&
    baseBranch &&
    discovery.branches.includes(baseBranch)
  )
  const save = async (force = false): Promise<void> => {
    if (
      action.busy ||
      !ready ||
      (!force && binding?.remote === remote && binding.baseBranch === baseBranch)
    )
      return
    const result = await action.run({
      action: 'bind',
      projectId,
      remote: remote!,
      baseBranch: baseBranch!
    })
    if (result) onSaved(true)
  }
  useEffect(() => {
    if (!requested || !ready || action.busy) return
    const timer = setTimeout(() => {
      setRequested(false)
      void save()
    }, 0)
    return () => clearTimeout(timer)
  })
  const disconnect = async (): Promise<void> => {
    setRequested(false)
    const result = await action.run({ action: 'unbind', projectId })
    if (result) {
      setRemote(null)
      setSelection(null)
      onSaved(false)
    }
  }
  return {
    remote,
    baseBranch,
    discovery,
    ready,
    busy: action.busy,
    error: action.error,
    selectRemote: (value: string | null): void => {
      setRequested(false)
      setRemote(value)
      setSelection(null)
    },
    selectBranch: setSelection,
    requestSave: (): void => {
      if (remote) setRequested(true)
    },
    save,
    disconnect
  }
}
