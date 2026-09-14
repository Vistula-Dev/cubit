import {
  conversationEventSchema,
  conversationReplySchema,
  conversationRequestSchema,
  type ConversationEvent,
  type ConversationReply
} from '../../shared/conversations.ts'
import { CodexConversation, type CodexConnection } from './CodexConversation.ts'

export class ConversationService {
  private readonly conversations = new Map<string, CodexConversation>()

  constructor(
    private readonly executionDirectory: (projectId: string) => Promise<string>,
    private readonly connect: () => Promise<CodexConnection>,
    private readonly emit: (event: ConversationEvent) => void
  ) {}

  async request(input: unknown): Promise<ConversationReply> {
    const parsed = conversationRequestSchema.safeParse(input)
    if (!parsed.success)
      return conversationReplySchema.parse({ ok: false, error: 'Invalid Conversation request.' })
    const request = parsed.data

    if (request.action === 'read') {
      const conversation = this.conversations.get(request.projectId)
      return conversationReplySchema.parse({
        ok: true,
        conversation: conversation?.projection() ?? null
      })
    }

    try {
      let conversation: CodexConversation
      if ('projectId' in request) {
        const cwd = await this.executionDirectory(request.projectId)
        conversation = this.conversations.get(request.projectId) ?? this.create(request.projectId)
        this.conversations.set(request.projectId, conversation)
        await conversation.send(request.prompt, cwd, this.connect)
      } else {
        // ponytail: linear ID lookup; add an index when Projects can own many Conversations.
        const existing = [...this.conversations.values()].find(
          ({ id }) => id === request.conversationId
        )
        if (!existing)
          return conversationReplySchema.parse({
            ok: false,
            error: 'Conversation was not found.'
          })
        conversation = existing
        if (request.action === 'stop') await conversation.stop()
        else {
          const cwd = await this.executionDirectory(conversation.projectId)
          await conversation.send(request.prompt, cwd, this.connect)
        }
      }
      return conversationReplySchema.parse({ ok: true, conversation: conversation.projection() })
    } catch (error) {
      return conversationReplySchema.parse({
        ok: false,
        error:
          error instanceof Error && error.message === 'A Conversation Turn is already active.'
            ? error.message
            : 'Conversation Turn could not start. Check Codex and the Project repository.'
      })
    }
  }

  processStopped(): void {
    for (const conversation of this.conversations.values()) conversation.processStopped()
  }

  private create(projectId: string): CodexConversation {
    return new CodexConversation(projectId, (conversation) =>
      this.emit(conversationEventSchema.parse({ conversation }))
    )
  }
}
