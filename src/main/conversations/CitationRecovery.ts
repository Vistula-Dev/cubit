import { isConversationTurnActive, type Conversation } from '../../shared/conversations.ts'
import type { ConversationDependencies } from './ConversationDependencies.ts'
import type { ConversationSessions } from './ConversationSessions.ts'
import {
  citationThreadSchema,
  missingSearchCitations,
  recoverSearchCitations
} from './recoverSearchCitations.ts'

/** Restores search results that older Turns lack, from the history of the provider. */
export class CitationRecovery {
  /** Conversations that are being recovered or need no further attempt. */
  private readonly handled = new Set<string>()
  private readonly connect: ConversationDependencies['connect']
  private readonly sessions: ConversationSessions

  constructor(connect: ConversationDependencies['connect'], sessions: ConversationSessions) {
    this.connect = connect
    this.sessions = sessions
  }

  async recover(conversation: Conversation): Promise<void> {
    const { id, turns, target } = conversation
    const { threadId } = conversation.provider
    const session = this.sessions.get(id)
    if (
      !session ||
      !threadId ||
      turns.some(isConversationTurnActive) ||
      !turns.some(missingSearchCitations) ||
      this.handled.has(id)
    )
      return
    this.handled.add(id)
    try {
      const { process } = await this.connect(target, new AbortController().signal)
      const thread = await process.request(
        'thread/read',
        { threadId, includeTurns: true },
        citationThreadSchema
      )
      if (this.sessions.get(id) !== session) throw new Error('The Conversation was replaced.')
      for (const { turnId, results } of recoverSearchCitations(conversation, thread))
        await session.restoreSearchResults(turnId, results)
    } catch {
      // The Conversation stays readable without its citations; the next read tries again.
      this.handled.delete(id)
    }
  }
}
