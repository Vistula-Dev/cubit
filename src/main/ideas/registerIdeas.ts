import type { AppServices } from '../AppServices.ts'
import type { ConversationService } from '../conversations/ConversationService.ts'
import { IdeaService } from './IdeaService.ts'

export function registerIdeas(
  { ipc, persistence, projects }: Pick<AppServices, 'ipc' | 'persistence' | 'projects'>,
  conversations: ConversationService
): IdeaService {
  const ideas = new IdeaService(persistence, projects, conversations)
  ipc.handle('ideas:request', (input) => ideas.request(input))
  return ideas
}
