import { requestedAction } from '../../shared/actionReply.ts'
import { ideaReplySchema } from '../../shared/ideas.ts'
import type { ConversationService } from '../conversations/ConversationService.ts'
import type { PersistenceService } from '../persistence/PersistenceService.ts'
import type { ProjectService } from '../projects/ProjectService.ts'
import type { TrustedIpc } from '../TrustedIpc.ts'
import { IdeaService } from './IdeaService.ts'

export function registerIdeas(
  ipc: TrustedIpc,
  persistence: PersistenceService,
  projects: ProjectService,
  conversations: ConversationService
): IdeaService {
  const ideas = new IdeaService(persistence, projects, conversations)
  ipc.handle('ideas:request', async (input) =>
    ideaReplySchema(requestedAction(input)).parse(await ideas.request(input))
  )
  return ideas
}
