import { isConversationTurnActive } from '../../shared/conversations.ts'
import {
  nextSavedVersionNumber,
  savedVersionSchema,
  type SavedVersion,
  type SavedVersionTrigger
} from '../../shared/workItems/savedVersions.ts'
import { currentBranch, gitErrorOutput, isMergeOrRebaseInProgress } from '../repository/git.ts'
import { hasUncommittedChanges } from '../repository/workspaceChanges.ts'
import { WorkspaceGitError } from '../repository/WorkspaceGitError.ts'
import { UserFacingError, userMessage } from '../UserFacingError.ts'
import type { WorkItemData } from '../../shared/projects.ts'
import type { ConversationDependencies } from '../conversations/ConversationDependencies.ts'
import type { ConversationSessions } from '../conversations/ConversationSessions.ts'
import type { ModelTargets } from '../conversations/ModelTargets.ts'
import type { TurnDiffs } from '../conversations/TurnDiffs.ts'
import {
  CommitRefusedError,
  commitWorkspace,
  type BeforeSave
} from '../conversations/workflows/commitWorkspace.ts'
import type { SavedState } from '../persistence/SavedState.ts'
import { appendToTimelineAt } from './WorkItemRuns.ts'

export type { BeforeSave }

export type SaveVersionResult = { saved: SavedVersion } | { notSaved: string; output?: string }

export interface SaveVersionInput {
  conversationId: string
  trigger: SavedVersionTrigger
  /** When triggered by a finished Turn, ensures no newer Turn replaced it. */
  turnId?: string
  /** Refuses the save with a reason before staging or committing anything. */
  beforeSave?: BeforeSave
}

export interface SavedVersionsContext {
  dependencies: Pick<
    ConversationDependencies,
    'connect' | 'removeAgentCredits' | 'workItemDirectory' | 'beforeSave'
  >
  store: SavedState
  sessions: ConversationSessions
  models: ModelTargets
  diffs: TurnDiffs
}

function fallbackCommitMessage(workItemName: string, versionNumber: number): string {
  const cleanName = workItemName.replace(/[\r\n\0]+/g, ' ').trim() || 'Work item'
  return `${cleanName} - version ${versionNumber}`.slice(0, 10_000)
}

/** Saves numbered Work Item commits after implementation Turns or when requested by the user. */
export class SavedVersions {
  private readonly context: SavedVersionsContext
  private readonly beforeSave?: BeforeSave
  private readonly pending = new Map<string, Promise<void>>()

  constructor(context: SavedVersionsContext, beforeSave?: BeforeSave) {
    this.context = context
    this.beforeSave = beforeSave ?? context.dependencies.beforeSave
  }

  /** Serializes a save or acceptance commit per Work Item so two never overlap. */
  async runExclusive<T>(workItemId: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.pending.get(workItemId) ?? Promise.resolve()
    let release!: () => void
    const current = new Promise<void>((resolve) => {
      release = resolve
    })
    const chained = previous.then(() => current)
    this.pending.set(workItemId, chained)
    try {
      await previous
      return await operation()
    } finally {
      release()
      if (this.pending.get(workItemId) === chained) this.pending.delete(workItemId)
    }
  }

  /** Waits until any in-progress save for this Work Item finishes. */
  async settled(workItemId: string): Promise<void> {
    while (this.pending.has(workItemId)) await this.pending.get(workItemId)
  }

  /** Waits until all in-progress saves across all Work Items finish. */
  async flush(): Promise<void> {
    while (this.pending.size > 0) await Promise.all([...this.pending.values()])
  }

  isSaving(workItemId: string): boolean {
    return this.pending.has(workItemId)
  }

  /** Commits uncommitted implementation changes as the next numbered saved version. */
  async save(input: SaveVersionInput): Promise<SaveVersionResult> {
    const session = this.context.sessions.get(input.conversationId)
    const initial = session?.projection()
    if (!session || !initial?.workItemId || initial.purpose !== 'implementation')
      return { notSaved: 'Implementation was not found.' }
    return this.runExclusive(initial.workItemId, () =>
      this.saveExclusively(initial.workItemId!, input)
    )
  }

  /** Saves a version for a caller that already holds the Work Item through `runExclusive`. */
  async saveExclusively(workItemId: string, input: SaveVersionInput): Promise<SaveVersionResult> {
    const { sessions, store, models, diffs, dependencies } = this.context
    const currentSession = sessions.get(input.conversationId)
    if (!currentSession) return { notSaved: 'Implementation was not found.' }
    if (currentSession.active)
      return { notSaved: 'Wait for the current Turn to finish before saving a version.' }
    await diffs.diffSettled(input.conversationId)
    const session = sessions.get(input.conversationId)
    if (!session) return { notSaved: 'Implementation was not found.' }
    if (session.active)
      return { notSaved: 'Wait for the current Turn to finish before saving a version.' }
    const conversation = session.projection()
    if (conversation.workItemId !== workItemId || conversation.purpose !== 'implementation')
      return { notSaved: 'Implementation was not found.' }
    const turn = conversation.turns.at(-1)
    if (!turn || isConversationTurnActive(turn))
      return { notSaved: 'Wait for the current Turn to finish before saving a version.' }
    if (input.turnId && turn.id !== input.turnId)
      return { notSaved: 'A newer Turn has already started.' }
    if (input.trigger === 'turnFinished' && turn.status !== 'completed')
      return { notSaved: 'Turn did not finish normally.' }

    try {
      const item = await store.item(workItemId)
      if (!item.workspace) return { notSaved: 'Work Item Workspace is unavailable.' }
      const runId = turn.runId ?? item.implementationRuns.at(-1)?.id
      if (!runId) return { notSaved: 'Implementation Run was not found.' }
      const project = await store.project(item.projectId)
      const cwd = await dependencies.workItemDirectory(workItemId)
      if (await isMergeOrRebaseInProgress(cwd))
        return { notSaved: 'Cannot save a version during a merge or rebase.' }
      if ((await currentBranch(cwd)) !== item.workspace.branch)
        return { notSaved: 'Return to the Work Item branch before saving a version.' }
      if (!(await hasUncommittedChanges(cwd))) return { notSaved: 'There are no changes to save.' }
      if (session.active)
        return { notSaved: 'Wait for the current Turn to finish before saving a version.' }

      const number = nextSavedVersionNumber(item.timeline)
      const run =
        item.implementationRuns.find(({ id }) => id === runId) ?? item.implementationRuns.at(-1)
      const target = models.commitMessages ?? run?.profile.target ?? conversation.target
      const committed = await commitWorkspace({
        cwd,
        project,
        target,
        dependencies,
        subject: `saved version ${number}`,
        retry: 'Save the version again.',
        fallbackMessage: fallbackCommitMessage(item.name, number),
        beforeSave: input.beforeSave ?? this.beforeSave
      })
      const saved = await this.record(workItemId, {
        commit: committed.commit,
        message: committed.message,
        runId,
        conversationId: input.conversationId,
        turnId: turn.id,
        files: committed.files,
        savedAt: new Date().toISOString(),
        trigger: input.trigger
      })
      await sessions.announce(session)
      return { saved }
    } catch (error) {
      if (error instanceof CommitRefusedError) return { notSaved: error.message }
      if (error instanceof WorkspaceGitError) {
        const output = gitErrorOutput(error.cause)
        return output ? { notSaved: 'Not saved', output } : { notSaved: 'Not saved' }
      }
      return { notSaved: userMessage(error, 'Not saved') }
    }
  }

  /** Adds a commit to the history of the Work Item under the next version number. */
  async record(
    workItemId: string,
    version: Omit<SavedVersion, 'number'>,
    change: (item: WorkItemData) => WorkItemData = (item) => item
  ): Promise<SavedVersion> {
    let saved: SavedVersion | undefined
    await this.context.store.updateItem(workItemId, (current) => {
      saved = savedVersionSchema.parse({
        ...version,
        number: nextSavedVersionNumber(current.timeline)
      })
      const restored = saved.restores ? ` It restores version ${saved.restores}.` : ''
      return change(
        appendToTimelineAt(current, saved.savedAt, {
          agentRunId: saved.runId,
          type: 'version_saved',
          description: `Saved version ${saved.number}.${restored}`,
          payload: saved
        })
      )
    })
    if (!saved) throw new UserFacingError('Work Item was not found.')
    return saved
  }
}
