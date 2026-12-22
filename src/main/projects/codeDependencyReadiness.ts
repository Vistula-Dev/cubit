import { UserFacingError } from '../UserFacingError.ts'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execute = promisify(execFile)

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
  try {
    await execute('git', ['merge-base', '--is-ancestor', baseCommit, 'HEAD'], {
      cwd,
      windowsHide: true
    })
    for (const commit of commits) {
      await execute('git', ['merge-base', '--is-ancestor', commit, evidence.targetCommit], {
        cwd,
        windowsHide: true
      })
      await execute('git', ['merge-base', '--is-ancestor', commit, baseCommit], {
        cwd,
        windowsHide: true
      })
    }
  } catch {
    throw new UserFacingError(
      'The committed base does not contain the required prerequisite delivery or current target. Update the repository explicitly, then retry; an existing Workspace may need a new attempt.'
    )
  }
}
