import type { GitHubReply } from '../../../../shared/integrations/github/contracts'
import { useOnScreen } from '../../utils/useOnScreen'
import { useGitHubResource } from './useGitHub'
import { useGitHubBranchPublication } from './useGitHubBranchPublication'

export interface GitHubWorkItemScope {
  projectId: string
  workItemId: string
}

interface GitHubWorkItemState {
  ref: ReturnType<typeof useOnScreen>['ref']
  reply: GitHubReply<'syncWorkItem'> | null
  refresh: () => Promise<void>
  branch: ReturnType<typeof useGitHubBranchPublication>
}

/** Follows the pull request and branch of a Work Item while the section with `ref` is visible. */
export function useGitHubWorkItem({
  projectId,
  workItemId
}: GitHubWorkItemScope): GitHubWorkItemState {
  const { ref, onScreen } = useOnScreen()
  const { reply, refresh } = useGitHubResource(
    { action: 'syncWorkItem', projectId, workItemId },
    60000,
    onScreen
  )
  const branch = useGitHubBranchPublication(projectId, workItemId, onScreen)
  return { ref, reply, refresh, branch }
}
