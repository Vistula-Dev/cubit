import { implementationPlanMaxLength, implementationPlanSections } from './implementationPlan.ts'
import type {
  Conversation,
  AvailableModelTarget,
  ConversationModelTarget
} from './conversations.ts'
import type { ConversationTurn } from './conversations.ts'
import type { WorkItemData } from './projects.ts'
import type { ExecutionInput } from './executionInput.ts'
import { getCurrentWorkItemTimeline } from './workItemTimeline.ts'

export interface SavedPlan {
  id: string
  timestamp: string
  content: string
  proposalId: string
  version: number
}

export interface PlanProposal {
  id: string
  content: string
}

export function extractImplementationPlan(text: string, absurd = false): string | null {
  const start = text.search(/^## Scope\s*$/m)
  if (start < 0) return null
  if (/^\s*(?:```|~~~)/m.test(text.slice(0, start))) return null
  const content = text.slice(start).trim()
  if (content.length > implementationPlanMaxLength) return null
  const headings = [...content.matchAll(/^## (.+?)\s*$/gm)].map((match) => match[1])
  return headings.join('\n') === (absurd ? ['Scope'] : implementationPlanSections).join('\n')
    ? content
    : null
}

export function getSavedPlans(workItem: {
  timeline: Readonly<WorkItemData['timeline']>
}): SavedPlan[] {
  return workItem.timeline.flatMap((entry) =>
    entry.type === 'implementation_plan_accepted' && entry.payload
      ? [{ id: entry.id, timestamp: entry.timestamp, ...entry.payload }]
      : []
  )
}

export function getPlanningProposal(
  conversation: Conversation | null,
  workItem: Pick<WorkItemData, 'timeline' | 'promotion'> & { executionInput?: ExecutionInput }
): PlanProposal | null {
  const current = getCurrentWorkItemTimeline(workItem.timeline)
  const requestedAt = current.findLast(
    ({ type }) => type === 'planning_requested' || type === 'moved_to_draft'
  )?.timestamp
  let proposal: PlanProposal | null = null
  for (const turn of conversation?.turns.toReversed() ?? []) {
    if (workItem.executionInput && turn.executionInput?.id !== workItem.executionInput.id) continue
    if (turn.status !== 'completed' || (requestedAt && turn.createdAt < requestedAt)) continue
    const estimate = current.findLast((entry) => entry.type === 'planning_started')
    const content =
      turn.implementationPlan ??
      extractImplementationPlan(
        turn.assistantText,
        estimate?.type === 'planning_started' && estimate.payload.difficulty === 'absurd'
      )
    if (content) {
      proposal = { id: turn.id, content }
      break
    }
  }
  if (!proposal && !requestedAt && workItem.promotion)
    proposal = {
      id: workItem.promotion.sourceDesignMessageId,
      content: workItem.promotion.planningResult.content
    }
  const accepted = getSavedPlans({ timeline: current }).at(-1)
  return proposal && accepted?.content !== proposal.content ? proposal : null
}

export function getPlanningMessage(
  turn: Pick<ConversationTurn, 'assistantText' | 'status' | 'implementationPlan'>
): string {
  const start = turn.assistantText.search(/^## Scope\s*$/m)
  if (
    start < 0 ||
    (turn.status !== 'active' &&
      turn.status !== 'starting' &&
      !turn.implementationPlan &&
      !extractImplementationPlan(turn.assistantText))
  )
    return turn.assistantText
  return (
    turn.assistantText.slice(0, start).trim() ||
    (turn.status === 'completed' &&
    (turn.implementationPlan || extractImplementationPlan(turn.assistantText))
      ? 'Implementation plan created.'
      : '')
  )
}

export function isPlanningEstimatePending(workItem: Pick<WorkItemData, 'timeline'>): boolean {
  return (
    getCurrentWorkItemTimeline(workItem.timeline).findLast(
      ({ type }) =>
        type === 'planning_requested' || type === 'planning_started' || type === 'planning_failed'
    )?.type === 'planning_requested'
  )
}

export function isPlanningTargetAvailable(
  target: ConversationModelTarget | null,
  targets: AvailableModelTarget[]
): boolean {
  return Boolean(
    target &&
    targets.some(
      (model) =>
        model.providerId === target.providerId &&
        model.modelId === target.modelId &&
        (!target.effort || model.efforts?.includes(target.effort))
    )
  )
}

export function canContinuePlanning(
  workItem: Pick<WorkItemData, 'timeline' | 'promotion'>
): boolean {
  const event = getCurrentWorkItemTimeline(workItem.timeline).findLast(
    ({ type }) => type === 'planning_requested' || type === 'planning_started'
  )
  return event?.type === 'planning_started' || (!event && Boolean(workItem.promotion))
}
