import type { ConversationModelTarget, ConversationRecord } from '../../shared/conversations.ts'
import type { BreakdownContent, ExecutionMethods } from '../../shared/ideaDelivery.ts'
import type {
  Idea,
  IdeaDiscussionSuggestions,
  IdeaProjectDefaults,
  SpecificationContent
} from '../../shared/ideas.ts'
import { emptySkillMethod, type SkillMethod } from '../../shared/skillMethods.ts'
import { toRecord } from '../conversations/conversationRecords.ts'
import { RuntimeConversation } from '../conversations/RuntimeConversation.ts'
import type { GenerationContext } from '../conversations/workflows/WorkflowContext.ts'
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

type GenerationSlot = 'discovery' | 'specification' | 'tickets'

interface GenerationMethod {
  method?: SkillMethod
  generator: RuntimeConversation
  validateMethod?: () => Promise<void>
}

/** Generates specifications, task breakdowns and suggestions from the discussion of an Idea. */
export class IdeaGeneration {
  private readonly active = new Map<string, ActiveGeneration>()
  private readonly context: GenerationContext

  constructor(context: GenerationContext) {
    this.context = context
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

  private async generate<T>(
    active: ActiveGeneration,
    request: IdeaGenerationRequest,
    slot: GenerationSlot,
    generateContent: (input: IdeaGenerationInput) => Promise<T>
  ): Promise<{ content: T; method?: SkillMethod }> {
    const { idea, records } = request
    const { directories, models, connect } = this.context
    let selected: GenerationMethod | undefined
    try {
      const target = this.target(request)
      const cwd = await directories.forIdea(idea)
      selected = await this.selectMethod(request, slot, target, cwd)
      active.generator = selected.generator
      active.assertActive()
      const capabilities = models.find(target)?.capabilities
      const content = await generateContent({
        idea,
        conversations: records,
        cwd,
        target,
        connect,
        ...selected,
        contextTokens: capabilities?.configuredContextTokens ?? capabilities?.maxContextTokens,
        active
      })
      active.assertActive()
      return {
        content,
        method: selected.generator.projection().turns.at(-1)?.method ?? selected.method
      }
    } finally {
      active.generator?.dispose()
      active.generator = undefined
      selected?.generator.dispose()
    }
  }

  private target({ idea, conversationId, target }: IdeaGenerationRequest): ConversationModelTarget {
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
    { idea }: IdeaGenerationRequest,
    slot: GenerationSlot,
    target: ConversationModelTarget,
    cwd: string
  ): Promise<GenerationMethod> {
    const { sessions, methods } = this.context
    const record: ConversationRecord = {
      ...toRecord(sessions.create(null, undefined, target).projection()),
      title: `${slot}: ${idea.title}`.slice(0, 200),
      titleIsCustom: true,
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
