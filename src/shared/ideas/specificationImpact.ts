import type { ExecutionInput } from './executionInput.ts'
import type { IdeaRequirement } from './ideaEvidence.ts'
import type { SpecificationRevision } from './ideas.ts'

function requirementScope(requirement: IdeaRequirement | undefined): unknown {
  if (!requirement) return undefined
  return {
    id: requirement.id,
    text: requirement.text,
    acceptanceCriteria: requirement.acceptanceCriteria.map(({ id, text, sources }) => ({
      id,
      text,
      sources
    })),
    sources: requirement.sources
  }
}

export function specificationImpact(
  input: ExecutionInput,
  revision: SpecificationRevision
): boolean {
  return (
    input.problem !== revision.content.problem ||
    input.intendedBehavior !== revision.content.intendedBehavior ||
    input.constraints !== revision.content.constraints ||
    input.nonGoals !== revision.content.nonGoals ||
    input.requirements.some(
      (requirement) =>
        JSON.stringify(requirementScope(requirement)) !==
        JSON.stringify(
          requirementScope(revision.content.requirements.find(({ id }) => id === requirement.id))
        )
    ) ||
    input.decisions.some(
      (decision) =>
        JSON.stringify(decision) !==
        JSON.stringify(revision.decisions.find(({ id }) => id === decision.id))
    )
  )
}
