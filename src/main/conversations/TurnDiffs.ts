import { reportUnexpectedError } from '../UserFacingError.ts'
import { changesSince } from '../repository/workspaceChanges.ts'
import type { ConversationSessions } from './ConversationSessions.ts'
import type { RuntimeConversation } from './RuntimeConversation.ts'

type DiffRecordedHook = (session: RuntimeConversation, turnId: string) => Promise<void>

/** Records what each finished Turn changed in its working directory. */
export class TurnDiffs {
  private readonly diffTasks = new Map<string, Promise<void>>()
  private readonly tasks = new Map<string, Promise<void>>()
  private readonly sessions: ConversationSessions
  private readonly onRecorded?: DiffRecordedHook

  constructor(sessions: ConversationSessions, onRecorded?: DiffRecordedHook) {
    this.sessions = sessions
    this.onRecorded = onRecorded
  }

  /**
   * Compares the directory with its state before the Turn once the active Turn finishes. A
   * read-only Turn has no such state, but its cleanup still runs.
   */
  track(
    session: RuntimeConversation,
    cwd: string,
    before: string | null,
    cleanup: () => Promise<void> = async () => {}
  ): void {
    const turnId = session.projection().turns.at(-1)!.id
    const diffTask = this.record(session, turnId, cwd, before)
      .finally(cleanup)
      .catch(reportUnexpectedError)
    this.diffTasks.set(session.id, diffTask)
    void diffTask.then(() => {
      if (this.diffTasks.get(session.id) === diffTask) this.diffTasks.delete(session.id)
    })
    const task = diffTask
      .then(() => this.onRecorded?.(session, turnId))
      .catch(reportUnexpectedError)
    this.tasks.set(session.id, task)
    void task.then(() => {
      if (this.tasks.get(session.id) === task) this.tasks.delete(session.id)
    })
  }

  /** Waits until the Turn diff has been recorded, before post-diff hooks run. */
  async diffSettled(conversationId: string): Promise<void> {
    await this.diffTasks.get(conversationId)
  }

  /** Waits until both the Turn diff and any post-diff work finish. */
  async settled(conversationId: string): Promise<void> {
    await this.tasks.get(conversationId)
  }

  async flush(): Promise<void> {
    await Promise.all(this.tasks.values())
  }

  private async record(
    session: RuntimeConversation,
    turnId: string,
    cwd: string,
    before: string | null
  ): Promise<void> {
    await session.whenFinished()
    if (before === null) return
    const diff = await changesSince(cwd, before)
    if (diff && this.sessions.get(session.id) === session) await session.setTurnDiff(turnId, diff)
  }
}
