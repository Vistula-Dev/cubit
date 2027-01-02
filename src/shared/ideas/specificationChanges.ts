import { specificationContentSchema, type Idea, type SpecificationRevision } from './ideas.ts'
import { specificationDraftIsBlank, type SpecificationDraft } from './specificationDraft.ts'
import { specificationChangeList } from './specificationChangeList.ts'
import { isScopeExcluded } from './scopeExclusions.ts'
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
  const excluded = new Set(
    idea.findings
      .filter((finding) => isScopeExcluded(revision, 'decision', finding))
      .map(({ id }) => id)
  )
  const listed = (ids: string[]): string => ids.filter((id) => !excluded.has(id)).join()
  return (
    specificationTextChanged(content, revision) ||
    listed(content.decisionIds) !== listed(revision.content.decisionIds) ||
    specificationReadiness(idea, revision).contextChanged
  )
}
