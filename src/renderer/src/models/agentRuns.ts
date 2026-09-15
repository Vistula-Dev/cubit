import type { ExecutionProposalRunSnapshot } from '../../../shared/agentRuns.ts'
import type { ExecutionProposal } from '../../../shared/executionProposal.ts'
import type { ProviderStatus } from '../../../shared/providers.ts'
import type { WorkItem } from './WorkItem.ts'

export interface LocalModelSelection {
  provider: 'ollama' | 'lmstudio'
  model: string | null
}

export function getDefaultLocalModelSelection(
  statuses: readonly ProviderStatus[]
): LocalModelSelection | null {
  const localStatuses = statuses.filter(
    (status): status is ProviderStatus & { id: 'ollama' | 'lmstudio' } =>
      status.id !== 'codex' && status.config.enabled
  )
  const status =
    localStatuses.find(({ config }) => config.model) ??
    localStatuses.find(({ available }) => available) ??
    localStatuses[0]
  return status ? { provider: status.id, model: status.config.model || null } : null
}

export function getLatestExecutionProposal(workItem: WorkItem): ExecutionProposal | null {
  const entry = workItem.timeline
    .toReversed()
    .find(({ type }) => type === 'execution_proposal_ready')
  return entry?.type === 'execution_proposal_ready' ? entry.payload : null
}

export function getCurrentExecutionProposalFailure(workItem: WorkItem): string | null {
  const entry = workItem.timeline.at(-1)
  return entry?.type === 'execution_proposal_failed' ? entry.payload.message : null
}

export function recordExecutionProposalRun(
  workItem: WorkItem,
  snapshot: ExecutionProposalRunSnapshot
): boolean {
  if (!workItem.assistanceMode || workItem.id !== snapshot.workItemId) return false
  const runEntries = workItem.timeline.filter(({ agentRunId }) => agentRunId === snapshot.runId)
  if (
    runEntries.some(
      ({ type }) => type === 'execution_proposal_ready' || type === 'execution_proposal_failed'
    )
  )
    return false

  let changed = false
  if (!runEntries.some(({ type }) => type === 'execution_proposal_requested')) {
    workItem.recordTimelineEntry({
      agentRunId: snapshot.runId,
      type: 'execution_proposal_requested',
      description: 'Execution proposal requested.'
    })
    changed = true
  }
  if (snapshot.status === 'completed') {
    workItem.recordTimelineEntry({
      agentRunId: snapshot.runId,
      type: 'execution_proposal_ready',
      description: 'Execution proposal is ready.',
      payload: snapshot.result
    })
    changed = true
  } else if (snapshot.status === 'failed' || snapshot.status === 'interrupted') {
    const message =
      snapshot.status === 'failed'
        ? snapshot.message
        : 'Execution proposal generation was cancelled.'
    workItem.recordTimelineEntry({
      agentRunId: snapshot.runId,
      type: 'execution_proposal_failed',
      description: 'Execution proposal generation failed.',
      payload: { message }
    })
    changed = true
  }
  return changed
}
