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
import type { WorkflowContext } from '../conversations/workflows/WorkflowContext.ts'
import { UserFacingError } from '../UserFacingError.ts'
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

interface ActiveGeneration {
  ideaId: string
  /** The agent that works now; staged generation replaces it for every step. */
  generator?: RuntimeConversation
  cancelled: boolean
}

interface GenerationMethod {
  method?: SkillMethod
  generator: RuntimeConversation
  validateMethod?: () => Promise<void>
}

const cancelledMessage = 'Idea generation was cancelled.'

/** Generates specifications, task breakdowns and suggestions from the discussion of an Idea. */
export class IdeaGeneration {
  private readonly active = new Map<string, ActiveGeneration>()
  private readonly context: WorkflowContext

  constructor(context: WorkflowContext) {
    this.context = context
  }

  draftSpecification(
    request: IdeaGenerationRequest
  ): Promise<{ content: SpecificationContent; method?: SkillMethod }> {
    return this.generate(request, 'specification', generateSpecification)
  }

  draftBreakdown(
    request: IdeaGenerationRequest
  ): Promise<{ content: BreakdownContent; method?: SkillMethod }> {
    return this.generate(request, 'tickets', generateBreakdown)
  }

  async extractDiscussion(request: IdeaGenerationRequest): Promise<IdeaDiscussionSuggestions> {
    return (await this.generate(request, 'discovery', extractDiscussion)).content
  }

  async suggestProject(request: IdeaGenerationRequest): Promise<IdeaProjectDefaults> {
    return (await this.generate(request, 'discovery', generateProjectDefaults)).content
  }

  async cancel(ideaId: string): Promise<void> {
    await this.cancelWhere((generation) => generation.ideaId === ideaId)
  }

  async cancelAll(): Promise<void> {
    await this.cancelWhere(() => true)
  }

  async processStopped(): Promise<void> {
    for (const generation of this.active.values()) {
      generation.cancelled = true
      await generation.generator?.processStopped()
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

  private async cancelWhere(matches: (generation: ActiveGeneration) => boolean): Promise<void> {
    await Promise.all(
      [...this.active.values()].filter(matches).map(async (generation) => {
        generation.cancelled = true
        await generation.generator?.stop(cancelledMessage)
      })
    )
  }

  private async generate<T>(
    request: IdeaGenerationRequest,
    slot: GenerationSlot,
    generateContent: (input: IdeaGenerationInput) => Promise<T>
  ): Promise<{ content: T; method?: SkillMethod }> {
    const { idea, records } = request
    const { directories, models, dependencies } = this.context
    // Suggestions may be requested while a longer artifact is drafted.
    const key = `${idea.id}:${slot === 'discovery' ? 'discovery' : 'artifact'}`
    if (this.active.has(key)) throw new UserFacingError('Idea generation is already active.')
    const active: ActiveGeneration = { ideaId: idea.id, cancelled: false }
    this.active.set(key, active)
    const assertActive = (): void => {
      if (active.cancelled) throw new UserFacingError(cancelledMessage)
    }
    let selected: GenerationMethod | undefined
    try {
      const target = this.target(request)
      const cwd = await directories.forIdea(idea)
      selected = await this.selectMethod(request, slot, target, cwd)
      active.generator = selected.generator
      assertActive()
      const capabilities = models.find(target)?.capabilities
      const content = await generateContent({
        idea,
        conversations: records,
        cwd,
        target,
        connect: dependencies.connect,
        ...selected,
        contextTokens: capabilities?.configuredContextTokens ?? capabilities?.maxContextTokens,
        assertActive,
        setActiveGenerator: (generator) => {
          active.generator = generator
        }
      })
      assertActive()
      return {
        content,
        method: selected.generator.projection().turns.at(-1)?.method ?? selected.method
      }
    } finally {
      active.generator?.dispose()
      selected?.generator.dispose()
      this.active.delete(key)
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
