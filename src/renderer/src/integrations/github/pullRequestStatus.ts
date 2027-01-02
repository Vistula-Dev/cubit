import type { GitHubReply } from '../../../../shared/integrations/github/contracts'

export function pullRequestStatus(reply: GitHubReply<'syncWorkItem'> | null): string {
  if (!reply) return 'Checking for a pull request…'
  if (reply.ok)
    return reply.connected && reply.branch
      ? 'No pull request found'
      : reply.connected
        ? 'A branch is created when implementation starts.'
        : 'Pull requests not configured'
  if (!reply.pullRequest) return 'Could not check GitHub'
  const time = new Date(reply.pullRequest.syncedAt).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  })
  return 'Could not check GitHub. Showing the state from ' + time + '.'
}
