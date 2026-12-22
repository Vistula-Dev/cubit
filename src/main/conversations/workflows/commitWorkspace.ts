import type { Project } from '../../../shared/projects.ts'
import type { ConversationModelTarget } from '../../../shared/conversations.ts'
import { git } from '../../repository/git.ts'
import { repositoryChanges, snapshotTree } from '../../repository/workspaceChanges.ts'
import { WorkspaceGitError } from '../../repository/WorkspaceGitError.ts'
import { UserFacingError } from '../../UserFacingError.ts'
import type { ConversationDependencies } from '../ConversationDependencies.ts'
import { generateCommitMessage } from '../generateCommitMessage.ts'

interface CommitRequest {
  cwd: string
  project: Project
  target: ConversationModelTarget
  connect: ConversationDependencies['connect']
  /** What is committed, for error messages. */
  subject: string
  /** What the user does if files change while the message is written. */
  retry: string
}

/** Commits everything in a Workspace under a generated message, which is returned. */
export async function commitWorkspace(request: CommitRequest): Promise<string> {
  const { cwd, project, target, connect, subject, retry } = request
  const tree = await snapshotTree(cwd)
  const { workingTreeDiff } = await repositoryChanges(cwd, 'HEAD')
  const message = await generateCommitMessage(
    { projectId: project.id, cwd, target, connect },
    project.commitInstructions,
    workingTreeDiff
  )
  if (tree !== (await snapshotTree(cwd)))
    throw new UserFacingError(`Files changed while generating the commit message. ${retry}`)
  try {
    await git(cwd, ['add', '-A', '--', '.'])
    await git(cwd, ['commit', '-m', message])
  } catch (error) {
    throw new WorkspaceGitError(`commit the ${subject}`, error)
  }
  return message
}
