import {
  executionProposalRunEntries,
  type ExecutionProposalRunSnapshot
} from '../../../shared/agentRuns.ts'
import type { ExecutionProposal } from '../../../shared/executionProposal.ts'
import type { ProviderStatus } from '../../../shared/providers.ts'
import { getCurrentWorkItemTimeline } from '../../../shared/workItemTimeline.ts'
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
  const entry = getCurrentWorkItemTimeline(workItem.timeline)
    .toReversed()
    .find(({ type }) => type === 'execution_proposal_ready')
  return entry?.type === 'execution_proposal_ready' ? entry.payload : null
}

export function getCurrentExecutionProposalFailure(workItem: WorkItem): string | null {
  const entry = getCurrentWorkItemTimeline(workItem.timeline).at(-1)
  return entry?.type === 'execution_proposal_failed' ? entry.payload.message : null
}

export function recordExecutionProposalRun(
  workItem: WorkItem,
  snapshot: ExecutionProposalRunSnapshot
): boolean {
  const entries = executionProposalRunEntries(workItem, snapshot)
  entries.forEach((entry) => workItem.recordTimelineEntry(entry))
  return Boolean(entries.length)
}
