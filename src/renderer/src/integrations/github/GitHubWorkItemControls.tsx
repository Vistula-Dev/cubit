import { ActionIcon, Button, Group, Stack, Text } from '@mantine/core'
import { ArrowClockwiseIcon, ArrowSquareOutIcon, GitBranchIcon } from '@phosphor-icons/react'
import { useState, type ReactNode } from 'react'
import type {
  GitHubBranchPublicationStatus,
  GitHubPullRequest,
  GitHubReply
} from '../../../../shared/integrations/github/contracts'
import { GitHubCreatePullRequestModal } from './GitHubCreatePullRequestModal'
import { GitHubPublishModal } from './GitHubPublishModal'
import { GitHubReviewOverrideModal } from './GitHubReviewOverrideModal'
import { GitHubMergeControls } from './GitHubMergeControls'
import { PushProgress } from './PushProgress'
import { useGitHubPush } from './useGitHubPush'
import { GitHubPullRequestPicker } from './GitHubPullRequestPicker'
import { usePublicationReadiness } from './usePublicationReadiness'
import type { useGitHubBranchPublication } from './useGitHubBranchPublication'
import { GitHubBranchStatusBadge } from './GitHubStatusBadge'
import { buttonClass, secondaryClass } from '../../components/controlClasses'

interface GitHubWorkItemSummaryProps {
  projectId: string
  workItemId: string
}

interface StatusRowProps {
  icon?: ReactNode
  name: string
  badge?: ReactNode
  refreshLabel: string
  onRefresh: () => Promise<void>
}

export function GitHubStatusRow({
  icon,
  name,
  badge,
  refreshLabel,
  onRefresh
}: StatusRowProps): React.JSX.Element {
  return (
    <Group gap="xs" wrap="nowrap">
      {icon && (
        <span className="shrink-0" aria-hidden="true">
          {icon}
        </span>
      )}
      <Text
        size={icon ? 'sm' : undefined}
        fw={icon ? undefined : 600}
        className="min-w-0"
        truncate="end"
        title={name}
      >
        {name}
      </Text>
      {badge}
      <ActionIcon
        aria-label={refreshLabel}
        title={refreshLabel}
        className={`ml-auto shrink-0 ${secondaryClass}`}
        onClick={() => void onRefresh()}
      >
        <ArrowClockwiseIcon size={16} />
      </ActionIcon>
    </Group>
  )
}

export function GitHubBranchRow({
  publication,
  branch,
  refresh
}: {
  publication: GitHubBranchPublicationStatus | null
  branch?: string | null
  refresh: () => Promise<void>
}): React.JSX.Element {
  const name = publication?.branch ?? branch
  return (
    <GitHubStatusRow
      icon={<GitBranchIcon size={18} />}
      name={name || 'No branch created'}
      badge={name ? <GitHubBranchStatusBadge publication={publication} /> : undefined}
      refreshLabel="Refresh branch status"
      onRefresh={refresh}
    />
  )
}

interface PrimaryActionProps {
  pr: GitHubPullRequest | null | undefined
  published: boolean
  blocker: string | null
  onPublish: () => void
}

function PrimaryAction({
  pr,
  published,
  blocker,
  onPublish
}: PrimaryActionProps): React.JSX.Element {
  return pr ? (
    <Button
      component="a"
      href={pr.url}
      target="_blank"
      rel="noreferrer"
      className={buttonClass}
      rightSection={<ArrowSquareOutIcon size={16} />}
    >
      View pull request
    </Button>
  ) : (
    <Button className={buttonClass} disabled={Boolean(blocker)} onClick={onPublish}>
      {published ? 'Create pull request…' : 'Publish branch'}
    </Button>
  )
}

function SummaryActions({
  details,
  pr,
  published,
  blocker,
  onPublish
}: PrimaryActionProps & { details?: ReactNode }): React.JSX.Element {
  return (
    <Stack gap={4}>
      <div className="flex flex-wrap gap-2 [&>*]:flex-1 [&>*]:basis-40">
        <PrimaryAction pr={pr} published={published} blocker={blocker} onPublish={onPublish} />
        {details}
      </div>
      {blocker && (
        <Text size="xs" className="!text-foreground-secondary">
          {blocker}
        </Text>
      )}
    </Stack>
  )
}

function PublishedActions({
  reply,
  publication,
  blocker,
  onPublish
}: {
  reply: GitHubReply<'syncWorkItem'> | null
  publication: GitHubBranchPublicationStatus | null
  blocker: string | null
  onPublish: () => void
}): React.JSX.Element {
  if (!publication?.remoteCommit && !reply?.pullRequest) return <></>
  return (
    <>
      {publication?.state === 'unpushed' && (
        <Text size="xs" className="!text-foreground-secondary">
          Local changes have not been pushed. Review and push accepted changes when ready.
        </Text>
      )}
      {reply?.pullRequest && (
        <Button className={secondaryClass} disabled={Boolean(blocker)} onClick={onPublish}>
          Review and push changes
        </Button>
      )}
    </>
  )
}

type PublicationMode =
  'publish' | 'pull-request' | 'confirm-review-override' | 'unreviewed-pull-request' | null

interface PublicationProps {
  scope: GitHubWorkItemSummaryProps
  reply: GitHubReply<'syncWorkItem'> | null
  branch: ReturnType<typeof useGitHubBranchPublication>
  refresh: () => Promise<void>
  details?: ReactNode
  detailed?: boolean
  children?: ReactNode
}

function PublicationFeedback({
  scope,
  branch,
  refresh,
  mode,
  onClose,
  onOverride
}: Pick<PublicationProps, 'scope' | 'branch' | 'refresh'> & {
  mode: PublicationMode
  onClose: () => void
  onOverride: () => void
}): React.JSX.Element {
  const publication = branch.snapshot.publication
  const push = useGitHubPush(scope.workItemId)
  // A success is only news while its commit is still the latest, both here and on GitHub.
  const outdated =
    !push?.step &&
    push?.receipt?.state === 'confirmed' &&
    !(publication?.state === 'published' && publication.remoteCommit === push.receipt.push?.commit)
  const modalProps = {
    ...scope,
    onClose,
    onPublished: (): void => {
      void refresh()
      void branch.refresh()
    }
  }
  return (
    <>
      {!outdated && <PushProgress push={push} onChecked={() => void branch.refresh()} />}
      {(branch.snapshot.error || publication?.error) && (
        <Text size="xs" role="alert">
          {branch.snapshot.error || publication?.error}
        </Text>
      )}
      {mode === 'publish' && (
        <GitHubPublishModal {...modalProps} publishedCommit={publication?.remoteCommit} />
      )}
      {mode === 'confirm-review-override' && (
        <GitHubReviewOverrideModal onClose={onClose} onConfirm={onOverride} />
      )}
      {(mode === 'pull-request' || mode === 'unreviewed-pull-request') && (
        <GitHubCreatePullRequestModal
          {...modalProps}
          publishedCommit={publication?.remoteCommit}
          {...(mode === 'unreviewed-pull-request' ? { skipReview: true as const } : {})}
        />
      )}
    </>
  )
}

function ReviewOverrideAction({
  published,
  onClick
}: {
  published: boolean
  onClick: () => void
}): React.JSX.Element {
  return (
    <Stack gap={4}>
      <Button className={secondaryClass} disabled={!published} onClick={onClick}>
        Open PR without review
      </Button>
      {!published && (
        <Text size="xs">Publish the Work Item branch before opening a PR without review.</Text>
      )}
    </Stack>
  )
}

interface PublicationActionsProps extends PublicationProps {
  blocker: string | null
  reviewRequired: boolean
  onPublish: () => void
  onOverride: () => void
}

function PublicationActions({
  scope,
  reply,
  branch,
  refresh,
  details,
  detailed = false,
  blocker,
  reviewRequired,
  onPublish,
  onOverride
}: PublicationActionsProps): React.JSX.Element {
  const pr = reply?.pullRequest
  const publication = branch.snapshot.publication
  const published = publication?.state === 'published' || publication?.state === 'unpushed'
  return (
    <>
      {detailed && reply?.ok && reply.connected && !pr && (
        <GitHubPullRequestPicker {...scope} onLinked={() => void refresh()} onCreate={onPublish} />
      )}
      <SummaryActions
        details={details}
        pr={pr}
        published={published}
        blocker={blocker}
        onPublish={onPublish}
      />
      {reply?.ok && pr && reply.merge && (
        <GitHubMergeControls scope={scope} pr={pr} options={reply.merge} refresh={refresh} />
      )}
      {reviewRequired && !pr && <ReviewOverrideAction published={published} onClick={onOverride} />}
      {detailed && (
        <PublishedActions
          reply={reply}
          publication={publication}
          blocker={blocker}
          onPublish={onPublish}
        />
      )}
    </>
  )
}

export function GitHubPublicationControls(props: PublicationProps): React.JSX.Element {
  const { scope, reply, branch, refresh, children } = props
  const readiness = usePublicationReadiness({ ...scope, status: reply })
  const push = useGitHubPush(scope.workItemId)
  const blocker =
    push?.receipt?.state === 'unknown' && !push.step ? 'Check GitHub first.' : readiness.blocker
  const [mode, setMode] = useState<PublicationMode>(null)
  const publication = branch.snapshot.publication
  const published = publication?.state === 'published' || publication?.state === 'unpushed'
  return (
    <>
      {children}
      <PublicationActions
        {...props}
        blocker={blocker}
        reviewRequired={readiness.reviewRequired}
        onPublish={() => setMode(published && !reply?.pullRequest ? 'pull-request' : 'publish')}
        onOverride={() => setMode('confirm-review-override')}
      />
      <PublicationFeedback
        scope={scope}
        branch={branch}
        refresh={refresh}
        mode={mode}
        // A push that ends after its dialog was closed must not close another one.
        onClose={() => setMode((current) => (current === mode ? null : current))}
        onOverride={() => setMode('unreviewed-pull-request')}
      />
    </>
  )
}
