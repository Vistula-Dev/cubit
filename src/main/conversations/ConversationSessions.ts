import type {
  Conversation,
  ConversationRecord,
  ConversationReply
} from '../../shared/conversations.ts'
import type { Project, WorkItemData } from '../../shared/projects.ts'
import { UserFacingError } from '../UserFacingError.ts'
import { rejectChange, type WorkItemStore } from '../workItems/WorkItemStore.ts'
import type { ConversationDependencies } from './ConversationDependencies.ts'
import { replaceRecord, toRecord } from './conversationRecords.ts'
import { RuntimeConversation } from '../providers/RuntimeConversation.ts'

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
  private readonly changing = new Set<string>()
  private readonly dependencies: ConversationDependencies
  private readonly store: WorkItemStore
  private readonly hooks: SessionHooks

  constructor(dependencies: ConversationDependencies, store: WorkItemStore, hooks: SessionHooks) {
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

  recent(projectId?: string): Conversation[] {
    return this.all()
      .filter((session) => !projectId || session.projectId === projectId)
      .map((session) => session.projection())
      .sort(
        (left, right) =>
          right.updatedAt.localeCompare(left.updatedAt) || right.id.localeCompare(left.id)
      )
  }

  /** Creates a Conversation that is saved with its first change; `add` makes it available. */
  create(
    projectId: string | null,
    saved?: ConversationRecord,
    target: Conversation['target'] = this.dependencies.defaultTarget()
  ): RuntimeConversation {
    return new RuntimeConversation(
      projectId,
      async (conversation) => {
        await this.save(conversation)
        await this.hooks.changed(conversation)
        this.dependencies.emit({ conversation: await this.describe(conversation) })
      },
      saved,
      target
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
    details: Pick<ConversationRecord, 'workItemId' | 'purpose' | 'title'>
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
    void this.dependencies.persistence.deleteAttachments(id).catch(() => undefined)
  }

  closeWhere(matches: (conversation: Conversation) => boolean): void {
    for (const session of this.all()) if (matches(session.projection())) this.close(session.id)
  }

  async delete(id: string): Promise<void> {
    this.sessions.delete(id)
    await this.store.save((state) => ({
      ok: true,
      value: { ...state, conversations: state.conversations.filter((record) => record.id !== id) }
    }))
    await this.dependencies.persistence.deleteAttachments(id)
  }

  async save(conversation: Conversation): Promise<void> {
    const { id, workItemId, projectId } = conversation
    await this.store.save((state) => {
      if (workItemId && !state.workItems.some((item) => item.id === workItemId)) {
        this.sessions.delete(id)
        return rejectChange('The Work Item was deleted.')
      }
      if (
        projectId &&
        state.projects.length > 0 &&
        !state.projects.some((project) => project.id === projectId)
      ) {
        this.sessions.delete(id)
        return rejectChange('The Project was deleted.')
      }
      return {
        ok: true,
        value: {
          ...state,
          conversations: replaceRecord(state.conversations, toRecord(conversation))
        }
      }
    })
  }

  /** Adds the current Run and method state, which are stored with the Work Item. */
  async describe(conversation: Conversation): Promise<Conversation> {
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
      methodRestartAvailable: await this.hooks.methodRestartAvailable(
        described,
        item,
        state.projects.find(({ id }) => id === item?.projectId)
      )
    }
  }

  async reply(session: RuntimeConversation): Promise<ConversationReply> {
    return { ok: true, conversation: await this.describe(session.projection()) }
  }

  async announce(session: RuntimeConversation): Promise<void> {
    this.dependencies.emit({ conversation: await this.describe(session.projection()) })
  }

  async announceWhere(matches: (conversation: Conversation) => boolean): Promise<void> {
    for (const session of this.all())
      if (matches(session.projection())) await this.announce(session)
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
