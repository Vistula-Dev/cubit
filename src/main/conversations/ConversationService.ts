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
  private readonly conversationsByProject = new Map<string, string>()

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
      const conversationId = this.conversationsByProject.get(request.projectId)
      const conversation = conversationId ? this.conversations.get(conversationId) : undefined
      return conversationReplySchema.parse({
        ok: true,
        conversation: conversation?.projection() ?? null
      })
    }

    try {
      let conversation: CodexConversation
      if ('projectId' in request) {
        const cwd = await this.executionDirectory(request.projectId)
        const conversationId = this.conversationsByProject.get(request.projectId)
        conversation =
          (conversationId ? this.conversations.get(conversationId) : undefined) ??
          this.create(request.projectId)
        if (!conversationId) {
          this.conversations.set(conversation.id, conversation)
          this.conversationsByProject.set(request.projectId, conversation.id)
        }
        await conversation.send(request.prompt, cwd, this.connect)
      } else {
        const existing = this.conversations.get(request.conversationId)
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
