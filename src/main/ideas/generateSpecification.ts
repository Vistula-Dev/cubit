import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { CodexConnection } from '../conversations/CodexConversation.ts'
import { generateIdeaContent, validateDiscussionSources } from './generateIdeaContent.ts'
import type { ConversationModelTarget, ConversationRecord } from '../../shared/conversations.ts'
import {
  ideaRequirementSchema,
  specificationContentSchema,
  type Idea,
  type SpecificationContent
} from '../../shared/ideas.ts'

const generatedContentSchema = specificationContentSchema.omit({ decisionIds: true }).extend({
  requirements: z
    .array(
      ideaRequirementSchema.omit({ id: true }).extend({
        existingId: z.uuid().nullable(),
        sources: ideaRequirementSchema.shape.sources.min(1)
      })
    )
    .min(1)
    .max(1000)
})

export async function generateSpecification(
  idea: Idea,
  conversations: ConversationRecord[],
  cwd: string,
  target: ConversationModelTarget,
  connect: (signal: AbortSignal, target: ConversationModelTarget | null) => Promise<CodexConnection>
): Promise<SpecificationContent> {
  const generated = await generateIdeaContent(
    { idea, conversations, cwd, target, connect },
    generatedContentSchema,
    'Draft an Idea specification',
    "Use the human's requests, corrections, adopted decisions, and answered questions. Do not turn unaccepted agent suggestions or rejected findings into agreed requirements. Do not invent answers to unresolved questions; keep them as open constraints. Every requirement must cite supplied message source objects. Preserve an existing requirement ID as existingId when updating it; use null for new requirements."
  )
  validateDiscussionSources(
    [...generated.sources, ...generated.requirements.flatMap(({ sources }) => sources)],
    conversations
  )
  const existingIds = new Set(idea.revisions.at(-1)?.content.requirements.map(({ id }) => id))
  const usedIds = new Set<string>()
  const requirements = generated.requirements.map(({ existingId, ...requirement }) => {
    if (existingId && (!existingIds.has(existingId) || usedIds.has(existingId)))
      throw new Error('The generated specification contains an invalid requirement reference.')
    const id = existingId ?? randomUUID()
    usedIds.add(id)
    return { ...requirement, id }
  })
  return specificationContentSchema.parse({
    ...generated,
    requirements,
    decisionIds: idea.findings.filter(({ status }) => status === 'adopted').map(({ id }) => id)
  })
}
