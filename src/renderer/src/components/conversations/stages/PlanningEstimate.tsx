import { Button, Group, Stack, Text } from '@mantine/core'
import { ArrowClockwiseIcon, CaretRightIcon } from '@phosphor-icons/react'
import { TurnTime } from '../TurnTime'
import { useState } from 'react'
import type { WorkItemData } from '../../../../../shared/projects'
import {
  getCurrentWorkItemTimeline,
  latestTimelineEntry,
  type WorkItemTimelineEntry
} from '../../../../../shared/workItems/workItemTimeline'
import { StartPlanningModal } from './StartPlanningModal'
import { usePlanningStart } from './usePlanningStart'
import { EstimateDetails, EstimateMetrics } from './DifficultyEstimateView'

const retryButtonProps = {
  variant: 'subtle',
  size: 'xs',
  radius: 'xl',
  className: '!bg-transparent !text-foreground-secondary hover:!bg-background'
} as const

function EstimateRetryActions({
  workItemId,
  onRetry,
  onStarted
}: {
  workItemId: string
  onRetry: () => void
  onStarted: () => void
}): React.JSX.Element {
  const [choosingModels, setChoosingModels] = useState(false)
  return (
    <Group gap="xs">
      <Button
        {...retryButtonProps}
        leftSection={<ArrowClockwiseIcon aria-hidden size={14} />}
        aria-label="Retry difficulty estimate"
        onClick={onRetry}
      >
        Retry
      </Button>
      <Button {...retryButtonProps} onClick={() => setChoosingModels(true)}>
        Retry with another model
      </Button>
      {choosingModels && (
        <StartPlanningModal
          workItemId={workItemId}
          onClose={() => setChoosingModels(false)}
          onStarted={onStarted}
        />
      )}
    </Group>
  )
}

function EstimateStatus({
  workItemId,
  request,
  failure
}: {
  workItemId: string
  request?: Extract<WorkItemTimelineEntry, { type: 'planning_requested' }>
  failure?: string
}): React.JSX.Element {
  const [retryStarted, setRetryStarted] = useState(false)
  const { busy, error, start } = usePlanningStart(workItemId, () => setRetryStarted(true))
  const message = busy || retryStarted ? null : (error ?? failure)
  return (
    <Stack gap="xs">
      <Group justify="space-between">
        <Text fw={600}>Difficulty estimate</Text>
        {message && request && (
          <EstimateRetryActions
            workItemId={workItemId}
            onRetry={() =>
              void start(request.payload.estimateTarget, request.payload.planningTarget)
            }
            onStarted={() => setRetryStarted(true)}
          />
        )}
      </Group>
      {request && !message && (
        <TurnTime timing={{ elapsedMs: 0, runningSince: Date.parse(request.timestamp) }} />
      )}
      <Text
        className={message ? 'text-danger' : 'animate-pulse text-foreground-secondary'}
        role={message ? 'alert' : 'status'}
      >
        {message ??
          (request ? 'Preparing the difficulty estimate…' : 'Difficulty estimate pending…')}
      </Text>
    </Stack>
  )
}

export function PlanningEstimate({ workItem }: { workItem: WorkItemData }): React.JSX.Element {
  const timeline = getCurrentWorkItemTimeline(workItem.timeline)
  const requested = timeline.findLastIndex(({ type }) => type === 'planning_requested')
  const events = timeline.slice(Math.max(0, requested))
  const estimate = latestTimelineEntry(events, 'planning_started')?.payload
  const failure = latestTimelineEntry(events, 'planning_failed')
  const request = timeline[requested]
  return (
    <section
      aria-label="Difficulty estimate"
      className="my-4 w-full rounded-lg bg-background-secondary p-3"
    >
      {estimate ? (
        <details className="group">
          <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
            <span className="mb-2 flex items-center justify-between gap-2 font-semibold">
              Difficulty estimate
              <CaretRightIcon aria-hidden size={16} className="shrink-0 group-open:rotate-90" />
            </span>
            <EstimateMetrics estimate={estimate} />
          </summary>
          <div className="mt-3">
            <EstimateDetails estimate={estimate} showMetrics={false} />
          </div>
        </details>
      ) : (
        <EstimateStatus
          key={request?.id}
          workItemId={workItem.id}
          request={request?.type === 'planning_requested' ? request : undefined}
          failure={failure?.payload.message}
        />
      )}
    </section>
  )
}
