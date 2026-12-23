import type { Idea, SpecificationRevision } from '../../shared/ideas/ideas.ts'

/** Whether questions or adopted decisions changed after a revision was saved. */
export function specificationIsStale(revision: SpecificationRevision, idea: Idea): boolean {
  return (
    JSON.stringify(revision.questions) !== JSON.stringify(idea.questions) ||
    revision.decisions.some(
      ({ id }) =>
        !idea.findings.some((finding) => finding.id === id && finding.status === 'adopted')
    )
  )
}
