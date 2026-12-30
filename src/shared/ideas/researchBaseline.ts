import { z } from 'zod'

/** The repository state that an Idea Turn read. */
export const researchBaselineSchema = z
  .object({
    projectId: z.uuid(),
    repositoryPath: z.string().min(1).max(4096),
    source: z.enum(['live', 'snapshot']),
    head: z.discriminatedUnion('kind', [
      // The commit is null in a repository without commits.
      z
        .object({
          kind: z.literal('branch'),
          name: z.string().min(1).max(4096),
          commit: z.string().nullable()
        })
        .strict(),
      z.object({ kind: z.literal('detached'), commit: z.string() }).strict(),
      z.object({ kind: z.literal('unknown') }).strict()
    ]),
    /** Null if Git could not tell, and for a snapshot, which has no local changes. */
    uncommittedFiles: z.number().int().nonnegative().nullable(),
    /** Missing until the Turn ends, and if Git could not tell. */
    changedDuringResearch: z.boolean().optional()
  })
  .strict()
export type ResearchBaseline = z.infer<typeof researchBaselineSchema>

export function researchCommit({ head }: ResearchBaseline): string | null {
  return head.kind === 'unknown' ? null : head.commit
}

function headText({ head }: ResearchBaseline): string {
  if (head.kind === 'unknown') return 'commit unknown'
  const commit = head.commit?.slice(0, 7) ?? 'no commits yet'
  return `${head.kind === 'branch' ? head.name : 'detached HEAD'} · ${commit}`
}

function filesText({ source, uncommittedFiles }: ResearchBaseline): string {
  if (source === 'snapshot') return 'snapshot'
  if (uncommittedFiles === null) return 'uncommitted files unknown · live files'
  const count = uncommittedFiles || 'no'
  return `${count} uncommitted ${uncommittedFiles === 1 ? 'file' : 'files'} · live files`
}

/** Such as "main · 25770e6 · 3 uncommitted files · live files". */
export function describeResearchBaseline(baseline: ResearchBaseline): string {
  const changed = baseline.changedDuringResearch ? ' · changed during research' : ''
  return `${headText(baseline)} · ${filesText(baseline)}${changed}`
}
