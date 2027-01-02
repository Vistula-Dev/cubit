import { Button, Group, Text, Tooltip } from '@mantine/core'
import { ArrowClockwiseIcon } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import type { Conversation } from '../../../../../shared/conversations'
import type {
  RetryActionMode,
  RetrySummary as RetrySummaryData
} from '../../../../../shared/retrySummary'
import { usePlaceTarget } from '../../navigation/usePlaceTarget'
import { buttonClass, secondaryClass } from '../../controlClasses'
import { useTabActive } from '../../workbench/tabContext'
import { useWorkbenchCommands } from '../../workbench/useWorkbenchCommands'
import { RetrySummaryDetails } from './RetrySummaryDetails'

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

function SummaryActions({
  actionLabel,
  explanation,
  disabled,
  loading,
  onRun,
  onCancel
}: {
  actionLabel: string
  explanation: string
  disabled: boolean
  loading: boolean
  onRun: () => void
  onCancel?: () => void
}): React.JSX.Element {
  return (
    <Group gap="xs" wrap="nowrap" className={onCancel ? 'self-end' : undefined}>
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
      <Tooltip
        label={explanation}
        multiline
        maw={320}
        events={{ hover: true, focus: true, touch: false }}
      >
        <span>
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
        </span>
      </Tooltip>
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
  const target = usePlaceTarget<HTMLElement>({
    kind: 'retry',
    conversationId: registerRetryCommand ? conversation.id : ''
  })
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
      ref={target}
      aria-label={mode === 'restartMethod' ? 'Restart summary' : 'Resume summary'}
      className="my-1 w-full rounded-lg border border-foreground-secondary/20 bg-background-secondary px-3 py-2"
    >
      {/* Only the confirmation dialog can cancel; it puts its buttons below the details. */}
      <div className={onCancel ? 'flex flex-col gap-3' : 'flex items-center gap-3'}>
        <div className={onCancel ? undefined : 'min-w-0 flex-1'}>
          {summary ? (
            <RetrySummaryDetails summary={summary} />
          ) : (
            !error && (
              <Text size="xs" className="!text-foreground-secondary">
                Loading summary…
              </Text>
            )
          )}
        </div>
        <SummaryActions
          actionLabel={actionLabel}
          explanation={blockerReason ?? summary?.actionSummary ?? 'Loading summary…'}
          disabled={actionDisabled}
          loading={running}
          onRun={() => void execute()}
          onCancel={onCancel}
        />
      </div>
      {blockerReason && (
        <Text role="alert" size="xs" className="mt-2 !text-danger">
          {blockerReason}
        </Text>
      )}
    </section>
  )
}
