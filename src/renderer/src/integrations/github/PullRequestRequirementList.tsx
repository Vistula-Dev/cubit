import { Anchor, Group, Stack, Text } from '@mantine/core'
import {
  ArrowSquareOutIcon,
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
}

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
      className="!text-foreground underline inline-flex items-center gap-1"
    >
      {children}
      <ArrowSquareOutIcon size={12} className="shrink-0" aria-hidden="true" />
    </Anchor>
  )
}

function RequirementRow({
  icon,
  children
}: {
  icon: ReactNode
  children: ReactNode
}): React.JSX.Element {
  return (
    <li className="flex items-start gap-1.5">
      <span className="mt-0.5 shrink-0" aria-hidden="true">
        {icon}
      </span>
      <span className="min-w-0 break-words">{children}</span>
    </li>
  )
}

function CheckStateIcon({
  result
}: {
  result: GitHubPullRequestCheck['result']
}): React.JSX.Element {
  return result === 'failed' ? (
    <XCircleIcon size={14} className="text-danger" />
  ) : (
    <ClockIcon size={14} className="text-proposal-4" />
  )
}

function CheckItem({ check }: { check: GitHubPullRequestCheck }): React.JSX.Element {
  const stateLabel = check.result === 'failed' ? 'failed' : 'running'
  return (
    <RequirementRow icon={<CheckStateIcon result={check.result} />}>
      {check.url ? (
        <ExternalLink href={check.url}>{check.name}</ExternalLink>
      ) : (
        <Text span size="xs" className="!text-foreground">
          {check.name}
        </Text>
      )}{' '}
      <Text span size="xs" className="!text-foreground-secondary">
        ({stateLabel})
      </Text>
    </RequirementRow>
  )
}

function approvalMessage(missing: GitHubPullRequestApprovals['missing']): string | null {
  if (missing === null) return 'Approval required'
  if (missing <= 0) return null
  return missing === 1 ? '1 approval missing' : `${missing} approvals missing`
}

function RequiredGroup({
  checks,
  approvals,
  conflicts
}: {
  checks: GitHubPullRequestCheck[]
  approvals: GitHubPullRequestApprovals
  conflicts: boolean
}): React.JSX.Element {
  const missingApprovalText = approvalMessage(approvals.missing)
  return (
    <Stack gap={4} role="group" aria-label="Required by GitHub">
      <Text size="xs" fw={600} className="!text-foreground">
        Required by GitHub
      </Text>
      <ul className="flex flex-col gap-1">
        {conflicts && (
          <RequirementRow icon={<WarningCircleIcon size={14} className="text-danger" />}>
            <Text span size="xs" className="!text-foreground">
              Merge conflicts must be resolved
            </Text>
          </RequirementRow>
        )}
        {approvals.changesRequested && (
          <RequirementRow icon={<XCircleIcon size={14} className="text-danger" />}>
            <Text span size="xs" className="!text-foreground">
              Changes requested by reviewer
            </Text>
          </RequirementRow>
        )}
        {missingApprovalText && (
          <RequirementRow icon={<UsersIcon size={14} className="text-proposal-4" />}>
            <Text span size="xs" className="!text-foreground">
              {missingApprovalText}
            </Text>
          </RequirementRow>
        )}
        {checks.map((check, index) => (
          <CheckItem key={`${check.name}-${check.url ?? index}`} check={check} />
        ))}
      </ul>
    </Stack>
  )
}

function OptionalChecksGroup({
  checks,
  checksHref
}: {
  checks: GitHubPullRequestCheck[]
  checksHref: string
}): React.JSX.Element {
  const summary =
    checks.length === 1
      ? '1 optional GitHub check has not passed'
      : `${checks.length} optional GitHub checks have not passed`
  return (
    <Stack gap={4} role="group" aria-label="Optional GitHub checks">
      <Group gap="xs" wrap="wrap" align="center">
        <Text size="xs" fw={600} className="!text-foreground-secondary">
          {summary}
        </Text>
        <ExternalLink href={checksHref}>View checks</ExternalLink>
      </Group>
      <ul className="flex flex-col gap-1">
        {checks.map((check, index) => (
          <CheckItem key={`${check.name}-${check.url ?? index}`} check={check} />
        ))}
      </ul>
    </Stack>
  )
}

function UnavailableRequirements({
  pullRequestUrl
}: {
  pullRequestUrl: string
}): React.JSX.Element {
  return (
    <Group gap="xs" wrap="wrap" align="center">
      <WarningCircleIcon size={14} className="shrink-0 text-proposal-4" aria-hidden="true" />
      <Text size="xs" className="!text-foreground-secondary">
        GitHub has not said what is missing.
      </Text>
      <ExternalLink href={pullRequestUrl}>View on GitHub</ExternalLink>
    </Group>
  )
}

/** Lists what GitHub still requires and which optional GitHub checks have not passed. */
export function PullRequestRequirementList({
  requirements,
  pullRequestUrl
}: PullRequestRequirementListProps): React.JSX.Element | null {
  if (!requirements) return null
  if (requirements.status === 'unavailable')
    return <UnavailableRequirements pullRequestUrl={pullRequestUrl} />

  const requiredPending = requirements.required.filter(({ result }) => result !== 'passed')
  const optionalPending = requirements.optional.filter(({ result }) => result !== 'passed')
  const hasRequired =
    requirements.conflicts ||
    requirements.approvals.changesRequested ||
    requirements.approvals.missing === null ||
    requirements.approvals.missing > 0 ||
    requiredPending.length > 0

  if (!hasRequired && optionalPending.length === 0) return null

  return (
    <Stack gap="xs" className="pt-1">
      {hasRequired && (
        <RequiredGroup
          checks={requiredPending}
          approvals={requirements.approvals}
          conflicts={requirements.conflicts}
        />
      )}
      {optionalPending.length > 0 && (
        <OptionalChecksGroup
          checks={optionalPending}
          checksHref={requirements.checksUrl ?? pullRequestUrl}
        />
      )}
    </Stack>
  )
}
