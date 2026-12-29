import {
  specificationContentSchema,
  type Idea,
  type SpecificationContent,
  type SpecificationRevision
} from './ideas.ts'
import { specificationReadiness } from './specificationReadiness.ts'

export function specificationTextChanged(
  content: SpecificationContent,
  revision: SpecificationRevision | undefined
): boolean {
  if (!revision) return true
  const parsed = specificationContentSchema.safeParse({
    ...content,
    decisionIds: revision.content.decisionIds
  })
  return (
    !parsed.success ||
    JSON.stringify(parsed.data) !==
      JSON.stringify(specificationContentSchema.parse(revision.content))
  )
}

export function specificationHasChanges(
  content: SpecificationContent,
  idea: Idea,
  revision: SpecificationRevision | undefined
): boolean {
  return (
    !revision ||
    specificationTextChanged(content, revision) ||
    JSON.stringify(content.decisionIds) !== JSON.stringify(revision.content.decisionIds) ||
    specificationReadiness(idea, revision).contextChanged
  )
}
