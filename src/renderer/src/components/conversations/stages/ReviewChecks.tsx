import { Accordion, Group, Loader, Stack, Text } from '@mantine/core'
import { CircleIcon, SpinnerGapIcon } from '@phosphor-icons/react'
import { checkTimeoutMinutes } from '../../../../../shared/workItems/checks'
import { getReviewChecks, type ReviewCheck } from '../../../../../shared/workItems/review'
import type { WorkItemTimelineEntry } from '../../../../../shared/workItems/workItemTimeline'

function CheckStatus({
  status,
  animate = true
}: Pick<ReviewCheck, 'status'> & { animate?: boolean }): React.JSX.Element {
  if (status === 'running' && !animate)
    return <SpinnerGapIcon size={12} aria-label="Running" className="text-foreground-secondary" />
  if (status === 'running')
    return <Loader size={12} color="var(--color-foreground)" aria-label="Running" />
  const color =
    status === 'pending'
      ? 'text-proposal-3'
      : status === 'successful'
        ? 'text-kanban-done'
        : 'text-danger'
  return <CircleIcon aria-label={status} className={color} weight="fill" size={12} />
}

function CheckDetails({ check, result }: ReviewCheck): React.JSX.Element {
  return (
    <Stack gap="xs">
      <Text size="sm" fw={600}>
        Command
      </Text>
      <pre className="overflow-auto whitespace-pre-wrap break-all text-sm">
        {result?.command ?? check.script}
      </pre>
      <Text size="sm" fw={600}>
        stdout
      </Text>
      <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs">
        {result?.stdout || '(no output)'}
      </pre>
      <Text size="sm" fw={600}>
        stderr
      </Text>
      <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs">
        {result?.stderr || '(no output)'}
      </pre>
      {result && (
        <Text size="xs">
          Outcome: {result.outcome}; exit code: {result.exitCode ?? 'none'}
        </Text>
      )}
    </Stack>
  )
}

function ChecksSummary({ checks }: { checks: ReviewCheck[] }): React.JSX.Element {
  const running = checks.some((check) => check.status === 'running')
  return (
    <Group gap="sm">
      <Text fw={600}>Automated checks</Text>
      {running && (
        <Text size="xs">
          Each check has a {checkTimeoutMinutes}-minute limit. Checks do not count toward agent
          time.
        </Text>
      )}
      {(['pending', 'running', 'successful', 'failed'] as const).map((status) => (
        <Group key={status} gap={4}>
          <CheckStatus status={status} animate={running} />
          <Text size="xs">
            {checks.filter((check) => check.status === status).length} {status}
          </Text>
        </Group>
      ))}
    </Group>
  )
}

function ChecksList({ checks }: { checks: ReviewCheck[] }): React.JSX.Element {
  return (
    <>
      {checks.length ? (
        <Accordion multiple>
          {checks.map((entry) => (
            <Accordion.Item
              key={entry.check.id}
              value={entry.check.id}
              className="!border-foreground-secondary/20"
            >
              <Accordion.Control>
                <Group gap="xs">
                  <CheckStatus status={entry.status} />
                  <Text size="sm">{entry.check.name}</Text>
                </Group>
              </Accordion.Control>
              <Accordion.Panel>
                <CheckDetails {...entry} />
              </Accordion.Panel>
            </Accordion.Item>
          ))}
        </Accordion>
      ) : (
        <Text size="sm">No automated checks configured.</Text>
      )}
    </>
  )
}

export function ReviewChecks({
  timeline
}: {
  timeline: WorkItemTimelineEntry[]
}): React.JSX.Element {
  const checks = getReviewChecks(timeline)
  return (
    <Accordion variant="contained" className="!bg-background-secondary">
      <Accordion.Item
        value="checks"
        className="!border-foreground-secondary/20 !bg-background-secondary"
      >
        <Accordion.Control>
          <ChecksSummary checks={checks} />
        </Accordion.Control>
        <Accordion.Panel>
          <ChecksList checks={checks} />
        </Accordion.Panel>
      </Accordion.Item>
    </Accordion>
  )
}
