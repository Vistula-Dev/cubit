import { z } from 'zod'
import { skillMethodSchema } from './skillMethods.ts'

const text = z.string().trim().min(1).max(20_000)
export const ticketProposalSchema = z
  .object({
    id: z.uuid(),
    title: z.string().trim().min(1).max(200),
    objective: text,
    exclusions: z.string().max(20_000),
    acceptanceCriteria: z.array(text).min(1).max(100),
    requirementIds: z.array(z.uuid()).min(1).max(1000),
    decisionIds: z.array(z.uuid()).max(1000),
    blockers: z.array(z.object({ ticketId: z.uuid(), kind: z.literal('code') }).strict()).max(1000)
  })
  .strict()
export type TicketProposal = z.infer<typeof ticketProposalSchema>
export const breakdownContentSchema = z
  .object({
    tickets: z.array(ticketProposalSchema).min(1).max(100),
    deferrals: z
      .array(
        z
          .object({
            requirementId: z.uuid(),
            kind: z.enum(['deferred', 'gap']),
            reason: text
          })
          .strict()
      )
      .max(1000)
  })
  .strict()
export type BreakdownContent = z.infer<typeof breakdownContentSchema>
export const executionMethodsSchema = z
  .object({
    planning: skillMethodSchema,
    implementation: skillMethodSchema
  })
  .strict()
export type ExecutionMethods = z.infer<typeof executionMethodsSchema>
export const breakdownRevisionSchema = z
  .object({
    id: z.uuid(),
    number: z.number().int().positive(),
    specificationRevisionId: z.uuid(),
    content: breakdownContentSchema,
    method: skillMethodSchema.optional(),
    createdAt: z.iso.datetime(),
    reviewedAt: z.iso.datetime().nullable(),
    batch: z.array(z.object({ ticketId: z.uuid(), workItemId: z.uuid() }).strict()).optional()
  })
  .strict()
export type BreakdownRevision = z.infer<typeof breakdownRevisionSchema>

export function validateBreakdown(
  content: Pick<BreakdownContent, 'tickets' | 'deferrals'>,
  requirementIds: string[],
  decisionIds: string[],
  ready: boolean
): string[] {
  const errors: string[] = []
  const tickets = new Map(content.tickets.map((ticket) => [ticket.id, ticket]))
  if (tickets.size !== content.tickets.length) errors.push('Ticket identities must be unique.')
  const covered = new Set<string>()
  for (const ticket of content.tickets) {
    if (!ticket.acceptanceCriteria.length) errors.push('Every ticket needs acceptance criteria.')
    for (const id of ticket.requirementIds) {
      if (!requirementIds.includes(id)) errors.push('Unknown requirement reference.')
      covered.add(id)
    }
    if (ticket.decisionIds.some((id) => !decisionIds.includes(id)))
      errors.push('Unknown decision reference.')
    for (const edge of ticket.blockers) {
      if (!tickets.has(edge.ticketId)) errors.push('Unknown blocker reference.')
      if (edge.ticketId === ticket.id) errors.push('A ticket cannot block itself.')
    }
  }
  const visited = new Set<string>()
  const visiting = new Set<string>()
  const visit = (id: string): void => {
    if (visiting.has(id)) {
      errors.push('Code blockers contain a cycle.')
      return
    }
    if (visited.has(id)) return
    visiting.add(id)
    tickets.get(id)?.blockers.forEach((edge) => visit(edge.ticketId))
    visiting.delete(id)
    visited.add(id)
  }
  tickets.forEach((ticket) => visit(ticket.id))
  const deferred = new Set<string>()
  for (const deferral of content.deferrals) {
    if (!requirementIds.includes(deferral.requirementId))
      errors.push('Unknown deferred requirement.')
    if (deferred.has(deferral.requirementId) || covered.has(deferral.requirementId))
      errors.push('A requirement cannot have conflicting coverage and deferrals.')
    deferred.add(deferral.requirementId)
    if (ready && deferral.kind === 'gap')
      errors.push('Resolve all coverage gaps before review and creation.')
  }
  if (ready && requirementIds.some((id) => !covered.has(id) && !deferred.has(id)))
    errors.push('Requirement coverage is incomplete.')
  return [...new Set(errors)]
}
