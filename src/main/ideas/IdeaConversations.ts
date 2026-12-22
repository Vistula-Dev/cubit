import type { ConversationRecord } from '../../shared/conversations.ts'
import { toRecord } from '../conversations/conversationRecords.ts'
import type { ConversationService } from '../conversations/ConversationService.ts'
import { UserFacingError } from '../UserFacingError.ts'

/** The advisory Conversations in which an Idea is discussed. */
export class IdeaConversations {
  private readonly conversations: ConversationService

  constructor(conversations: ConversationService) {
    this.conversations = conversations
  }

  /** Creates a record that the caller saves together with its Idea. */
  newRecord(title: string): ConversationRecord {
    const { sessions, models } = this.conversations.context
    return {
      ...toRecord(sessions.create(null, undefined, models.discussion).projection()),
      title,
      titleIsCustom: true
    }
  }

  /** Opens a saved record, replacing the Conversation that was open before it changed. */
  open(record: ConversationRecord): void {
    const { sessions, dependencies } = this.conversations.context
    sessions.get(record.id)?.dispose()
    const session = sessions.add(sessions.create(null, record))
    this.conversations.refreshSkills(record.id)
    dependencies.emit({ conversation: session.projection() })
  }

  /** Changes an Idea while none of its Conversations can start a Turn. */
  async whileIdle<T>(ids: string[], operation: () => Promise<T>): Promise<T> {
    const { sessions } = this.conversations.context
    this.assertIdle(ids, 'Stop active Idea Turns before changing Project context.')
    ids.forEach((id) => sessions.beginChange(id))
    try {
      await Promise.all(ids.map((id) => sessions.get(id)?.flush()))
      return await operation()
    } finally {
      ids.forEach((id) => sessions.endChange(id))
    }
  }

  /** Waits until everything that was discussed is saved. */
  async flush(ids: string[]): Promise<void> {
    this.assertIdle(ids, 'Wait for the Idea discussion to finish before drafting.')
    await Promise.all(ids.map((id) => this.conversations.context.sessions.get(id)?.flush()))
  }

  private assertIdle(ids: string[], message: string): void {
    const { sessions } = this.conversations.context
    if (ids.some((id) => sessions.isChanging(id) || sessions.get(id)?.active))
      throw new UserFacingError(message)
  }
}
