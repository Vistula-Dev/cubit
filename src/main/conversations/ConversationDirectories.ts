import type { Conversation } from '../../shared/conversations.ts'
import type { Idea } from '../../shared/ideas.ts'
import { UserFacingError } from '../UserFacingError.ts'
import type { WorkItemStore } from '../workItems/WorkItemStore.ts'
import type { ConversationDependencies } from './ConversationDependencies.ts'
import type { ConversationSessions } from './ConversationSessions.ts'

/** Finds the directory in which the agent of a Conversation works. */
export class ConversationDirectories {
  private readonly dependencies: ConversationDependencies
  private readonly store: WorkItemStore
  private readonly sessions: ConversationSessions

  constructor(
    dependencies: ConversationDependencies,
    store: WorkItemStore,
    sessions: ConversationSessions
  ) {
    this.dependencies = dependencies
    this.store = store
    this.sessions = sessions
  }

  async forConversation({
    id,
    projectId,
    workItemId
  }: Pick<Conversation, 'id' | 'projectId' | 'workItemId'>): Promise<string> {
    if (workItemId) {
      const item = (await this.store.state()).workItems.find((item) => item.id === workItemId)
      if (item?.workspace) return this.dependencies.workItemDirectory(item.id)
    }
    if (projectId) return this.dependencies.executionDirectory(projectId)
    const idea = await this.ideaFor(id)
    if (!idea) throw new UserFacingError('The Conversation has no Idea context.')
    return this.forIdea(idea)
  }

  async forIdea(idea: Idea): Promise<string> {
    return idea.projectId
      ? this.dependencies.executionDirectory(idea.projectId)
      : this.dependencies.persistence.advisoryDirectory(idea.id)
  }

  /** The directory of a Conversation or, if there is none with this ID, of a Project. */
  async forScope(scopeId: string): Promise<string> {
    const session = this.sessions.get(scopeId)
    if (session) return this.forConversation(session.projection())
    const idea = await this.ideaFor(scopeId)
    return idea ? this.forIdea(idea) : this.dependencies.executionDirectory(scopeId)
  }

  async ideaFor(conversationId: string): Promise<Idea | undefined> {
    const sourceIdeaId = this.sessions.get(conversationId)?.projection().sourceIdeaId
    return (await this.store.state()).ideas.find(
      (idea) => idea.conversationIds.includes(conversationId) || idea.id === sourceIdeaId
    )
  }
}
