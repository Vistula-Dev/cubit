import { Button, Group, Text, Tooltip } from '@mantine/core'
import { ArrowClockwiseIcon } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import type { Conversation } from '../../../../../shared/conversations'
import type {
  RetryActionMode,
  RetrySummary as RetrySummaryData
} from '../../../../../shared/retrySummary'
import { buttonClass, secondaryClass } from '../../controlClasses'
import { useTabActive } from '../../workbench/tabContext'
import { useWorkbenchCommands } from '../../workbench/useWorkbenchCommands'

export interface RetrySummaryProps {
  conversation: Conversation
  mode: RetryActionMode
  actionLabel: string
  disabled?: boolean
  modelBlocked?: boolean
  onRun: (expectedTurnId: string | null) => Promise<unknown>
  registerRetryCommand?: boolean
  onCancel?: () => void
}

function useRetrySummary(
  conversation: Conversation,
  mode: RetryActionMode,
  modelBlocked: boolean
): { summary: RetrySummaryData | null; loading: boolean; error: string | null } {
  const tabActive = useTabActive()
  const latestTurn = conversation.turns.at(-1)
  const target = conversation.target
  const queryKey = JSON.stringify([
    conversation.id,
    mode,
    conversation.updatedAt,
    latestTurn?.id ?? null,
    latestTurn?.status ?? null,
    target?.providerId ?? null,
    target?.modelId ?? null,
    target?.effort ?? null,
    conversation.methodRestartAvailable ?? false,
    modelBlocked
  ])
  const [state, setState] = useState<{
    key: string
    summary: RetrySummaryData | null
    error: string | null
  }>({ key: '', summary: null, error: null })

  useEffect(() => {
    if (!tabActive) return
    let active = true
    void window.api.conversations
      .request({ action: 'retrySummary', conversationId: conversation.id, mode })
      .then((reply) => {
        if (!active) return
        if (reply.ok) setState({ key: queryKey, summary: reply.summary, error: null })
        else setState({ key: queryKey, summary: null, error: reply.error })
      })
      .catch(() => {
        if (!active) return
        setState({ key: queryKey, summary: null, error: 'Retry summary could not be loaded.' })
      })
    return () => {
      active = false
    }
  }, [conversation.id, mode, queryKey, tabActive])

  return {
    summary: state.key === queryKey ? state.summary : null,
    loading: state.key !== queryKey,
    error: state.key === queryKey ? state.error : null
  }
}

function SummaryItem({
  label,
  value,
  invalid = false,
  fullWidth = false
}: {
  label: string
  value: string
  invalid?: boolean
  fullWidth?: boolean
}): React.JSX.Element {
  return (
    <div className={fullWidth ? 'sm:col-span-2' : undefined}>
      <dt className="inline text-foreground-secondary">{label}: </dt>
      <dd className={`inline ${invalid ? 'text-danger' : 'text-foreground'}`}>{value}</dd>
    </div>
  )
}

function SummaryDetails({ summary }: { summary: RetrySummaryData }): React.JSX.Element {
  const attachmentText = summary.attachments.files.length
    ? `Not sent again: ${summary.attachments.files.join(', ')}`
    : 'None'
  const changesText = summary.method.changes.map(({ name, kind }) => `${name} (${kind})`).join(', ')
  return (
    <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
      <SummaryItem label="History" value={summary.history.description} />
      <SummaryItem label="Workspace" value={summary.workspaceChangesNote} />
      <SummaryItem
        label="Model"
        value={summary.model.label ?? 'Unavailable'}
        invalid={!summary.model.available}
      />
      <SummaryItem
        label="Method"
        value={summary.method.label}
        invalid={!summary.method.available}
      />
      <SummaryItem
        label="Branch"
        value={summary.branch.name ?? 'Unavailable'}
        invalid={!summary.branch.available}
      />
      <SummaryItem label="Access" value={summary.accessLevel.label} />
      <SummaryItem label="Time" value={summary.timeLimit.label} fullWidth />
      <SummaryItem label="Attached files" value={attachmentText} fullWidth />
      {changesText && <SummaryItem label="Skill changes" value={changesText} fullWidth />}
      <SummaryItem label="Approvals" value={summary.approvals.message} fullWidth />
    </dl>
  )
}

function SummaryHeader({
  actionLabel,
  actionSummary,
  disabled,
  loading,
  blockerReason,
  onRun,
  onCancel
}: {
  actionLabel: string
  actionSummary: string
  disabled: boolean
  loading: boolean
  blockerReason: string | null
  onRun: () => void
  onCancel?: () => void
}): React.JSX.Element {
  const button = (
    <Button
      size="xs"
      radius="xl"
      className={buttonClass}
      leftSection={<ArrowClockwiseIcon aria-hidden size={14} />}
      disabled={disabled}
      loading={loading}
      onClick={onRun}
    >
      {actionLabel}
    </Button>
  )
  return (
    <Group justify="space-between" align="center" gap="xs" wrap="wrap">
      <div className="min-w-0">
        <Text size="xs" fw={600} className="!text-foreground">
          {actionLabel}
        </Text>
        <Text size="xs" className="!text-foreground-secondary">
          {actionSummary}
        </Text>
      </div>
      <Group gap="xs" wrap="nowrap">
        {onCancel && (
          <Button
            size="xs"
            radius="xl"
            className={secondaryClass}
            disabled={loading}
            onClick={onCancel}
          >
            Cancel
          </Button>
        )}
        {blockerReason ? (
          <Tooltip label={blockerReason} multiline maw={320}>
            <span>{button}</span>
          </Tooltip>
        ) : (
          button
        )}
      </Group>
    </Group>
  )
}

/** Shows what Resume or Restart with current skills keeps or changes before continuing. */
export function RetrySummary({
  conversation,
  mode,
  actionLabel,
  disabled = false,
  modelBlocked = false,
  onRun,
  registerRetryCommand = false,
  onCancel
}: RetrySummaryProps): React.JSX.Element {
  const { summary, loading, error } = useRetrySummary(conversation, mode, modelBlocked)
  const [running, setRunning] = useState(false)
  const blockerReason = error ?? (summary && !summary.available ? summary.blockers.join(' ') : null)
  const actionDisabled = disabled || running || loading || !summary?.available
  const execute = async (): Promise<void> => {
    if (actionDisabled || !summary) return
    setRunning(true)
    await Promise.resolve(onRun(summary.expectedTurnId))
      .catch(() => undefined)
      .finally(() => setRunning(false))
  }
  useWorkbenchCommands(
    registerRetryCommand
      ? [{ id: 'run.retry', enabled: !actionDisabled, run: () => void execute() }]
      : []
  )
  return (
    <section
      aria-label={mode === 'restartMethod' ? 'Restart summary' : 'Resume summary'}
      className="my-1 w-full rounded-lg border border-foreground-secondary/20 bg-background-secondary px-3 py-2"
    >
      <SummaryHeader
        actionLabel={actionLabel}
        actionSummary={summary?.actionSummary ?? 'Loading summary…'}
        disabled={actionDisabled}
        loading={running}
        blockerReason={blockerReason}
        onRun={() => void execute()}
        onCancel={onCancel}
      />
      {summary && <SummaryDetails summary={summary} />}
      {blockerReason && (
        <Text role="alert" size="xs" className="mt-2 !text-danger">
          {blockerReason}
        </Text>
      )}
    </section>
  )
}
