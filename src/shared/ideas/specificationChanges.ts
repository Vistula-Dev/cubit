import { specificationContentSchema, type Idea, type SpecificationRevision } from './ideas.ts'
import { specificationDraftIsBlank, type SpecificationDraft } from './specificationDraft.ts'
import { specificationChangeList } from './specificationChangeList.ts'
import { specificationReadiness } from './specificationReadiness.ts'

export function specificationTextChanged(
  content: SpecificationDraft,
  revision: SpecificationRevision | undefined
): boolean {
  if (!revision) return !specificationDraftIsBlank(content)
  const parsed = specificationContentSchema.safeParse({
    ...content,
    decisionIds: revision.content.decisionIds
  })
  if (!parsed.success) return true
  const saved = specificationContentSchema.parse(revision.content)
  return (
    specificationChangeList({ ...revision, content: saved }, { ...revision, content: parsed.data })
      .length > 0
  )
}

export function specificationHasChanges(
  content: SpecificationDraft,
  idea: Idea,
  revision: SpecificationRevision | undefined
): boolean {
  if (!revision) return specificationTextChanged(content, revision)
  return (
    specificationTextChanged(content, revision) ||
    JSON.stringify(content.decisionIds) !== JSON.stringify(revision.content.decisionIds) ||
    specificationReadiness(idea, revision).contextChanged
  )
}
