import type { ConversationModelTarget, ConversationRecord } from '../../shared/conversations.ts'
import type { BreakdownContent, ExecutionMethods } from '../../shared/ideaDelivery.ts'
import type {
  Idea,
  IdeaDiscussionSuggestions,
  IdeaProjectDefaults,
  SpecificationContent
} from '../../shared/ideas.ts'
import type { SkillMethod } from '../../shared/skillMethods.ts'
import type { IdeaAgents } from '../conversations/IdeaAgents.ts'
import { UserFacingError } from '../UserFacingError.ts'
import { ActiveGeneration } from './ActiveGeneration.ts'
import { extractDiscussion } from './extractDiscussion.ts'
import { generateBreakdown } from './generateBreakdown.ts'
import type { IdeaGenerationInput } from './generateIdeaContent.ts'
import { generateProjectDefaults } from './generateProjectDefaults.ts'
import { generateSpecification } from './generateSpecification.ts'

/** What to generate from: an Idea, its saved discussion and the Conversation that asked. */
export interface IdeaGenerationRequest {
  idea: Idea
  records: ConversationRecord[]
  conversationId: string
  target?: ConversationModelTarget
}

/** Generates specifications, task breakdowns and suggestions from the discussion of an Idea. */
export class IdeaGeneration {
  private readonly active = new Map<string, ActiveGeneration>()
  private readonly agents: IdeaAgents

  constructor(agents: IdeaAgents) {
    this.agents = agents
  }

  /**
   * Reserves an Idea while something is generated and saved for it. Suggestions may be requested
   * while a longer artifact is drafted.
   */
  async run<T>(
    ideaId: string,
    kind: 'discovery' | 'artifact',
    operation: (active: ActiveGeneration) => Promise<T>
  ): Promise<T> {
    const key = `${ideaId}:${kind}`
    if (this.active.has(key)) throw new UserFacingError('Idea generation is already active.')
    const active = new ActiveGeneration(ideaId)
    this.active.set(key, active)
    try {
      return await operation(active)
    } finally {
      this.active.delete(key)
    }
  }

  draftSpecification(
    active: ActiveGeneration,
    request: IdeaGenerationRequest
  ): Promise<{ content: SpecificationContent; method?: SkillMethod }> {
    return this.generate(active, request, 'specification', generateSpecification)
  }

  draftBreakdown(
    active: ActiveGeneration,
    request: IdeaGenerationRequest
  ): Promise<{ content: BreakdownContent; method?: SkillMethod }> {
    return this.generate(active, request, 'tickets', generateBreakdown)
  }

  async extractDiscussion(
    active: ActiveGeneration,
    request: IdeaGenerationRequest
  ): Promise<IdeaDiscussionSuggestions> {
    return (await this.generate(active, request, 'discovery', extractDiscussion)).content
  }

  async suggestProject(
    active: ActiveGeneration,
    request: IdeaGenerationRequest
  ): Promise<IdeaProjectDefaults> {
    return (await this.generate(active, request, 'discovery', generateProjectDefaults)).content
  }

  async cancel(ideaId: string): Promise<void> {
    await Promise.all(
      [...this.active.values()]
        .filter((generation) => generation.ideaId === ideaId)
        .map((generation) => generation.cancel())
    )
  }

  async cancelAll(): Promise<void> {
    await Promise.all([...this.active.values()].map((generation) => generation.cancel()))
  }

  async processStopped(): Promise<void> {
    await Promise.all([...this.active.values()].map((generation) => generation.processStopped()))
  }

  /** Pins the methods with which Work Items created from an Idea are planned and implemented. */
  captureExecutionMethods(idea: Idea, conversationId: string): Promise<ExecutionMethods> {
    return this.agents.captureExecutionMethods(idea, conversationId)
  }

  private async generate<T>(
    active: ActiveGeneration,
    { records, ...request }: IdeaGenerationRequest,
    slot: 'discovery' | 'specification' | 'tickets',
    generateContent: (input: IdeaGenerationInput) => Promise<T>
  ): Promise<{ content: T; method?: SkillMethod }> {
    const agent = await this.agents.prepare({ ...request, slot })
    active.generator = agent.generator
    try {
      active.assertActive()
      const content = await generateContent({
        ...agent,
        idea: request.idea,
        conversations: records,
        active
      })
      active.assertActive()
      return { content, method: agent.generator.projection().turns.at(-1)?.method ?? agent.method }
    } finally {
      active.generator?.dispose()
      active.generator = undefined
      agent.generator.dispose()
    }
  }
}
