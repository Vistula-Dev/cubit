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
  const sections: readonly string[] = absurd ? ['Scope'] : implementationPlanSections
  const matches = [...content.matchAll(/^## (.+?)\s*$/gm)]
  const parsed = matches.map((match, index) => ({
    heading: match[1],
    body: content.slice(match.index! + match[0].length, matches[index + 1]?.index).trim()
  }))
  const headings = parsed.map(({ heading }) => heading)
  const complete = headings.join('\n') === sections.join('\n')
  const missingTrailingAssumptions =
    !absurd && headings.join('\n') === implementationPlanSections.slice(0, -1).join('\n')
  if ((!complete && !missingTrailingAssumptions) || !parsed[0]?.body) return null
  const normalized = sections
    .map(
      (heading) =>
        `## ${heading}\n\n${parsed.find((section) => section.heading === heading)?.body ?? ''}`
    )
    .join('\n\n')
    .trimEnd()
  return normalized.length <= implementationPlanMaxLength ? normalized : null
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
    const savedPlan = current.findLast(
      (entry) => entry.type === 'implementation_plan_ready' && entry.conversationTurnId === turn.id
    )
    const content =
      (savedPlan?.type === 'implementation_plan_ready' ? savedPlan.payload : undefined) ??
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

export function approvedImplementationPlan(
  workItem?: Pick<WorkItemData, 'timeline'>
): string | null {
  if (!workItem) return null
  return (
    getSavedPlans({ timeline: getCurrentWorkItemTimeline(workItem.timeline) }).at(-1)?.content ??
    null
  )
}

export function isPlanningAccepted(workItem?: WorkItemData): boolean {
  return Boolean(
    approvedImplementationPlan(workItem) ??
    workItem?.promotion?.planningResult.acceptedAt ??
    workItem?.manualPlanningResult?.acceptedAt
  )
}
