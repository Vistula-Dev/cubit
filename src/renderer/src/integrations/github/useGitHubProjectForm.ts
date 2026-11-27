import { useEffect, useState } from 'react'
import type {
  GitHubBinding,
  GitHubMergeMethod
} from '../../../../shared/integrations/github/contracts'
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
  mergeMethod: GitHubMergeMethod
  autoMerge: boolean
  discovery: ReturnType<typeof useGitHubRepository>
  ready: boolean
  busy: boolean
  error: string
  selectRemote: (value: string | null) => void
  selectBranch: (value: string | null) => void
  selectMergeMethod: (value: GitHubMergeMethod) => void
  setAutoMerge: (value: boolean) => void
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
  const [mergeMethod, setMergeMethod] = useState<GitHubMergeMethod>(
    binding?.mergeMethod ?? 'squash'
  )
  const [autoMerge, setAutoMerge] = useState(binding?.autoMerge ?? false)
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
      (!force &&
        binding?.remote === remote &&
        binding.baseBranch === baseBranch &&
        binding.mergeMethod === mergeMethod &&
        binding.autoMerge === autoMerge)
    )
      return
    const result = await action.run({
      action: 'bind',
      projectId,
      remote: remote!,
      baseBranch: baseBranch!,
      mergeMethod,
      autoMerge
    })
    if (result.ok) onSaved(true)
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
    if (result.ok) {
      setRemote(null)
      setSelection(null)
      onSaved(false)
    }
  }
  return {
    remote,
    baseBranch,
    mergeMethod,
    autoMerge,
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
    selectMergeMethod: setMergeMethod,
    setAutoMerge,
    requestSave: (): void => {
      if (remote) setRequested(true)
    },
    save,
    disconnect
  }
}
