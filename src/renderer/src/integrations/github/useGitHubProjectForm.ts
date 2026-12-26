import { useEffect, useState } from 'react'
import { DEFAULT_GITHUB_PUSH_TIMEOUT_MINUTES } from '../../../../shared/integrations/github/contracts'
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
  pushTimeoutMinutes: number
  discovery: ReturnType<typeof useGitHubRepository>
  ready: boolean
  busy: boolean
  error: string | null
  selectRemote: (value: string | null) => void
  selectBranch: (value: string | null) => void
  selectMergeMethod: (value: GitHubMergeMethod) => void
  setAutoMerge: (value: boolean) => void
  setPushTimeoutMinutes: (value: number) => void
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
  const [chosenMethod, setChosenMethod] = useState(binding?.mergeMethod ?? null)
  const [pushTimeoutMinutes, setPushTimeoutMinutes] = useState(
    binding?.pushTimeoutMinutes ?? DEFAULT_GITHUB_PUSH_TIMEOUT_MINUTES
  )
  const [autoMerge, setAutoMerge] = useState(binding?.autoMerge ?? false)
  const [requested, setRequested] = useState(false)
  const discovery = useGitHubRepository(projectId, remote ?? '', refreshVersion)
  const action = useGitHubAction()
  const baseBranch = selection ?? discovery.defaultBranch
  const mergeMethod = chosenMethod ?? discovery.mergeOptions?.methods[0] ?? 'squash'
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
        binding.autoMerge === autoMerge &&
        binding.pushTimeoutMinutes === pushTimeoutMinutes)
    )
      return
    const result = await action.run({
      action: 'bind',
      projectId,
      remote: remote!,
      baseBranch: baseBranch!,
      mergeMethod,
      autoMerge,
      pushTimeoutMinutes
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
    mergeMethod,
    autoMerge,
    pushTimeoutMinutes,
    discovery,
    ready,
    busy: action.busy,
    error: action.error,
    selectRemote: (value: string | null): void => {
      setRequested(false)
      setRemote(value)
      setSelection(null)
      setChosenMethod(null)
      setAutoMerge(false)
    },
    selectBranch: setSelection,
    selectMergeMethod: setChosenMethod,
    setAutoMerge,
    setPushTimeoutMinutes,
    requestSave: (): void => {
      if (remote) setRequested(true)
    },
    save,
    disconnect
  }
}
