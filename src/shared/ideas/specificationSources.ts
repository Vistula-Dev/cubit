import { z } from 'zod'
import type { Idea } from './ideas.ts'

const count = z.number().int().nonnegative()

/** What one discussion holds for a Specification, whether or not it is included. */
const specificationSourceSchema = z
  .object({
    conversationId: z.uuid(),
    included: z.boolean(),
    /** Messages of completed Turns. Only these can be evidence. */
    messages: count,
    /** Messages of Turns that did not complete, which are always left out. */
    unfinished: count,
    /** Those of `messages` whose Turn did not read the Project that the Idea has now. */
    otherProject: count
  })
  .strict()
export type SpecificationSource = z.infer<typeof specificationSourceSchema>

/** What the next request for a Specification would send. */
export const specificationSourcesSchema = z
  .object({
    discussions: z.array(specificationSourceSchema),
    /** Included discussions with at least one message. */
    contributing: z.array(z.uuid()),
    messages: count,
    findings: count,
    /** Findings that are not decisions and have all of their evidence in excluded discussions. */
    leftOutFindings: count,
    decisions: count,
    openQuestions: count,
    /** The number of the saved revision that the draft starts from. */
    revision: z.number().int().positive().nullable()
  })
  .strict()
export type SpecificationSources = z.infer<typeof specificationSourcesSchema>

/** The discussions that feed the Specification of an Idea. New ones do until they are excluded. */
export function includedDiscussions<Discussion extends { id: string }>(
  { excludedConversationIds = [] }: Pick<Idea, 'excludedConversationIds'>,
  discussions: readonly Discussion[]
): Discussion[] {
  return discussions.filter(({ id }) => !excludedConversationIds.includes(id))
}
