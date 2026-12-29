import type { BreakdownContent, TicketProposal } from '../../../../shared/ideas/ideaDelivery'
import type { SpecificationRevision } from '../../../../shared/ideas/ideas'
import type { DraftChange } from '../workbench/tabContext'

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

function ticketChanges(saved: TicketProposal, edited: TicketProposal, name: string): DraftChange[] {
  const field = (label: string, before: string, after: string): DraftChange[] =>
    before === after ? [] : [{ label: `${name}: ${label}`, text: { saved: before, edited: after } }]
  const references = (label: string, before: unknown[], after: unknown[]): DraftChange[] =>
    JSON.stringify(before) === JSON.stringify(after) ? [] : [{ label: `${name}: ${label}` }]
  return [
    ...(saved.title === edited.title ? [] : [{ label: `${name}: Title` }]),
    ...field('Objective', saved.objective, edited.objective),
    ...field('Scope exclusions', saved.exclusions, edited.exclusions),
    ...field(
      'Acceptance criteria',
      saved.acceptanceCriteria.join('\n'),
      edited.acceptanceCriteria.join('\n')
    ),
    ...references('Requirement references', saved.requirementIds, edited.requirementIds),
    ...references('Decision references', saved.decisionIds, edited.decisionIds),
    ...references('Code blockers', saved.blockers, edited.blockers)
  ]
}

/** Names what a breakdown draft changes, ticket by ticket. */
export function breakdownChanges(saved: BreakdownContent, edited: BreakdownContent): DraftChange[] {
  const name = (ticket: TicketProposal): string => ticket.title || 'New ticket'
  const text = (ticket: TicketProposal): string =>
    [
      ticket.objective,
      ticket.exclusions,
      ...ticket.acceptanceCriteria.map((criterion) => `• ${criterion}`)
    ]
      .filter(Boolean)
      .join('\n')
  return [
    ...edited.tickets.flatMap((ticket) => {
      const previous = saved.tickets.find(({ id }) => id === ticket.id)
      return previous
        ? ticketChanges(previous, ticket, name(previous))
        : [{ label: `${name(ticket)} (added)`, text: { saved: '', edited: text(ticket) } }]
    }),
    ...saved.tickets
      .filter(({ id }) => !edited.tickets.some((ticket) => ticket.id === id))
      .map((ticket) => ({
        label: `${name(ticket)} (removed)`,
        text: { saved: text(ticket), edited: '' }
      })),
    ...(JSON.stringify(saved.deferrals) === JSON.stringify(edited.deferrals)
      ? []
      : [{ label: 'Requirement coverage and deferrals' }])
  ]
}
