import type { ConversationRecord } from './conversations.ts'

export const ideaDiscussionMaxBytes = 100_000
export const ideaDiscussionWarningBytes = ideaDiscussionMaxBytes * 0.8

export function ideaDiscussionBytes(
  conversations: ReadonlyArray<Pick<ConversationRecord, 'turns'>>
): number {
  const encoder = new TextEncoder()
  return conversations.reduce(
    (total, conversation) =>
      total +
      conversation.turns.reduce(
        (turnTotal, turn) =>
          turn.status === 'completed'
            ? turnTotal +
              turn.messages.reduce(
                (messageTotal, message) => messageTotal + encoder.encode(message.content).length,
                0
              )
            : turnTotal,
        0
      ),
    0
  )
}
