import type { ConversationModelTarget } from '../../../shared/modelTargets.ts'
import type { Project } from '../../../shared/projects.ts'
import { git, headCommit } from '../../repository/git.ts'
import {
  filesInTreeDiff,
  repositoryChanges,
  snapshotTree
} from '../../repository/workspaceChanges.ts'
import { WorkspaceGitError } from '../../repository/WorkspaceGitError.ts'
import { UserFacingError } from '../../UserFacingError.ts'
import type { ConversationDependencies } from '../ConversationDependencies.ts'
import { generateCommitMessage } from './generateCommitMessage.ts'

export type BeforeSave = (files: readonly string[]) => string | null | Promise<string | null>

export class CommitRefusedError extends UserFacingError {
  constructor(reason: string) {
    super(reason)
    this.name = 'CommitRefusedError'
  }
}

export interface CommittedWorkspace {
  commit: string
  message: string
  files: string[]
}

export interface CommitRequest {
  cwd: string
  project: Project
  target: ConversationModelTarget | null
  dependencies: Pick<ConversationDependencies, 'connect' | 'removeAgentCredits'>
  /** What is committed, for error messages. */
  subject: string
  /** What the user does if files change while the message is written. */
  retry: string
  /** Used when generating a commit message fails, instead of failing the commit. */
  fallbackMessage?: string
  /** Refuses the commit with a reason before staging or committing anything. */
  beforeSave?: BeforeSave
}

/** Commits everything in a Workspace under a generated message, which is returned with its commit. */
export async function commitWorkspace(request: CommitRequest): Promise<CommittedWorkspace> {
  const { cwd, project, target, dependencies, subject, retry, fallbackMessage, beforeSave } =
    request
  const tree = await snapshotTree(cwd)
  const files = await filesInTreeDiff(cwd, tree)
  if (!files.length) throw new CommitRefusedError('There are no changes to save.')
  if (beforeSave) {
    const reason = await beforeSave(files)
    if (reason) throw new CommitRefusedError(reason)
  }
  const message = await resolveCommitMessage({
    cwd,
    project,
    target,
    dependencies,
    fallbackMessage
  })
  if (tree !== (await snapshotTree(cwd)))
    throw new UserFacingError(`Files changed while generating the commit message. ${retry}`)
  const savedIndex = await git(cwd, ['write-tree']).then(
    (output) => output.trim(),
    () => null
  )
  try {
    await git(cwd, ['add', '-A', '--', '.'])
    await git(cwd, ['commit', '-m', message])
  } catch (error) {
    if (savedIndex) await git(cwd, ['read-tree', savedIndex]).catch(() => undefined)
    throw new WorkspaceGitError(`commit the ${subject}`, error)
  }
  return { commit: await headCommit(cwd), message, files }
}

async function resolveCommitMessage({
  cwd,
  project,
  target,
  dependencies,
  fallbackMessage
}: Pick<
  CommitRequest,
  'cwd' | 'project' | 'target' | 'dependencies' | 'fallbackMessage'
>): Promise<string> {
  if (!target) {
    if (fallbackMessage) return fallbackMessage
    throw new UserFacingError('The commit message Model Target is unavailable.')
  }
  try {
    const { workingTreeDiff } = await repositoryChanges(cwd, 'HEAD')
    return await generateCommitMessage(
      { projectId: project.id, cwd, target, connect: dependencies.connect },
      project.commitInstructions,
      workingTreeDiff,
      dependencies.removeAgentCredits()
    )
  } catch (error) {
    if (fallbackMessage) return fallbackMessage
    throw error
  }
}
