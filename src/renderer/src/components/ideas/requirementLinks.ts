import type { BreakdownRevision, TicketProposal } from '../../../../shared/ideas/ideaDelivery.ts'
import { ideaSourceKey, type IdeaRequirement } from '../../../../shared/ideas/ideaEvidence.ts'
import type { Idea, IdeaSource } from '../../../../shared/ideas/ideas.ts'

/** A source message of a requirement, with the numbers of the criteria that cite it. */
export interface RequirementEvidence {
  source: IdeaSource
  criteria: number[]
}

/** Every source of a requirement and of its criteria once, in reading order. */
export function requirementEvidence(
  requirement: Pick<IdeaRequirement, 'sources' | 'acceptanceCriteria'>
): RequirementEvidence[] {
  const evidence = new Map<string, RequirementEvidence>()
  const add = (source: IdeaSource): RequirementEvidence => {
    const key = ideaSourceKey(source)
    const entry = evidence.get(key) ?? { source, criteria: [] }
    evidence.set(key, entry)
    return entry
  }
  requirement.sources.forEach(add)
  for (const { number, sources } of requirement.acceptanceCriteria)
    for (const source of sources) {
      const { criteria } = add(source)
      if (!criteria.includes(number)) criteria.push(number)
    }
  return [...evidence.values()]
}

interface LinkedWorkItem {
  id: string
  executionInput?: { ideaId: string; ticket: Pick<TicketProposal, 'requirementIds'> }
}

export interface RequirementWork<Item> {
  tickets: TicketProposal[]
  workItems: Item[]
}

/** The Work Items for a requirement, and the proposed tickets that have no Work Item yet. */
export function requirementWork<Item extends LinkedWorkItem>(
  requirementId: string,
  idea: Pick<Idea, 'id'> & {
    breakdowns?: Array<Pick<BreakdownRevision, 'content' | 'batch'>>
  },
  workItems: Item[]
): RequirementWork<Item> {
  const breakdown = idea.breakdowns?.at(-1)
  const created = new Set(
    breakdown?.batch
      ?.filter(({ workItemId }) => workItems.some(({ id }) => id === workItemId))
      .map(({ ticketId }) => ticketId)
  )
  return {
    tickets: (breakdown?.content.tickets ?? []).filter(
      ({ id, requirementIds }) => requirementIds.includes(requirementId) && !created.has(id)
    ),
    workItems: workItems.filter(
      ({ executionInput }) =>
        executionInput?.ideaId === idea.id &&
        executionInput.ticket.requirementIds.includes(requirementId)
    )
  }
}

/** The records with these IDs, without links to records that no longer exist. */
export function linkedRecords<Item extends { id: string }>(records: Item[], ids: string[]): Item[] {
  return records.filter(({ id }) => ids.includes(id))
}

/** What a requirement links to in a few words, such as `2 passages · 1 decision`. */
export function summarizeRequirementLinks(
  requirement: IdeaRequirement,
  context: {
    idea: Parameters<typeof requirementWork>[1]
    workItems: LinkedWorkItem[]
    questions: Array<{ id: string }>
    decisions: Array<{ id: string }>
  }
): string {
  const { tickets, workItems } = requirementWork(requirement.id, context.idea, context.workItems)
  const passages = requirementEvidence(requirement).length
  const counts: Array<[number, string]> = [
    [passages, 'passage'],
    [linkedRecords(context.decisions, requirement.decisionIds).length, 'decision'],
    [linkedRecords(context.questions, requirement.questionIds).length, 'question'],
    [tickets.length, 'ticket'],
    [workItems.length, 'Work Item']
  ]
  return [
    ...(passages ? [] : ['No evidence']),
    ...counts.flatMap(([count, name]) =>
      count ? [`${count} ${name}${count === 1 ? '' : 's'}`] : []
    )
  ].join(' · ')
}
