import type {
  Conversation,
  ConversationReply,
  GoBackPreview,
  GoBackTarget
} from '../../shared/conversations.ts'
import type { WorkItemData } from '../../shared/projects.ts'
import {
  getSavedVersions,
  getUnfinishedGoBack,
  type SavedVersion
} from '../../shared/workItems/savedVersions.ts'
import { getWorkItemLifecycle } from '../../shared/workItems/workItemLifecycle.ts'
import { findConversationTurn } from '../conversations/conversationRecords.ts'
import type { RuntimeConversation } from '../conversations/RuntimeConversation.ts'
import type { WorkflowContext } from '../conversations/workflows/WorkflowContext.ts'
import {
  commitMessageOf,
  commitTree,
  currentBranch,
  gitErrorOutput,
  headCommit,
  isMergeOrRebaseInProgress,
  treeOf
} from '../repository/git.ts'
import {
  filesInTreeDiff,
  ignoredFilesExposedBy,
  snapshotTree
} from '../repository/workspaceChanges.ts'
import { UserFacingError, userMessage } from '../UserFacingError.ts'
import { trackWorkItemOperation } from './workItemCommands.ts'
import { appendToTimeline, runStatusAfter } from './WorkItemRuns.ts'

const agentWorking = 'Wait for the agent to finish.'

interface Implementation {
  session: RuntimeConversation
  conversation: Conversation
  item: WorkItemData
}

/** The files and the last Turn that a Conversation has after it went back. */
interface Destination {
  version: SavedVersion
  tree: string
  turnId: string
  movedTurnIds: string[]
  returnedTurnIds: string[]
}

type GoBackResult = Omit<Extract<ConversationReply<'goBack'>, { ok: true }>, 'ok'>

/** Takes the files and the messages of an implementation back to a saved version together. */
export class RestoreVersion {
  private readonly context: WorkflowContext
  private readonly isBusy: (session: RuntimeConversation) => boolean

  constructor(context: WorkflowContext, isBusy: (session: RuntimeConversation) => boolean) {
    this.context = context
    this.isBusy = isBusy
  }

  /** Why going back is not possible now, or null. */
  async blocked(conversationId: string): Promise<string | null> {
    const { conversation, item } = await this.implementation(conversationId)
    if (getUnfinishedGoBack(conversation, item.timeline)) return 'Finish moving the messages first.'
    return this.busyReason(item)
  }

  async preview(conversationId: string, target: GoBackTarget): Promise<GoBackPreview> {
    const implementation = await this.implementation(conversationId)
    const { item } = implementation
    const cwd = await this.context.dependencies.workItemDirectory(item.id)
    const { version, tree, movedTurnIds, returnedTurnIds } = await this.destination(
      implementation,
      target,
      cwd
    )
    const current = await snapshotTree(cwd)
    const [files, unsavedFiles] = await Promise.all([
      filesInTreeDiff(cwd, tree, current),
      filesInTreeDiff(cwd, current)
    ])
    const saved = item.timeline.findIndex(
      (entry) => entry.type === 'version_saved' && entry.payload.number === version.number
    )
    const undoesDelivery = item.timeline
      .slice(saved)
      .some(({ type }) =>
        ['implementation_accepted', 'review_prepared', 'changes_pushed_to_github'].includes(type)
      )
    return { version, files, unsavedFiles, movedTurnIds, returnedTurnIds, undoesDelivery }
  }

  async goBack(conversationId: string, target: GoBackTarget): Promise<GoBackResult> {
    const reason = await this.blocked(conversationId)
    if (reason) throw new UserFacingError(reason)
    return this.exclusively(conversationId, (implementation) =>
      this.restore(implementation, target)
    )
  }

  /** Moves the messages after an earlier attempt to go back restored only the files. */
  async finish(conversationId: string): Promise<void> {
    const { item } = await this.implementation(conversationId)
    const reason = await this.busyReason(item)
    if (reason) throw new UserFacingError(reason)
    await this.exclusively(conversationId, async ({ session, conversation, item }) => {
      const version = getUnfinishedGoBack(conversation, item.timeline)
      if (!version) throw new UserFacingError('The messages were already moved.')
      const replaced = getSavedVersions(item.timeline).findLast(
        ({ number }) => number < version.number
      )
      await this.moveMessages(session, version.turnId, replaced?.number)
    })
  }

  private async implementation(conversationId: string): Promise<Implementation> {
    const session = this.context.sessions.require(conversationId)
    const conversation = session.projection()
    if (!conversation.workItemId || conversation.purpose !== 'implementation')
      throw new UserFacingError('Implementation was not found.')
    return { session, conversation, item: await this.context.store.item(conversation.workItemId) }
  }

  private workItemSessions(workItemId: string): RuntimeConversation[] {
    return this.context.sessions
      .all()
      .filter((session) => session.projection().workItemId === workItemId)
  }

  private async busyReason(item: WorkItemData): Promise<string | null> {
    const sessions = this.workItemSessions(item.id)
    if (sessions.some((session) => session.active)) return agentWorking
    if (this.context.savedVersions.isSaving(item.id)) return 'Wait until the version is saved.'
    if (sessions.some((session) => this.isBusy(session)))
      return 'Wait until the current change finishes.'
    const cwd = await this.context.dependencies.workItemDirectory(item.id)
    return branchProblem(item, cwd)
  }

  /** Keeps every agent and every save out of the Work Item Workspace during an operation. */
  private exclusively<T>(
    conversationId: string,
    operation: (implementation: Implementation) => Promise<T>
  ): Promise<T> {
    const { sessions, diffs, savedVersions } = this.context
    const workItemId = sessions.require(conversationId).projection().workItemId!
    const ids = this.workItemSessions(workItemId).map(({ id }) => id)
    return sessions.whileIdle(ids, agentWorking, () =>
      trackWorkItemOperation(workItemId, async () => {
        await diffs.settled(conversationId)
        return savedVersions.runExclusive(workItemId, async () =>
          operation(await this.implementation(conversationId))
        )
      })
    )
  }

  /** Finds what to restore, and refuses if the Conversation cannot be rewound to it. */
  private async destination(
    { session, conversation, item }: Implementation,
    target: GoBackTarget,
    cwd: string
  ): Promise<Destination> {
    const attempt =
      'attemptId' in target
        ? conversation.earlierAttempts.find(({ id }) => id === target.attemptId)
        : undefined
    const number = 'version' in target ? target.version : attempt?.version
    const version = getSavedVersions(item.timeline).find(
      (saved) => saved.number === number && saved.conversationId === conversation.id
    )
    if (!version) throw new UserFacingError('The saved version was not found.')
    const check = attempt
      ? session.canRestoreAttempt(attempt.id)
      : session.canRewind(version.turnId)
    if (!check.ok) throw new UserFacingError(check.reason)
    const tree = await treeOf(cwd, version.commit)
    if (!tree)
      throw new UserFacingError(`The repository no longer has the commit of version ${number}.`)
    const exposed = await ignoredFilesExposedBy(cwd, tree)
    if (exposed.length)
      throw new UserFacingError(
        `Version ${number} does not ignore ${namesOf(exposed)}, so the next save would include it. Move it away, or ignore it in .git/info/exclude first.`
      )
    if (attempt)
      return {
        version,
        tree,
        turnId: attempt.turns.at(-1)!.id,
        ...session.turnsMovedBy(attempt.id)
      }
    const { turnId } = version
    const kept = conversation.turns.findIndex(({ id }) => id === turnId) + 1
    return {
      version,
      tree,
      turnId,
      movedTurnIds: conversation.turns.slice(kept).map(({ id }) => id),
      returnedTurnIds: []
    }
  }

  private async restore(
    implementation: Implementation,
    target: GoBackTarget
  ): Promise<GoBackResult> {
    const { savedVersions, dependencies } = this.context
    const { session, conversation, item } = implementation
    const cwd = await dependencies.workItemDirectory(item.id)
    const problem = await branchProblem(item, cwd)
    if (problem) throw new UserFacingError(problem)
    const { version, tree, turnId } = await this.destination(implementation, target, cwd)
    if ((await snapshotTree(cwd)) !== (await treeOf(cwd, 'HEAD'))) {
      const own = await savedVersions.saveExclusively(item.id, {
        conversationId: conversation.id,
        trigger: 'user'
      })
      if ('notSaved' in own)
        return {
          notRestored: `Your edits could not be saved, so nothing changed. ${own.notSaved}`,
          output: own.output
        }
    }
    const replaced = await this.currentVersion(item.id, conversation, cwd)
    const previousTree = (await treeOf(cwd, 'HEAD'))!
    if (tree === previousTree && conversation.turns.at(-1)!.id === turnId)
      throw new UserFacingError(`Files and messages already match version ${version.number}.`)
    const files = await filesInTreeDiff(cwd, tree)
    const message = `Go back to version ${version.number}\n\n${version.message}`.slice(0, 10_000)
    let commit: string
    try {
      // Also without changed files, so that the history says where the Conversation went.
      commit = await commitTree(cwd, tree, message)
    } catch (error) {
      return {
        notRestored: `Git could not restore the files of version ${version.number}.`,
        output: gitErrorOutput(error)
      }
    }
    try {
      await savedVersions.record(
        item.id,
        {
          commit,
          message,
          runId: findConversationTurn(conversation, turnId)?.runId ?? version.runId,
          conversationId: conversation.id,
          turnId,
          files,
          savedAt: new Date().toISOString(),
          trigger: 'user',
          restores: version.number
        },
        asNewWork
      )
    } catch (error) {
      // An unrecorded version could not be returned from, so the files go back as well.
      await commitTree(cwd, previousTree, `Undo going back to version ${version.number}`)
      throw error
    }
    try {
      await this.moveMessages(session, turnId, replaced)
    } catch (error) {
      await this.context.sessions.announce(session)
      return { messagesNotMoved: userMessage(error, 'The messages could not be moved.') }
    }
    return {}
  }

  /** The version that holds the committed files. Commits made outside Cubit become one. */
  private async currentVersion(
    workItemId: string,
    conversation: Conversation,
    cwd: string
  ): Promise<number> {
    const { store, savedVersions } = this.context
    const item = await store.item(workItemId)
    const latest = getSavedVersions(item.timeline).at(-1)!
    const latestTree = await treeOf(cwd, latest.commit)
    if (latestTree && latestTree === (await treeOf(cwd, 'HEAD'))) return latest.number
    const commit = await headCommit(cwd)
    const turn = conversation.turns.at(-1)!
    const saved = await savedVersions.record(workItemId, {
      commit,
      message: (await commitMessageOf(cwd, commit)).slice(0, 10_000) || 'Committed changes.',
      runId: turn.runId ?? latest.runId,
      conversationId: conversation.id,
      turnId: turn.id,
      files: latestTree ? await filesInTreeDiff(cwd, latestTree) : [],
      savedAt: new Date().toISOString(),
      trigger: 'user'
    })
    return saved.number
  }

  private async moveMessages(
    session: RuntimeConversation,
    turnId: string,
    version: number | undefined
  ): Promise<void> {
    const { sessions, store } = this.context
    const before = session.projection()
    if (before.turns.some(({ id }) => id === turnId)) await session.rewind(turnId, { version })
    else {
      const attempt = before.earlierAttempts.find(({ turns }) => turns.at(-1)?.id === turnId)
      if (!attempt) throw new UserFacingError('Earlier attempt was not found.')
      await session.restoreAttempt(attempt.id, { version })
    }
    const turn = session.projection().turns.at(-1)!
    await store.updateItem(before.workItemId!, (item) => continueRunOf(asNewWork(item), turn))
    await sessions.announce(session)
  }
}

function namesOf(files: string[]): string {
  const more = files.length - 1
  return `${files[0].slice(0, 100)}${more ? ` and ${more} more` : ''}`
}

async function branchProblem(item: WorkItemData, cwd: string): Promise<string | null> {
  if (await isMergeOrRebaseInProgress(cwd)) return 'Finish the merge or rebase first.'
  if ((await currentBranch(cwd)) !== item.workspace?.branch)
    return 'Return to the Work Item branch first.'
  return null
}

/** Accepted work that was undone has to be accepted and reviewed again. */
function asNewWork(item: WorkItemData): WorkItemData {
  return getWorkItemLifecycle(item.timeline) === 'implementing'
    ? item
    : appendToTimeline(item, {
        type: 'moved_to_implementing',
        description: 'Went back to a saved version, which needs acceptance and Review again.'
      })
}

/** Makes the Run of a Turn the latest one again, and ends the Runs that were undone. */
function continueRunOf(item: WorkItemData, turn: Conversation['turns'][number]): WorkItemData {
  const run = item.implementationRuns.find(({ id }) => id === turn.runId)
  if (!run) return item
  const status = runStatusAfter(turn)
  const now = new Date().toISOString()
  return {
    ...item,
    implementationRuns: [
      ...item.implementationRuns
        .filter(({ id }) => id !== run.id)
        .map((other) =>
          other.finishedAt ? other : { ...other, status: 'cancelled' as const, finishedAt: now }
        ),
      {
        ...run,
        turnId: turn.id,
        status,
        finishedAt: status === 'failed' ? (run.finishedAt ?? now) : null
      }
    ]
  }
}
