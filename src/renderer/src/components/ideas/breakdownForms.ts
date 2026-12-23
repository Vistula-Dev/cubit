import type { BreakdownContent, TicketProposal } from '../../../../shared/ideas/ideaDelivery'
import type { SpecificationRevision } from '../../../../shared/ideas/ideas'

export function readBreakdown(
  form: HTMLFormElement,
  content: BreakdownContent,
  revision: SpecificationRevision
): BreakdownContent {
  const data = new FormData(form)
  const value = (name: string): string => String(data.get(name) ?? '').trim()
  return {
    tickets: content.tickets.map((ticket) => ({
      id: ticket.id,
      title: value(`${ticket.id}:title`),
      objective: value(`${ticket.id}:objective`),
      exclusions: value(`${ticket.id}:exclusions`),
      acceptanceCriteria: value(`${ticket.id}:criteria`)
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
      requirementIds: data.getAll(`${ticket.id}:requirements`).map(String),
      decisionIds: data.getAll(`${ticket.id}:decisions`).map(String),
      blockers: data
        .getAll(`${ticket.id}:blockers`)
        .map((ticketId) => ({ ticketId: String(ticketId), kind: 'code' as const }))
    })),
    deferrals: revision.content.requirements.flatMap(({ id }) => {
      const kind = value(`${id}:coverage`)
      return kind === 'deferred' || kind === 'gap'
        ? [{ requirementId: id, kind, reason: value(`${id}:reason`) }]
        : []
    })
  }
}

export function mergeTickets(
  content: BreakdownContent,
  sourceId: string,
  targetId: string
): BreakdownContent {
  const source = content.tickets.find(({ id }) => id === sourceId)!
  const target = content.tickets.find(({ id }) => id === targetId)!
  const unique = <T>(values: T[]): T[] => [...new Set(values)]
  const merged: TicketProposal = {
    ...target,
    objective: `${target.objective}\n${source.objective}`,
    exclusions: [target.exclusions, source.exclusions].filter(Boolean).join('\n'),
    acceptanceCriteria: unique([...target.acceptanceCriteria, ...source.acceptanceCriteria]),
    requirementIds: unique([...target.requirementIds, ...source.requirementIds]),
    decisionIds: unique([...target.decisionIds, ...source.decisionIds]),
    blockers: [...target.blockers, ...source.blockers]
  }
  return {
    ...content,
    tickets: content.tickets
      .filter(({ id }) => id !== sourceId)
      .map((ticket) => {
        const current = ticket.id === targetId ? merged : ticket
        return {
          ...current,
          blockers: unique(
            current.blockers.map(({ ticketId }) => (ticketId === sourceId ? targetId : ticketId))
          )
            .filter((id) => id !== current.id)
            .map((ticketId) => ({ ticketId, kind: 'code' }))
        }
      })
  }
}
