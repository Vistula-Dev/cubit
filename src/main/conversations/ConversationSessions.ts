import { isConversationTurnActive } from '../../shared/conversations.ts'
import type {
  Conversation,
  ConversationEarlierAttemptRecord,
  ConversationRecord,
  ConversationSummary,
  OpenConversationReply
} from '../../shared/conversations.ts'
import type { Project, WorkItemData } from '../../shared/projects.ts'
import { UserFacingError, reportUnexpectedError } from '../UserFacingError.ts'
import type { PersistenceUpdateOptions } from '../persistence/PersistenceService.ts'
import { type SavedState } from '../persistence/SavedState.ts'
import type { ConversationDependencies } from './ConversationDependencies.ts'
import { replaceRecord, toRecord } from './conversationRecords.ts'
import {
  RuntimeConversation,
  type ConversationRewindCheck,
  type ConversationRewindOptions
} from './RuntimeConversation.ts'

type SessionDependencies = Pick<
  ConversationDependencies,
  'activeWorkChanged' | 'defaultTarget' | 'emit' | 'emitStream' | 'persistence'
>

export interface SessionHooks {
  /** Runs after a changed Conversation is saved and before it is announced. */
  changed: (conversation: Conversation) => Promise<void>
  methodRestartAvailable: (
    conversation: Conversation,
    item: WorkItemData | undefined,
    project: Project | undefined
  ) => Promise<boolean>
}

/** Owns the open Conversations: their identity, saved records, events and exclusive changes. */
export class ConversationSessions {
  private readonly sessions = new Map<string, RuntimeConversation>()
  private readonly retries = new Map<string, string>()
  private readonly changing = new Set<string>()
  private readonly dependencies: SessionDependencies
  private readonly store: SavedState
  private readonly hooks: SessionHooks

  constructor(dependencies: SessionDependencies, store: SavedState, hooks: SessionHooks) {
    this.dependencies = dependencies
    this.store = store
    this.hooks = hooks
  }

  all(): RuntimeConversation[] {
    return [...this.sessions.values()]
  }

  get(id: string): RuntimeConversation | undefined {
    return this.sessions.get(id)
  }

  require(id: string): RuntimeConversation {
    const session = this.sessions.get(id)
    if (!session) throw new UserFacingError('Conversation was not found.')
    return session
  }

  /** The Conversation that carries one Stage of a Work Item. */
  forWorkItem(
    workItemId: string,
    purpose: 'implementation' | 'review'
  ): RuntimeConversation | undefined {
    return this.all().find((session) => {
      const conversation = session.projection()
      return conversation.workItemId === workItemId && conversation.purpose === purpose
    })
  }

  recent(projectId?: string): ConversationSummary[] {
    return this.all()
      .filter((session) => !projectId || session.projectId === projectId)
      .map((session) => session.summary())
      .sort(
        (left, right) =>
          right.updatedAt.localeCompare(left.updatedAt) || right.id.localeCompare(left.id)
      )
  }

  /** Creates a Conversation that is saved with its first change; `add` makes it available. */
  create(
    projectId: string | null,
    saved?: ConversationRecord,
    target: Conversation['target'] = this.dependencies.defaultTarget(),
    newId?: string
  ): RuntimeConversation {
    return new RuntimeConversation(
      projectId,
      async (conversation, change) => {
        // A Turn also ends when its result cannot be saved.
        this.dependencies.activeWorkChanged()
        if (change !== 'activity') {
          if (change === 'checkpoint') await this.save(conversation, { coalesce: true })
          else await this.save(conversation)
        }
        if (change === 'checkpoint') return
        if (change !== 'activity') await this.hooks.changed(conversation)
        await this.emit(conversation)
      },
      saved,
      target,
      this.dependencies.emitStream,
      newId,
      { attachmentStore: this.dependencies.persistence }
    )
  }

  add(session: RuntimeConversation): RuntimeConversation {
    this.sessions.set(session.id, session)
    return session
  }

  /** Creates and saves the Conversation that carries one Stage of a Work Item. */
  async addForWorkItem(
    projectId: string | null,
    target: Conversation['target'],
    details: { workItemId: string; purpose: 'implementation' | 'review'; title: string }
  ): Promise<RuntimeConversation> {
    const session = this.add(
      this.create(projectId, {
        ...toRecord(this.create(projectId, undefined, target).projection()),
        ...details,
        title: details.title.slice(0, 200),
        titleIsCustom: true
      })
    )
    await this.save(session.projection())
    return session
  }

  /** Closes a Conversation and discards its attachments, leaving its record to the caller. */
  close(id: string): void {
    this.sessions.get(id)?.dispose()
    this.sessions.delete(id)
    void this.dependencies.persistence.deleteAttachments(id).catch(reportUnexpectedError)
  }

  closeWhere(matches: (conversation: Conversation) => boolean): void {
    for (const session of this.all()) if (matches(session.projection())) this.close(session.id)
  }

  async delete(id: string): Promise<void> {
    this.sessions.delete(id)
    await this.store.update((state) => ({
      ...state,
      conversations: state.conversations.filter((record) => record.id !== id)
    }))
    await this.dependencies.persistence.deleteAttachments(id)
  }

  async save(conversation: Conversation, options?: PersistenceUpdateOptions): Promise<void> {
    const { id, workItemId, projectId } = conversation
    await this.store.update((state) => {
      if (workItemId && !state.workItems.some((item) => item.id === workItemId)) {
        this.sessions.delete(id)
        throw new UserFacingError('The Work Item was deleted.')
      }
      if (projectId && !state.projects.some((project) => project.id === projectId)) {
        this.sessions.delete(id)
        throw new UserFacingError('The Project was deleted.')
      }
      return {
        ...state,
        conversations: replaceRecord(state.conversations, toRecord(conversation))
      }
    }, options)
  }

  /** Adds the current Run and method state, which are stored with the Work Item. */
  async describe(conversation: Conversation): Promise<Conversation> {
    const retryingTurnId = this.retries.get(conversation.id)
    if (retryingTurnId && conversation.turns.at(-1)?.id === retryingTurnId)
      return { ...conversation, retryingTurnId }
    const { workItemId, purpose } = conversation
    if (!workItemId || purpose === 'general') return conversation
    const state = await this.store.state()
    const item = state.workItems.find(({ id }) => id === workItemId)
    if (purpose === 'review') return { ...conversation, reviewRun: item?.reviewRuns.at(-1) ?? null }
    const described: Conversation =
      purpose === 'implementation'
        ? { ...conversation, implementationRun: item?.implementationRuns.at(-1) ?? null }
        : conversation
    return {
      ...described,
      methodRestartAvailable:
        !isConversationTurnActive(conversation.turns.at(-1)) &&
        (await this.hooks.methodRestartAvailable(
          described,
          item,
          state.projects.find(({ id }) => id === item?.projectId)
        ))
    }
  }

  async reply(session: RuntimeConversation): Promise<OpenConversationReply> {
    return { ok: true, conversation: await this.describe(session.projection()) }
  }

  async announce(session: RuntimeConversation): Promise<void> {
    await this.emit(session.projection())
  }

  /** The only way a Conversation reaches the interface, so that it is always described. */
  private async emit(conversation: Conversation): Promise<void> {
    this.dependencies.emit({ conversation: await this.describe(conversation) })
  }

  async announceWhere(matches: (conversation: Conversation) => boolean): Promise<void> {
    for (const session of this.all())
      if (matches(session.projection())) await this.announce(session)
  }

  /** A named record that the caller saves together with its owner. */
  newRecord(title: string, target: Conversation['target']): ConversationRecord {
    return {
      ...toRecord(this.create(null, undefined, target).projection()),
      title,
      titleIsCustom: true
    }
  }

  /** Opens a saved record, replacing the Conversation that was open before it changed. */
  async open(record: ConversationRecord): Promise<void> {
    this.sessions.get(record.id)?.dispose()
    const session = this.add(this.create(record.projectId, record))
    try {
      await this.announce(session)
    } catch (error) {
      this.sessions.delete(record.id)
      session.dispose()
      throw error
    }
  }

  /** Waits until everything said in idle Conversations is saved. */
  async flushIdle(ids: string[], busyMessage: string): Promise<void> {
    this.assertIdle(ids, busyMessage)
    await Promise.all(ids.map((id) => this.sessions.get(id)?.flush()))
  }

  /** Runs an operation while none of the Conversations can start a Turn. */
  async whileIdle<T>(ids: string[], busyMessage: string, operation: () => Promise<T>): Promise<T> {
    this.assertIdle(ids, busyMessage)
    ids.forEach((id) => this.changing.add(id))
    try {
      await Promise.all(ids.map((id) => this.sessions.get(id)?.flush()))
      return await operation()
    } finally {
      ids.forEach((id) => this.changing.delete(id))
    }
  }

  private assertIdle(ids: string[], busyMessage: string): void {
    if (ids.some((id) => this.changing.has(id) || this.sessions.get(id)?.active))
      throw new UserFacingError(busyMessage)
  }

  canRewind(
    id: string,
    turnId: string,
    options: Omit<ConversationRewindOptions, 'changing'> = {}
  ): ConversationRewindCheck {
    const session = this.sessions.get(id)
    if (!session) return { ok: false, reason: 'Conversation was not found.' }
    return session.canRewind(turnId, { ...options, changing: this.changing.has(id) })
  }

  async rewind(
    id: string,
    turnId: string,
    options: Omit<ConversationRewindOptions, 'changing'> = {}
  ): Promise<ConversationEarlierAttemptRecord | null> {
    const session = this.require(id)
    return this.change(id, 'Cannot rewind while the Conversation is changing.', () =>
      session.rewind(turnId, options)
    )
  }

  canRestoreAttempt(
    id: string,
    attemptId: string,
    options: Omit<ConversationRewindOptions, 'changing'> = {}
  ): ConversationRewindCheck {
    const session = this.sessions.get(id)
    if (!session) return { ok: false, reason: 'Conversation was not found.' }
    return session.canRestoreAttempt(attemptId, { ...options, changing: this.changing.has(id) })
  }

  async restoreAttempt(
    id: string,
    attemptId: string,
    options: Omit<ConversationRewindOptions, 'changing'> = {}
  ): Promise<ConversationEarlierAttemptRecord[]> {
    const session = this.require(id)
    return this.change(
      id,
      'Cannot restore an earlier attempt while the Conversation is changing.',
      () => session.restoreAttempt(attemptId, options)
    )
  }

  isChanging(id: string): boolean {
    return this.changing.has(id)
  }

  beginChange(id: string): void {
    this.changing.add(id)
  }

  endChange(id: string): void {
    this.changing.delete(id)
  }

  /** Broadcast the reservation while the original files and checkout are being checked. */
  async retry<T>(
    session: RuntimeConversation,
    turnId: string,
    operation: () => Promise<T>
  ): Promise<T> {
    return this.change(session.id, 'This Conversation is already changing.', async () => {
      this.retries.set(session.id, turnId)
      try {
        await this.announce(session)
        return await operation()
      } finally {
        this.retries.delete(session.id)
        if (session.projection().turns.at(-1)?.id === turnId) await this.announce(session)
      }
    })
  }

  /** Runs an operation that must not overlap another change of the same Conversation. */
  async change<T>(id: string, busyMessage: string, operation: () => Promise<T>): Promise<T> {
    if (this.changing.has(id)) throw new UserFacingError(busyMessage)
    this.changing.add(id)
    try {
      return await operation()
    } finally {
      this.changing.delete(id)
    }
  }
}
