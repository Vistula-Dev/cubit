import {
  specificationRevisionSchema,
  type Idea,
  type SpecificationContent,
  type SpecificationRevision
} from './ideas.ts'

const snapshotSchema = specificationRevisionSchema.pick({
  content: true,
  questions: true,
  decisions: true
})

export function specificationHasChanges(
  content: SpecificationContent,
  idea: Idea,
  revision: SpecificationRevision | undefined
): boolean {
  if (!revision) return true
  const snapshot = snapshotSchema.safeParse({
    content,
    questions: idea.questions,
    decisions: content.decisionIds.flatMap((id) => {
      const finding = idea.findings.find(
        (finding) => finding.id === id && finding.status === 'adopted'
      )
      return finding ? [{ id: finding.id, text: finding.text, sources: finding.sources }] : []
    })
  })
  return (
    !snapshot.success ||
    JSON.stringify(snapshot.data) !==
      JSON.stringify(
        snapshotSchema.parse({
          content: revision.content,
          questions: revision.questions,
          decisions: revision.decisions
        })
      )
  )
}
