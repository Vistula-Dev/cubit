import { useEffect, useState } from 'react'
import type { GitHubReply } from '../../../../shared/integrations/github/contracts'

interface GitHubWorkItemProps {
  projectId: string
  workItemId: string
}

interface PublicationReadiness {
  blocker: string | null
  reviewRequired: boolean
}

function publicationBlocker(reply: GitHubReply | null): string | null {
  if (!reply) return 'Checking GitHub connection…'
  if (!reply.ok) return reply.error
  if (!reply.connected)
    return 'Set up pull requests to choose this Project’s repository and target branch.'
  if (!reply.branch) return 'Start implementation to create this task’s working branch.'
  if (reply.pullRequest?.state === 'merged')
    return 'This pull request has been merged. Start a new Work Item for further changes.'
  if (reply.pullRequest?.state === 'closed')
    return 'This pull request is closed. Reopen it on GitHub, then refresh to push more changes.'
  return null
}

export function usePublicationReadiness({
  projectId,
  workItemId,
  status
}: GitHubWorkItemProps & { status: GitHubReply | null }): PublicationReadiness {
  const [result, setResult] = useState<{ status: GitHubReply; reply: GitHubReply } | null>(null)
  const blocker = publicationBlocker(status)
  useEffect(() => {
    if (blocker || !status) return
    let current = true
    void window.api.integrations.github
      .request({ action: 'preview', projectId, workItemId, metadataOnly: true })
      .catch((): GitHubReply => ({
        ok: false,
        error: 'Could not check accepted changes. Refresh to retry.'
      }))
      .then((reply) => {
        if (current) setResult({ status, reply })
      })
    return () => {
      current = false
    }
  }, [blocker, status, projectId, workItemId])
  const ready = (blocker: string | null): PublicationReadiness => ({
    blocker,
    reviewRequired:
      !publicationBlocker(status) &&
      result?.status === status &&
      !result.reply.ok &&
      result.reply.reviewRequired === true
  })
  if (blocker) return ready(blocker)
  if (!result || result.status !== status) return ready('Checking accepted changes…')
  if (!result.reply.ok) return ready(result.reply.error)
  if (!result.reply.preview) return ready('Could not check accepted changes. Refresh to retry.')
  if (!result.reply.preview.commits.length)
    return ready('There are no accepted changes to publish.')
  return ready(null)
}
