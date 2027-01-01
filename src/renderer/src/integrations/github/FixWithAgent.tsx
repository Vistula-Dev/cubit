import { Button, Stack, Text } from '@mantine/core'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import type {
  GitHubPullRequest,
  GitHubPullRequestProblem,
  GitHubPullRequestRequirements
} from '../../../../shared/integrations/github/contracts'
import { reviewChangeRequestReasons } from '../../../../shared/workItems/review'
import { BlockedAction } from '../../components/BlockedAction'
import { secondaryClass } from '../../components/controlClasses'
import { ReviewChangeDialog } from '../../components/conversations/stages/ReviewChangeDialog'
import { PullRequestRequirementList } from './PullRequestRequirementList'
import type { GitHubWorkItemScope } from './useGitHubWorkItem'
import { usePullRequestRepair, type PullRequestRepair } from './usePullRequestRepair'

/** Outlined, because the panel behind it has the color of the button. */
const actionClass = `${secondaryClass} !border !border-foreground-secondary/40`

interface RepairActionProps {
  repair: PullRequestRepair
  /** The text that says why the action is blocked. */
  describedBy?: string
}

function isPending({ pending }: PullRequestRepair, problem: GitHubPullRequestProblem): boolean {
  return JSON.stringify(pending) === JSON.stringify(problem)
}

function FixWithAgentButton({
  repair,
  describedBy,
  problem,
  name
}: RepairActionProps & { problem: GitHubPullRequestProblem; name: string }): React.JSX.Element {
  return (
    <Button
      size="compact-xs"
      className={`shrink-0 ${actionClass}`}
      aria-label={`Fix with agent… (${name})`}
      aria-describedby={describedBy}
      loading={isPending(repair, problem)}
      disabled={Boolean(repair.blocked) || repair.busy}
      onClick={() => repair.fix(problem)}
    >
      Fix with agent…
    </Button>
  )
}

/** What to do about a branch that conflicts with its target or lacks its latest commits. */
function BranchUpdateActions({
  repair,
  describedBy,
  pr,
  conflict
}: RepairActionProps & { pr: GitHubPullRequest; conflict: boolean }): React.JSX.Element {
  return (
    <Stack gap={4}>
      <div className="flex flex-wrap gap-2">
        {conflict && (
          <FixWithAgentButton
            repair={repair}
            describedBy={describedBy}
            problem={{ kind: 'conflict' }}
            name="merge conflicts"
          />
        )}
        <Button
          size="compact-xs"
          className={actionClass}
          aria-describedby={describedBy}
          disabled={Boolean(repair.blocked) || repair.busy}
          onClick={repair.requestChanges}
        >
          Request changes
        </Button>
        <Button
          component="a"
          href={pr.url}
          target="_blank"
          rel="noreferrer"
          size="compact-xs"
          className={actionClass}
          rightSection={<ArrowSquareOutIcon size={12} aria-hidden />}
        >
          View on GitHub
        </Button>
      </div>
      <Text size="xs" className="!text-foreground-secondary">
        Commits added on GitHub are missing from the local worktree and need a new Review before
        automatic merge.
      </Text>
    </Stack>
  )
}

function BranchUpdateNotice(
  props: RepairActionProps & { pr: GitHubPullRequest; conflict: boolean }
): React.JSX.Element {
  return (
    <Stack gap={4} component="section" aria-label="Branch update">
      <Text size="xs" className="!text-foreground">
        {props.conflict
          ? 'Merge conflicts must be resolved'
          : `The branch is behind ${props.pr.baseBranch}`}
      </Text>
      <BranchUpdateActions {...props} />
    </Stack>
  )
}

function RepairDialog({
  repair: { opened, close }
}: {
  repair: PullRequestRepair
}): React.JSX.Element | null {
  if (!opened) return null
  const { review, workItem, reason } = opened
  const reasons = reviewChangeRequestReasons(review, workItem.timeline)
  return (
    <ReviewChangeDialog
      conversation={review}
      workItem={workItem}
      reasons={[...reasons, reason]}
      onClose={close}
    />
  )
}

/** What GitHub still requires, with the ways to let an agent repair what failed. */
export function PullRequestRepairs({
  scope,
  pr,
  requirements
}: {
  scope: GitHubWorkItemScope
  pr: GitHubPullRequest
  requirements?: GitHubPullRequestRequirements
}): React.JSX.Element {
  const repair = usePullRequestRepair(scope, pr)
  const available = requirements?.status === 'available' ? requirements : null
  const open = pr.state === 'open'
  const listedConflict = open && Boolean(available?.conflicts)
  const conflict = listedConflict || (open && pr.mergeState === 'dirty')
  const behind = open && pr.mergeState === 'behind'
  const failed = [...(available?.required ?? []), ...(available?.optional ?? [])].some(
    ({ result }) => result === 'failed'
  )
  const reason = repair.blocked && (failed || conflict || behind) ? { text: repair.blocked } : null
  return (
    <>
      <BlockedAction reason={reason}>
        {({ describedBy }) => {
          const action = { repair, describedBy, pr }
          return (
            <Stack gap="xs" className="w-full">
              {(behind || (conflict && !listedConflict)) && (
                <BranchUpdateNotice {...action} conflict={conflict} />
              )}
              <PullRequestRequirementList
                requirements={requirements}
                pullRequestUrl={pr.url}
                conflictActions={<BranchUpdateActions {...action} conflict />}
                failedCheckAction={({ name, url }) => (
                  <FixWithAgentButton
                    repair={repair}
                    describedBy={describedBy}
                    problem={{ kind: 'check', name, url }}
                    name={name}
                  />
                )}
              />
            </Stack>
          )
        }}
      </BlockedAction>
      {repair.error && (
        <Text size="xs" role="alert">
          {repair.error}
        </Text>
      )}
      <RepairDialog repair={repair} />
    </>
  )
}
