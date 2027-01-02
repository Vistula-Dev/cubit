import { Anchor, Group, Stack, Text, Tooltip } from '@mantine/core'
import {
  ArrowSquareOutIcon,
  CaretDownIcon,
  CheckCircleIcon,
  ClockIcon,
  UsersIcon,
  WarningCircleIcon,
  XCircleIcon
} from '@phosphor-icons/react'
import type { ReactNode } from 'react'
import type {
  GitHubPullRequestApprovals,
  GitHubPullRequestCheck,
  GitHubPullRequestRequirements
} from '../../../../shared/integrations/github/contracts'

export interface PullRequestRequirementListProps {
  requirements: GitHubPullRequestRequirements | undefined
  pullRequestUrl: string
  /** Shown with the conflict, for what the user can do about it. */
  conflictActions?: ReactNode
  /** Shown beside each failed check. */
  failedCheckAction?: FailedCheckAction
}

type FailedCheckAction = (check: GitHubPullRequestCheck) => ReactNode

type CheckCounts = Record<GitHubPullRequestCheck['result'], number>

const checkStates = {
  passed: {
    label: 'Passed',
    icon: CheckCircleIcon,
    color: 'text-kanban-done',
    bar: 'bg-kanban-done'
  },
  running: { label: 'Running', icon: ClockIcon, color: 'text-proposal-4', bar: 'bg-proposal-4' },
  failed: { label: 'Failed', icon: XCircleIcon, color: 'text-danger', bar: 'bg-danger' }
} as const

function ExternalLink({
  href,
  children
}: {
  href: string
  children: ReactNode
}): React.JSX.Element {
  return (
    <Anchor
      href={href}
      target="_blank"
      rel="noreferrer"
      size="xs"
      className="!inline-flex max-w-full min-w-0 !items-center gap-1 !text-foreground underline align-middle"
    >
      <span className="min-w-0 break-words">{children}</span>
      <ArrowSquareOutIcon size={12} className="shrink-0" aria-hidden="true" />
    </Anchor>
  )
}

function RequirementRow({
  icon,
  action,
  children
}: {
  icon: ReactNode
  action?: ReactNode
  children: ReactNode
}): React.JSX.Element {
  return (
    <li className="flex items-center gap-2">
      <span className="inline-flex shrink-0 items-center">{icon}</span>
      <span className="flex min-w-0 flex-1 items-center break-words">{children}</span>
      {action}
    </li>
  )
}

function CheckStateIcon({
  result
}: {
  result: GitHubPullRequestCheck['result']
}): React.JSX.Element {
  const { label, icon: Icon, color } = checkStates[result]
  return (
    <Tooltip label={label} events={{ hover: true, focus: true, touch: false }}>
      <span role="img" aria-label={label} tabIndex={0} className="inline-flex items-center">
        <Icon size={14} className={color} aria-hidden="true" />
      </span>
    </Tooltip>
  )
}

function CheckItem({
  check,
  failedCheckAction
}: {
  check: GitHubPullRequestCheck
  failedCheckAction?: FailedCheckAction
}): React.JSX.Element {
  return (
    <RequirementRow
      icon={<CheckStateIcon result={check.result} />}
      action={check.result === 'failed' && failedCheckAction?.(check)}
    >
      {check.url ? (
        <ExternalLink href={check.url}>{check.name}</ExternalLink>
      ) : (
        <Text span size="xs" className="!text-foreground">
          {check.name}
        </Text>
      )}
    </RequirementRow>
  )
}

function checkSummary(counts: CheckCounts): string {
  const pending = (['running', 'failed'] as const)
    .filter((state) => counts[state] > 0)
    .map((state) => `${counts[state]} ${state}`)
  return pending.length ? pending.join(', ') : 'All passed'
}

function ChecksBar({ counts }: { counts: CheckCounts }): React.JSX.Element {
  const total = counts.passed + counts.running + counts.failed
  return (
    <span
      role="img"
      aria-label={`${counts.passed} passed, ${counts.running} running, ${counts.failed} failed`}
      className="flex h-1.5 w-full overflow-hidden rounded-full bg-background-secondary"
    >
      {(['passed', 'running', 'failed'] as const).map((state) =>
        counts[state] > 0 ? (
          <span
            key={state}
            className={checkStates[state].bar}
            style={{ width: `${(counts[state] / total) * 100}%` }}
          />
        ) : null
      )}
    </span>
  )
}

function ChecksSummary({
  title,
  counts
}: {
  title: string
  counts: CheckCounts
}): React.JSX.Element {
  return (
    <>
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <Text span size="xs" fw={600} className="!text-foreground">
            {title}
          </Text>
          <Text span size="xs" className="!text-foreground-secondary">
            {checkSummary(counts)}
          </Text>
        </span>
        <ChecksBar counts={counts} />
      </span>
      <CaretDownIcon
        size={14}
        aria-hidden="true"
        className="shrink-0 text-foreground-secondary transition-transform group-open:rotate-180"
      />
    </>
  )
}

function ChecksGroup({
  title,
  checks,
  failedCheckAction
}: {
  title: string
  checks: GitHubPullRequestCheck[]
  failedCheckAction?: FailedCheckAction
}): React.JSX.Element {
  const counts = checks.reduce<CheckCounts>(
    (current, { result }) => {
      current[result]++
      return current
    },
    { passed: 0, running: 0, failed: 0 }
  )
  return (
    <details
      role="group"
      aria-label={title}
      className="group rounded border border-foreground-secondary/20"
    >
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded px-3 py-2 hover:bg-background-secondary focus-visible:outline-foreground [&::-webkit-details-marker]:hidden">
        <ChecksSummary title={title} counts={counts} />
      </summary>
      <ul className="flex flex-col gap-2 border-t border-foreground-secondary/20 px-3 py-2">
        {checks.map((check, index) => (
          <CheckItem
            key={`${check.name}-${check.url ?? index}`}
            check={check}
            failedCheckAction={failedCheckAction}
          />
        ))}
      </ul>
    </details>
  )
}

function approvalMessage(missing: GitHubPullRequestApprovals['missing']): string | null {
  if (missing === null) return 'Approval required'
  if (missing <= 0) return null
  return missing === 1 ? '1 approval missing' : `${missing} approvals missing`
}

function RequiredBlockers({
  approvals,
  conflicts,
  conflictActions
}: {
  approvals: GitHubPullRequestApprovals
  conflicts: boolean
  conflictActions?: ReactNode
}): React.JSX.Element | null {
  const missing = approvalMessage(approvals.missing)
  if (!missing && !approvals.changesRequested && !conflicts) return null
  return (
    <ul aria-label="Required by GitHub" className="flex flex-col gap-2">
      {conflicts && (
        <RequirementRow
          icon={<WarningCircleIcon size={14} className="text-danger" aria-hidden="true" />}
        >
          <Text span size="xs" className="!text-foreground">
            Merge conflicts must be resolved
          </Text>
        </RequirementRow>
      )}
      {conflicts && conflictActions && <li>{conflictActions}</li>}
      {approvals.changesRequested && (
        <RequirementRow icon={<XCircleIcon size={14} className="text-danger" aria-hidden="true" />}>
          <Text span size="xs" className="!text-foreground">
            Changes requested by reviewer
          </Text>
        </RequirementRow>
      )}
      {missing && (
        <RequirementRow
          icon={<UsersIcon size={14} className="text-proposal-4" aria-hidden="true" />}
        >
          <Text span size="xs" className="!text-foreground">
            {missing}
          </Text>
        </RequirementRow>
      )}
    </ul>
  )
}

function RequirementNotice({
  icon,
  children
}: {
  icon: ReactNode
  children: ReactNode
}): React.JSX.Element {
  return (
    <Group gap="xs" wrap="nowrap" align="center">
      {icon}
      <Text size="xs" className="!text-foreground-secondary">
        {children}
      </Text>
    </Group>
  )
}

function UnavailableRequirements({
  pullRequestUrl
}: {
  pullRequestUrl: string
}): React.JSX.Element {
  return (
    <Stack gap="xs">
      <RequirementNotice
        icon={
          <WarningCircleIcon size={14} className="shrink-0 text-proposal-4" aria-hidden="true" />
        }
      >
        GitHub has not said what is missing.
      </RequirementNotice>
      <ExternalLink href={pullRequestUrl}>View on GitHub</ExternalLink>
    </Stack>
  )
}

function CheckGroups({
  requirements: { required, optional },
  failedCheckAction
}: {
  requirements: Extract<GitHubPullRequestRequirements, { status: 'available' }>
  failedCheckAction?: FailedCheckAction
}): React.JSX.Element {
  return (
    <>
      {required.length > 0 && (
        <ChecksGroup
          title="Required checks"
          checks={required}
          failedCheckAction={failedCheckAction}
        />
      )}
      {optional.length > 0 && (
        <ChecksGroup
          title="Optional checks"
          checks={optional}
          failedCheckAction={failedCheckAction}
        />
      )}
    </>
  )
}

/** Summarizes GitHub checks while keeping approval and conflict blockers visible. */
export function PullRequestRequirementList({
  requirements,
  pullRequestUrl,
  conflictActions,
  failedCheckAction
}: PullRequestRequirementListProps): React.JSX.Element | null {
  if (!requirements) return null
  if (requirements.status === 'unavailable')
    return <UnavailableRequirements pullRequestUrl={pullRequestUrl} />
  const hasChecks = requirements.required.length > 0 || requirements.optional.length > 0
  const hasBlockers =
    requirements.conflicts ||
    requirements.approvals.changesRequested ||
    requirements.approvals.missing === null ||
    requirements.approvals.missing > 0
  const satisfied =
    !hasBlockers &&
    requirements.required.every(({ result }) => result === 'passed') &&
    requirements.optional.every(({ result }) => result === 'passed')
  return (
    <Stack gap="xs" component="section" aria-label="GitHub requirements">
      {satisfied && (
        <RequirementNotice
          icon={
            <CheckCircleIcon size={14} className="shrink-0 text-kanban-done" aria-hidden="true" />
          }
        >
          All GitHub requirements satisfied
        </RequirementNotice>
      )}
      <RequiredBlockers
        approvals={requirements.approvals}
        conflicts={requirements.conflicts}
        conflictActions={conflictActions}
      />
      <CheckGroups requirements={requirements} failedCheckAction={failedCheckAction} />
      {hasChecks && (
        <ExternalLink href={requirements.checksUrl ?? pullRequestUrl}>View all checks</ExternalLink>
      )}
    </Stack>
  )
}
