import { UserFacingError, userMessage } from '../UserFacingError.ts'
import { randomUUID } from 'node:crypto'
import { observeResearch } from './researchBaseline.ts'
import type { ActiveGeneration } from './ActiveGeneration.ts'
import { IdeaGeneration } from './IdeaGeneration.ts'
import { IdeaDeliveryService, isDeliveryRequest } from './IdeaDeliveryService.ts'
import {
  addDiscussion,
  allocateSpecificationIds,
  applyIdeaEdit,
  finalizeGeneratedSpecification,
  type IdeaEdit
} from './ideaChanges.ts'
import {
  discussionBusyMessage,
  discussionIsUnchanged,
  discussionRecords
} from './ideaDiscussion.ts'
import {
  selectSpecificationSource,
  specificationMaterial,
  specificationSources,
  usedDiscussions
} from './specificationSources.ts'
import {
  ideaDiscussionSuggestionsSchema,
  ideaRequestSchema,
  type Idea,
  type IdeaDiscussionSuggestions,
  type IdeaRequest,
  type IdeaReply
} from '../../shared/ideas/ideas.ts'
import {
  mergeDiscussionSuggestions,
  pruneSettledSuggestions
} from '../../shared/ideas/suggestions.ts'
import { discussionContextNames } from '../../shared/ideas/discussionContext.ts'
import { conversationTitleFromPrompt } from '../../shared/conversations.ts'
import type { ConversationRecord } from '../../shared/conversations.ts'
import type { PersistedAppState } from '../persistence/schemas.ts'
import { SavedState } from '../persistence/SavedState.ts'
import type { PersistenceService } from '../persistence/PersistenceService.ts'
import type { ProjectService } from '../projects/ProjectService.ts'
import type { ConversationService } from '../conversations/ConversationService.ts'

type GenerationRequest = Extract<
  IdeaRequest,
  { action: 'generateSpecification' | 'extract' | 'projectDefaults' }
>
type DiscoveryRequest =
  | IdeaEdit
  | Extract<
      IdeaRequest,
      {
        action:
          | 'state'
          | 'create'
          | 'startDiscussion'
          | 'selectSource'
          | 'changeContext'
          | 'allocateSpecificationIds'
      }
    >

const busyMessage = 'Stop active Idea Turns before changing Project context.'

class ProjectUnavailableError extends UserFacingError {}

/** Answers Idea requests: discovery here, generation and delivery through their own parts. */
export class IdeaService {
  readonly generation: IdeaGeneration
  private readonly store: SavedState
  private readonly projects: ProjectService
  private readonly conversations: ConversationService
  private readonly delivery: IdeaDeliveryService
  private queue: Promise<unknown> = Promise.resolve()

  constructor(
    persistence: PersistenceService,
    projects: ProjectService,
    conversations: ConversationService
  ) {
    this.store = new SavedState(persistence)
    this.projects = projects
    this.conversations = conversations
    this.generation = new IdeaGeneration(conversations.ideaAgents)
    this.delivery = new IdeaDeliveryService(this.store, conversations, this.generation)
  }

  request<Request extends IdeaRequest>(input: Request): Promise<IdeaReply<Request['action']>>
  request(input: unknown): Promise<IdeaReply>
  async request(input: unknown): Promise<IdeaReply> {
    const parsed = ideaRequestSchema.safeParse(input)
    if (!parsed.success) return { ok: false, error: 'Invalid Idea request.' }
    const command = parsed.data
    if (isDeliveryRequest(command)) return this.delivery.request(command)
    if (
      command.action === 'generateSpecification' ||
      command.action === 'extract' ||
      command.action === 'projectDefaults'
    )
      return this.generate(command)
    // Changes nothing, so a slow repository does not hold up the queue.
    if (command.action === 'researchBaseline') return this.researchBaseline(command.ideaId)
    if (command.action === 'specificationSources') return this.specificationSources(command.ideaId)
    const result = this.queue.then(() => this.execute(command))
    this.queue = result
    return result
  }

  /** What the next message of an Idea will read. */
  private async researchBaseline(ideaId: string): Promise<IdeaReply> {
    try {
      const { projectId } = await this.idea(ideaId)
      if (!projectId) return { ok: true, researchBaseline: null }
      const directory = await this.projects.executionDirectory(projectId)
      return { ok: true, researchBaseline: (await observeResearch(projectId, directory)).baseline }
    } catch (error) {
      return { ok: false, error: userMessage(error, 'The repository could not be read.') }
    }
  }

  /** What the next draft of a Specification would be generated from. */
  private async specificationSources(ideaId: string): Promise<IdeaReply> {
    try {
      const { conversationIds } = await this.idea(ideaId)
      await this.conversations.flushSaved(conversationIds)
      const state = await this.store.state()
      const idea = state.ideas.find(({ id }) => id === ideaId)
      if (!idea) throw new UserFacingError('Idea was not found.')
      return { ok: true, specificationSources: specificationSources(state, idea) }
    } catch (error) {
      return { ok: false, error: userMessage(error, 'The sources could not be read.') }
    }
  }

  private async generate(command: GenerationRequest): Promise<IdeaReply> {
    try {
      const output = await this.generation.run(
        command.ideaId,
        command.action === 'generateSpecification' ? 'artifact' : 'discovery',
        (active) => this.generateOutput(command, active)
      )
      return { ok: true, ...output }
    } catch (error) {
      return { ok: false, error: userMessage(error, 'Specification generation failed.') }
    }
  }

  private async generateOutput(
    command: GenerationRequest,
    active: ActiveGeneration
  ): Promise<Partial<Extract<IdeaReply, { ok: true }>>> {
    const { idea, records } = await this.discussion(command)
    active.assertActive()
    const request = {
      idea,
      records,
      conversationId: command.conversationId,
      target: command.target
    }
    const assertUnchanged = (state: PersistedAppState): void => {
      active.assertActive()
      if (!discussionIsUnchanged(state, idea, records))
        throw new UserFacingError(
          'The Idea discussion changed while drafting. Retry using the latest discussion.'
        )
    }
    const settled = async (): Promise<void> => {
      await this.conversations.flushIdle(
        records.map(({ id }) => id),
        discussionBusyMessage
      )
      assertUnchanged(await this.store.state())
    }
    if (command.action === 'projectDefaults') {
      const projectDefaults = await this.generation.suggestProject(active, request)
      await settled()
      return { projectDefaults }
    }
    if (command.action === 'extract') {
      const result = await this.generation.extractDiscussion(active, {
        ...request,
        mode: command.mode
      })
      let discussionSuggestions: IdeaDiscussionSuggestions | undefined
      await this.store.update((state) => {
        active.assertActive()
        const current = state.ideas.find((record) => record.id === idea.id)
        if (!current || current.archived)
          throw new UserFacingError('Open an active Idea before drafting.')
        if (result.extracted === null) {
          if (!current.suggestions)
            throw new UserFacingError('Discuss your Idea before extracting content.')
          const pruned = pruneSettledSuggestions(current.suggestions, current)
          discussionSuggestions = pruned
          if (JSON.stringify(pruned) === JSON.stringify(current.suggestions)) return state
          return {
            ...state,
            ideas: state.ideas.map((record) =>
              record.id === idea.id ? { ...record, suggestions: pruned } : record
            )
          }
        }
        const merged = ideaDiscussionSuggestionsSchema.parse(
          mergeDiscussionSuggestions({
            previous: current.suggestions,
            incoming: result.extracted,
            idea: current,
            analyzedMessageIds: result.analyzedMessageIds,
            analyzedIdeaUpdatedAt: result.analyzedIdeaUpdatedAt,
            provenance: {
              providerId: result.providerId,
              modelId: result.modelId,
              extractedAt: new Date().toISOString()
            },
            mode: result.mode
          })
        )
        discussionSuggestions = merged
        // Saving suggestions is not an Idea content change and must not bump updatedAt.
        return {
          ...state,
          ideas: state.ideas.map((record) =>
            record.id === idea.id ? { ...record, suggestions: merged } : record
          )
        }
      })
      return { discussionSuggestions }
    }
    const generated = await this.generation.draftSpecification(active, request)
    await settled()
    let generatedContent = generated.content
    await this.store.update((state) => {
      assertUnchanged(state)
      return {
        ...state,
        ideas: state.ideas.map((record) => {
          if (record.id !== idea.id) return record
          const finalized = finalizeGeneratedSpecification(record, generated.content)
          generatedContent = finalized.content
          return {
            ...record,
            specificationCounters: finalized.counters,
            generatedSpecification: {
              ...generated,
              content: finalized.content,
              sourceConversationIds: usedDiscussions(records)
            }
          }
        })
      }
    })
    return { generatedContent }
  }

  /** The Idea and what was said in the discussions that the request uses, once that is saved. */
  private async discussion(
    command: GenerationRequest
  ): Promise<{ idea: Idea; records: ConversationRecord[] }> {
    const owner = (await this.store.state()).ideas.find(({ id }) => id === command.ideaId)
    if (!owner) throw new UserFacingError('Idea was not found.')
    await this.conversations.flushIdle(owner.conversationIds, discussionBusyMessage)
    const state = await this.store.state()
    const idea = state.ideas.find(({ id }) => id === command.ideaId)
    if (!idea || idea.archived) throw new UserFacingError('Open an active Idea before drafting.')
    if (command.action === 'projectDefaults' && idea.projectId)
      throw new UserFacingError('This Idea already has a Project.')
    if (
      command.action === 'generateSpecification' &&
      (idea.revisions.at(-1)?.id ?? null) !== command.baseRevisionId
    )
      throw new UserFacingError(
        'The specification changed. Reload before drafting from discussion.'
      )
    return command.action === 'generateSpecification'
      ? specificationMaterial(state, idea)
      : { idea, records: discussionRecords(state, idea) }
  }

  private async execute(command: DiscoveryRequest): Promise<IdeaReply> {
    try {
      if (command.action === 'state') return { ok: true, ideas: (await this.store.state()).ideas }
      if (command.action === 'allocateSpecificationIds') {
        let allocated:
          Pick<ReturnType<typeof allocateSpecificationIds>, 'requirements' | 'criteria'> | undefined
        await this.store.update((state) => {
          const next = allocateSpecificationIds(command, state)
          allocated = { requirements: next.requirements, criteria: next.criteria }
          return next.state
        })
        return { ok: true, ...allocated! }
      }
      if (command.action === 'saveSpecification') {
        let revision: Idea['revisions'][number] | undefined
        await this.store.update((state) => {
          const next = applyIdeaEdit(command, state)
          revision = next.ideas.find((idea) => idea.id === command.ideaId)?.revisions.at(-1)
          return next
        })
        if (!revision) throw new UserFacingError('Specification revision was not found.')
        return { ok: true, revision }
      }
      let added = {}
      if (command.action === 'create') added = { ideaId: await this.create(command) }
      else if (command.action === 'startDiscussion')
        added = { conversationId: await this.startDiscussion(command) }
      else if (command.action === 'selectSource')
        await this.store.update((state) => selectSpecificationSource(command, state))
      else if (command.action === 'changeContext') await this.changeContext(command)
      else await this.edit(command)
      return { ok: true, ...added }
    } catch (error) {
      return {
        ok: false,
        error: userMessage(error, 'Idea operation failed.'),
        ...(error instanceof ProjectUnavailableError ? { projectUnavailable: true as const } : {})
      }
    }
  }

  /** Creates an Idea with its first discussion and returns its ID. */
  private async create(command: Extract<IdeaRequest, { action: 'create' }>): Promise<string> {
    const state = await this.store.state()
    const existing = command.id
      ? state.ideas.find((candidate) => candidate.id === command.id)
      : undefined
    if (existing) {
      const record = state.conversations.find(
        (candidate) => candidate.id === existing.conversationIds[0]
      )
      if (record) await this.conversations.ensureOpen(record)
      return existing.id
    }
    if (command.projectId) {
      try {
        await this.projects.executionDirectory(command.projectId)
      } catch (error) {
        if (error instanceof UserFacingError)
          throw new ProjectUnavailableError(error.message, { cause: error.cause })
        throw new ProjectUnavailableError('Selected Project is unavailable.', { cause: error })
      }
    }
    const title = command.title ?? conversationTitleFromPrompt(command.objective)
    const record = this.conversations.newDiscussion(title)
    const now = new Date().toISOString()
    const idea: Idea = {
      id: command.id ?? randomUUID(),
      title,
      objective: command.objective,
      projectId: command.projectId ?? null,
      archived: false,
      conversationIds: [record.id],
      findings: [],
      questions: [],
      revisions: [],
      createdAt: now,
      updatedAt: now
    }
    await this.store.update((current) => ({
      ...current,
      ideas: [...current.ideas, idea],
      conversations: [...current.conversations, record]
    }))
    await this.conversations.open(record)
    return idea.id
  }

  /** Applies an edit. What the discussion works on changes only while nobody is talking. */
  private async edit(command: IdeaEdit): Promise<void> {
    const change = (state: PersistedAppState): PersistedAppState => applyIdeaEdit(command, state)
    if (command.action !== 'attach' && command.action !== 'archive')
      return this.store.update(change)
    const { conversationIds } = await this.idea(command.ideaId)
    if (command.action === 'archive')
      return this.conversations.whileIdle(conversationIds, busyMessage, () =>
        this.store.update(change)
      )
    await this.projects.executionDirectory(command.projectId)
    await this.conversations.changeContext(conversationIds, busyMessage, change, (state) => {
      const previous = state.ideas.find(({ id }) => id === command.ideaId)?.projectId
      return previous === null || previous === command.projectId
    })
  }

  /** Opens another discussion of an Idea and returns its ID. */
  private async startDiscussion(
    command: Extract<IdeaRequest, { action: 'startDiscussion' }>
  ): Promise<string> {
    const idea = await this.idea(command.ideaId)
    const { conversations } = await this.store.state()
    const title = discussionTitle(
      discussionTitles(idea, conversations),
      command.title ??
        (command.context?.mode === 'independent' ? discussionContextNames.independent : undefined)
    )
    const record: ConversationRecord = {
      ...this.conversations.newDiscussion(title, command.target),
      ...(command.context ? { discussionContext: command.context } : {})
    }
    await this.store.update((state) => addDiscussion(idea.id, record, state))
    await this.conversations.open(record)
    return record.id
  }

  private async changeContext({
    ideaId,
    conversationId,
    context,
    keepMessages
  }: Extract<IdeaRequest, { action: 'changeContext' }>): Promise<void> {
    const idea = await this.idea(ideaId)
    if (idea.archived) throw new UserFacingError('Reopen the Idea before editing it.')
    if (!idea.conversationIds.includes(conversationId))
      throw new UserFacingError('The discussion was not found in this Idea.')
    await this.conversations.changeDiscussionContext(conversationId, context, keepMessages)
  }

  private async idea(id: string): Promise<Idea> {
    const idea = (await this.store.state()).ideas.find((candidate) => candidate.id === id)
    if (!idea) throw new UserFacingError('Idea was not found.')
    return idea
  }
}

function discussionTitles(idea: Idea, conversations: ConversationRecord[]): Set<string> {
  return new Set([
    'Main discussion',
    ...conversations.filter(({ id }) => idea.conversationIds.includes(id)).map(({ title }) => title)
  ])
}

/** The preferred title or a general one, numbered if it is already taken. */
function discussionTitle(taken: Set<string>, preferred?: string): string {
  const base = preferred ?? 'Research chat'
  let title = preferred ?? ''
  for (let index = 1; !title || taken.has(title); index++) {
    const suffix = ` ${index}`
    title = `${base.slice(0, 200 - suffix.length)}${suffix}`
  }
  return title
}
