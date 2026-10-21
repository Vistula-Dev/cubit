import { Badge, Button, Group, Stack, Text } from '@mantine/core'
import type { GitHubBranchPublicationStatus } from '../../../../shared/integrations/github/contracts'
import { githubButtonClass, githubSecondaryButtonClass } from './useGitHub'
import { useGitHubBranchPublication } from './useGitHubBranchPublication'

const publicationLabels: Record<GitHubBranchPublicationStatus['state'], string> = {
  unpublished: 'Unpublished',
  publishing: 'Publishing',
  published: 'Published',
  unpushed: 'Changes not pushed',
  failed: 'Publish failed',
  unknown: 'Status unavailable'
}

function PublicationMessage({
  publication
}: {
  publication: GitHubBranchPublicationStatus
}): React.JSX.Element {
  const message =
    publication.error ??
    publication.message ??
    (!publication.branch
      ? 'Start implementation to create this task’s working branch.'
      : publication.state === 'unpushed'
        ? 'Local changes have not been pushed. Review and push accepted changes when ready.'
        : publication.state === 'published'
          ? 'The task branch exists on GitHub. Creating a pull request is a separate manual step.'
          : publication.state === 'publishing'
            ? 'Publishing the task’s starting commit to GitHub…'
            : publication.state === 'unpublished'
              ? 'This task branch has not been published to GitHub.'
              : publication.state === 'unknown'
                ? 'Could not confirm the remote branch. Refresh to check again.'
                : 'Branch publication failed. Your local work is preserved.')
  return (
    <Text size="xs" className="!text-foreground-secondary">
      {message}
    </Text>
  )
}

function BranchPublicationActions({
  snapshot,
  refresh,
  publish
}: ReturnType<typeof useGitHubBranchPublication>): React.JSX.Element {
  const publication = snapshot.publication
  const canPublish = publication?.branch && ['unpublished', 'failed'].includes(publication.state)
  return (
    <Group>
      {canPublish && (
        <Button
          className={githubButtonClass}
          loading={snapshot.busy}
          disabled={snapshot.busy}
          onClick={() => void publish()}
        >
          {publication.state === 'failed' ? 'Retry publishing' : 'Publish branch'}
        </Button>
      )}
      <Button
        size="compact-xs"
        className={githubSecondaryButtonClass}
        onClick={() => void refresh()}
      >
        Refresh branch status
      </Button>
    </Group>
  )
}

function BranchPublicationSummary({
  publication
}: {
  publication: GitHubBranchPublicationStatus | null
}): React.JSX.Element {
  return (
    <>
      <Group gap="xs">
        <Text size="sm" fw={600}>
          Branch publication
        </Text>
        <Badge className="!bg-background-secondary !text-foreground">
          {publication ? publicationLabels[publication.state] : 'Checking publication…'}
        </Badge>
      </Group>
      {publication?.branch && (
        <Text size="xs" className="break-all">
          {publication.branch}
        </Text>
      )}
      {publication && <PublicationMessage publication={publication} />}
    </>
  )
}

export function GitHubBranchPublication({
  projectId,
  workItemId,
  visible
}: {
  projectId: string
  workItemId: string
  visible: boolean
}): React.JSX.Element {
  const control = useGitHubBranchPublication(projectId, workItemId, visible)
  const { snapshot } = control
  const publication = snapshot.publication
  return (
    <Stack
      gap="xs"
      component="section"
      aria-label="Task branch publication"
      className="rounded-md border border-foreground-secondary/20 p-3"
    >
      <BranchPublicationSummary publication={publication} />
      {snapshot.error && snapshot.error !== publication?.error && (
        <Text size="xs" role="alert">
          {snapshot.error}
        </Text>
      )}
      <BranchPublicationActions {...control} />
    </Stack>
  )
}
