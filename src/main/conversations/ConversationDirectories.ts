import type { Conversation } from '../../shared/conversations.ts'
import { discussionProjectId } from '../../shared/ideas/discussionContext.ts'
import type { Idea } from '../../shared/ideas/ideas.ts'
import { currentBranch } from '../repository/git.ts'
import { UserFacingError } from '../UserFacingError.ts'
import type { SavedState } from '../persistence/SavedState.ts'
import type { ConversationDependencies } from './ConversationDependencies.ts'
import type { ConversationSessions } from './ConversationSessions.ts'

/** Finds the directory in which the agent of a Conversation works. */
export class ConversationDirectories {
  private readonly dependencies: ConversationDependencies
  private readonly store: SavedState
  private readonly sessions: ConversationSessions

  constructor(
    dependencies: ConversationDependencies,
    store: SavedState,
    sessions: ConversationSessions
  ) {
    this.dependencies = dependencies
    this.store = store
    this.sessions = sessions
  }

  async forConversation({
    id,
    projectId,
    workItemId,
    discussionContext
  }: Pick<Conversation, 'id' | 'projectId' | 'workItemId' | 'discussionContext'>): Promise<string> {
    if (workItemId) {
      const item = (await this.store.state()).workItems.find((item) => item.id === workItemId)
      if (item?.workspace) return this.dependencies.workItemDirectory(item.id)
    }
    if (projectId) return this.dependencies.executionDirectory(projectId)
    const idea = await this.ideaFor(id)
    if (!idea) throw new UserFacingError('The Conversation has no Idea context.')
    return this.forIdea({ ...idea, projectId: discussionProjectId(idea, { discussionContext }) })
  }

  /**
   * The worktree of a Work Item for a message that writes there. If the sender saw what was checked
   * out, it may be on any branch, because the message can ask to switch back. Without a branch,
   * leaving it could lose commits.
   */
  async forWorkItemMessage(workItemId: string, seenBranch: string | undefined): Promise<string> {
    const { locateWorkItemDirectory, workItemDirectory } = this.dependencies
    if (seenBranch !== undefined) {
      const cwd = await locateWorkItemDirectory(workItemId)
      if (await currentBranch(cwd)) return cwd
    }
    return workItemDirectory(workItemId)
  }

  async forIdea(idea: Pick<Idea, 'id' | 'projectId'>): Promise<string> {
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
