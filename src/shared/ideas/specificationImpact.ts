import type { ExecutionInput } from './executionInput.ts'
import type { SpecificationRevision } from './ideas.ts'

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
        JSON.stringify(requirement) !==
        JSON.stringify(revision.content.requirements.find(({ id }) => id === requirement.id))
    ) ||
    input.decisions.some(
      (decision) =>
        JSON.stringify(decision) !==
        JSON.stringify(revision.decisions.find(({ id }) => id === decision.id))
    )
  )
}
