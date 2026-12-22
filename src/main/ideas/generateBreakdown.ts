import { UserFacingError } from '../UserFacingError.ts'
import {
  breakdownContentSchema,
  breakdownIssues,
  type BreakdownContent
} from '../../shared/ideas/ideaDelivery.ts'
import { generateIdeaContent, type IdeaGenerationInput } from './generateIdeaContent.ts'
import { promptTasks } from '../conversations/prompts/promptTasks.ts'

export async function generateBreakdown(input: IdeaGenerationInput): Promise<BreakdownContent> {
  const specification = input.idea.revisions.at(-1)
  if (!specification?.reviewedAt)
    throw new UserFacingError('Review the current specification before drafting tasks.')
  const content = await generateIdeaContent(
    input,
    breakdownContentSchema,
    promptTasks.breakdown,
    'Use only the current reviewed specification and adopted decisions. Propose executable tickets with objectives, explicit scope exclusions, and testable acceptance criteria. Preserve existing ticket UUIDs when revising the same task; give new tasks new UUIDs. Reference supplied requirement and adopted decision UUIDs exactly. Code blockers reference ticket UUIDs in this breakdown, must be acyclic, and mean prerequisite code must be delivered first. Cover every requirement in tickets or an explicit deferral/gap with a reason. Do not approve tasks, create Work Items, implement, or publish anything.'
  )
  const errors = breakdownIssues(
    content,
    specification.content.requirements.map(({ id }) => id),
    specification.content.decisionIds,
    false
  )
  if (errors.length) throw new UserFacingError(`Invalid task breakdown: ${errors.join(' ')}`)
  const covered = new Set([
    ...content.tickets.flatMap(({ requirementIds }) => requirementIds),
    ...content.deferrals.map(({ requirementId }) => requirementId)
  ])
  if (specification.content.requirements.some(({ id }) => !covered.has(id)))
    throw new UserFacingError(
      'Generated task breakdown must explicitly cover or defer every requirement.'
    )
  return content
}
