import { UserFacingError } from '../UserFacingError.ts'
import { descendsFrom } from '../repository/git.ts'

export interface CodeDependencyEvidence {
  targetCommit: string
  mergeCommits: Record<string, string>
}

export type CodeDependencyEvidenceProvider = (
  projectId: string,
  blockerWorkItemIds: string[]
) => Promise<CodeDependencyEvidence>

export async function assertCodeDependencyBase(
  cwd: string,
  baseCommit: string,
  blockerWorkItemIds: string[],
  evidence: CodeDependencyEvidence,
  requireCurrentTarget: boolean
): Promise<void> {
  const commits = blockerWorkItemIds.map((id) => evidence.mergeCommits[id])
  if (requireCurrentTarget) commits.push(evidence.targetCommit)
  if (
    !/^[a-f0-9]{40,64}$/i.test(evidence.targetCommit) ||
    commits.some((commit) => !/^[a-f0-9]{40,64}$/i.test(commit ?? ''))
  )
    throw new UserFacingError(
      'Prerequisite delivery evidence is missing. Refresh GitHub and retry.'
    )
  const checks = [
    descendsFrom(cwd, baseCommit, 'HEAD'),
    ...commits.flatMap((commit) => [
      descendsFrom(cwd, commit, evidence.targetCommit),
      descendsFrom(cwd, commit, baseCommit)
    ])
  ]
  if ((await Promise.all(checks)).includes(false))
    throw new UserFacingError(
      'The committed base does not contain the required prerequisite delivery or current target. Update the repository explicitly, then retry; an existing Workspace may need a new attempt.'
    )
}
