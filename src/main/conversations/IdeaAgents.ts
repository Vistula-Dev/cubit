import type { ConversationModelTarget } from '../../shared/modelTargets.ts'
import type { ConversationRecord } from '../../shared/conversations.ts'
import type { ExecutionMethods } from '../../shared/ideas/ideaDelivery.ts'
import type { Idea } from '../../shared/ideas/ideas.ts'
import { emptySkillMethod, type SkillMethod } from '../../shared/skillMethods.ts'
import type { ConnectRuntime } from '../providers/RuntimeConnection.ts'
import { UserFacingError } from '../UserFacingError.ts'
import { RuntimeConversation } from './RuntimeConversation.ts'
import type { WorkflowContext } from './workflows/WorkflowContext.ts'

interface IdeaAgentRequest {
  idea: Idea
  /** The discussion that asked, whose Model Target is used unless another one is given. */
  conversationId: string
  target?: ConversationModelTarget
  slot: 'discovery' | 'specification' | 'tickets'
}

/** An agent that writes for an Idea. The caller disposes the generator. */
export interface IdeaAgent {
  cwd: string
  target: ConversationModelTarget
  connect: ConnectRuntime
  contextTokens?: number | null
  method?: SkillMethod
  validateMethod?: () => Promise<void>
  generator: RuntimeConversation
}

/** Prepares agents that work for an Idea outside its discussion. */
export class IdeaAgents {
  private readonly context: WorkflowContext

  constructor(context: WorkflowContext) {
    this.context = context
  }

  async prepare(request: IdeaAgentRequest): Promise<IdeaAgent> {
    const { directories, models, dependencies } = this.context
    const target = this.target(request)
    const cwd = await directories.forIdea(request.idea)
    const capabilities = models.find(target)?.capabilities
    return {
      cwd,
      target,
      connect: dependencies.connect,
      contextTokens: capabilities?.configuredContextTokens ?? capabilities?.maxContextTokens,
      ...(await this.selectMethod(request, target, cwd))
    }
  }

  /** Pins the methods with which Work Items created from an Idea are planned and implemented. */
  async captureExecutionMethods(idea: Idea, conversationId: string): Promise<ExecutionMethods> {
    const { sessions, directories, models, methods } = this.context
    const source = sessions.get(conversationId)
    if (!idea.projectId || !source || !idea.conversationIds.includes(conversationId))
      throw new UserFacingError(
        'Attach one Project and choose a Conversation belonging to this Idea.'
      )
    const target = source.projection().target ?? models.default
    if (!target) throw new UserFacingError('Select a Model Target before creating work.')
    models.require(target)
    const cwd = await directories.forIdea(idea)
    const temporary = new RuntimeConversation(idea.projectId, () => {}, undefined, target)
    const capture = async (slot: 'planning' | 'implementation'): Promise<SkillMethod> =>
      (await methods.prepare(temporary, { cwd, slot })) ?? emptySkillMethod(slot)
    try {
      return {
        planning: await capture('planning'),
        implementation: await capture('implementation')
      }
    } finally {
      temporary.dispose()
    }
  }

  private target({ idea, conversationId, target }: IdeaAgentRequest): ConversationModelTarget {
    const { sessions, models } = this.context
    if (target) models.require(target)
    const source = sessions.get(conversationId)
    if (!source || !idea.conversationIds.includes(conversationId))
      throw new UserFacingError('Choose a Conversation belonging to this Idea.')
    if (idea.conversationIds.some((id) => sessions.get(id)?.active))
      throw new UserFacingError('Wait for the Idea discussion to finish before drafting.')
    const selected = target ?? source.projection().target ?? models.default
    if (!selected) throw new UserFacingError('Select a Model Target before drafting.')
    return selected
  }

  /** Chooses the method and the Conversation that runs it, which is kept only if it uses skills. */
  private async selectMethod(
    { idea, slot }: IdeaAgentRequest,
    target: ConversationModelTarget,
    cwd: string
  ): Promise<Pick<IdeaAgent, 'method' | 'validateMethod' | 'generator'>> {
    const { sessions, methods } = this.context
    const record: ConversationRecord = {
      ...sessions.newRecord(`${slot}: ${idea.title}`.slice(0, 200), target),
      projectId: idea.projectId,
      sourceIdeaId: idea.id
    }
    const session = sessions.create(idea.projectId, record)
    const method = await methods.prepare(session, { cwd, slot })
    if (!method?.selected.length) {
      session.dispose()
      return {
        method,
        generator: new RuntimeConversation(idea.projectId, () => {}, record, target)
      }
    }
    sessions.add(session)
    return {
      method,
      generator: session,
      validateMethod: () => methods.validate(session.id, method, target, cwd)
    }
  }
}
