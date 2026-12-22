import { UserFacingError, userMessage } from '../UserFacingError.ts'
import { randomUUID } from 'node:crypto'
import type { ActiveGeneration } from './ActiveGeneration.ts'
import { IdeaGeneration } from './IdeaGeneration.ts'
import {
  discussionBusyMessage,
  discussionRecords,
  IdeaDeliveryService,
  isDeliveryRequest,
  type DeliveryRequest
} from './IdeaDeliveryService.ts'
import { specificationIsStale } from './specificationIsStale.ts'
import { specificationHasChanges } from '../../shared/specificationChanges.ts'
import { validateDiscussionSources } from './generateIdeaContent.ts'
import {
  ideaSchema,
  ideaRequestSchema,
  type Idea,
  type IdeaRequest,
  type IdeaSource,
  type IdeaReply
} from '../../shared/ideas.ts'
import { conversationTitleFromPrompt } from '../../shared/conversations.ts'
import type { ConversationRecord } from '../../shared/conversations.ts'
import type { PersistedAppState } from '../persistence/schemas.ts'
import { SavedState } from '../persistence/SavedState.ts'
import type { PersistenceService } from '../persistence/PersistenceService.ts'
import type { ProjectService } from '../projects/ProjectService.ts'
import type { ConversationService } from '../conversations/ConversationService.ts'

type GenerationRequest = Extract<
  IdeaRequest,
  { action: 'generate' | 'extract' | 'projectDefaults' }
>
/** Requests that change the discovery work of an existing Idea. */
type IdeaChange = Exclude<
  IdeaRequest,
  GenerationRequest | DeliveryRequest | { action: 'state' | 'create' }
>

const busyMessage = 'Stop active Idea Turns before changing Project context.'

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
    this.generation = new IdeaGeneration(conversations.generationContext)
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
      command.action === 'generate' ||
      command.action === 'extract' ||
      command.action === 'projectDefaults'
    )
      return this.generate(command)
    const result = this.queue.then(() => this.execute(command))
    this.queue = result
    return result
  }

  private async generate(command: GenerationRequest): Promise<IdeaReply> {
    try {
      const output = await this.generation.run(
        command.ideaId,
        command.action === 'generate' ? 'artifact' : 'discovery',
        (active) => this.generateOutput(command, active)
      )
      return { ok: true, ideas: (await this.store.state()).ideas, ...output }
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
      if (
        JSON.stringify(state.ideas.find(({ id }) => id === idea.id)) !== JSON.stringify(idea) ||
        JSON.stringify(discussionRecords(state, idea)) !== JSON.stringify(records)
      )
        throw new UserFacingError(
          'The Idea discussion changed while drafting. Retry using the latest discussion.'
        )
    }
    const settled = async (): Promise<void> => {
      await this.conversations.flushIdle(idea.conversationIds, discussionBusyMessage)
      assertUnchanged(await this.store.state())
    }
    if (command.action === 'projectDefaults') {
      const projectDefaults = await this.generation.suggestProject(active, request)
      await settled()
      return { projectDefaults }
    }
    if (command.action === 'extract') {
      const discussionSuggestions = await this.generation.extractDiscussion(active, request)
      await settled()
      return { discussionSuggestions }
    }
    const generated = await this.generation.draftSpecification(active, request)
    await settled()
    await this.store.updateOrReject((state) => {
      assertUnchanged(state)
      return {
        ok: true,
        value: {
          ...state,
          ideas: state.ideas.map((record) =>
            record.id === idea.id ? { ...record, generatedSpecification: generated } : record
          )
        }
      }
    })
    return { generatedContent: generated.content }
  }

  /** The Idea and everything that was said in it, once that is saved. */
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
      command.action === 'generate' &&
      (idea.revisions.at(-1)?.id ?? null) !== command.baseRevisionId
    )
      throw new UserFacingError(
        'The specification changed. Reload before drafting from discussion.'
      )
    return { idea, records: discussionRecords(state, idea) }
  }

  private async execute(
    command: IdeaChange | Extract<IdeaRequest, { action: 'state' | 'create' }>
  ): Promise<IdeaReply> {
    try {
      if (command.action === 'create') await this.create(command)
      else if (command.action !== 'state') await this.change(command)
      return { ok: true, ideas: (await this.store.state()).ideas }
    } catch (error) {
      return { ok: false, error: userMessage(error, 'Idea operation failed.') }
    }
  }

  private async create(command: Extract<IdeaRequest, { action: 'create' }>): Promise<void> {
    if (command.projectId) await this.projects.executionDirectory(command.projectId)
    const title = command.title ?? conversationTitleFromPrompt(command.objective)
    const record = this.conversations.newDiscussion(title)
    const now = new Date().toISOString()
    const idea: Idea = {
      id: randomUUID(),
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
    await this.store.updateOrReject((state) => ({
      ok: true,
      value: {
        ...state,
        ideas: [...state.ideas, idea],
        conversations: [...state.conversations, record]
      }
    }))
    this.conversations.open(record)
  }

  private async change(command: IdeaChange): Promise<void> {
    if (command.action === 'attach') await this.projects.executionDirectory(command.projectId)
    const state = await this.store.state()
    const idea = state.ideas.find(({ id }) => id === command.ideaId)
    if (!idea) throw new UserFacingError('Idea was not found.')
    if (command.action === 'attach' || command.action === 'archive')
      await this.conversations.whileIdle(idea.conversationIds, busyMessage, () =>
        this.saveChange(command)
      )
    else if (command.action === 'focus')
      await this.saveChange(
        command,
        this.conversations.newDiscussion(this.researchTitle(idea, state, command.title))
      )
    else await this.saveChange(command)
  }

  /** Saves one change and opens the Conversations that it added or moved to another Project. */
  private async saveChange(command: IdeaChange, focused?: ConversationRecord): Promise<void> {
    let refreshed: ConversationRecord[] = focused ? [focused] : []
    await this.store.updateOrReject((current) => {
      const record = current.ideas.find(({ id }) => id === command.ideaId)
      if (!record) throw new UserFacingError('Idea was not found.')
      const next = structuredClone(record)
      this.apply(command, next, current, focused)
      next.updatedAt = new Date().toISOString()
      let { conversations } = current
      if (command.action === 'attach') {
        // The provider session belongs to the previous directory.
        conversations = conversations.map((conversation) =>
          next.conversationIds.includes(conversation.id)
            ? { ...conversation, provider: { threadId: null, turnId: null } }
            : conversation
        )
        refreshed = conversations.filter(({ id }) => next.conversationIds.includes(id))
      }
      return {
        ok: true,
        value: {
          ...current,
          ideas: current.ideas.map((record) => (record.id === next.id ? next : record)),
          conversations: focused ? [...conversations, focused] : conversations
        }
      }
    })
    refreshed.forEach((record) => this.conversations.open(record))
  }

  private researchTitle(idea: Idea, state: PersistedAppState, preferred?: string): string {
    const titles = new Set(
      state.conversations
        .filter(({ id }) => idea.conversationIds.includes(id))
        .map(({ title }) => title)
    )
    titles.add('Main discussion')
    const base = preferred ?? 'Research chat'
    let title = preferred ?? ''
    let index = 1
    while (!title || titles.has(title)) {
      const suffix = ` ${index++}`
      title = `${base.slice(0, 200 - suffix.length)}${suffix}`
    }
    return title
  }

  private apply(
    command: IdeaChange,
    idea: Idea,
    state: PersistedAppState,
    focused?: ConversationRecord
  ): void {
    if (idea.archived && command.action !== 'archive')
      throw new UserFacingError('Reopen the Idea before editing it.')
    switch (command.action) {
      case 'edit':
        idea.title = command.title
        idea.objective = command.objective
        break
      case 'archive':
        idea.archived = command.archived
        break
      case 'attach':
        if (!state.projects.some(({ id }) => id === command.projectId))
          throw new UserFacingError('Project was not found.')
        if (idea.projectId === command.projectId) break
        if (
          state.workItems.some(
            (item) =>
              item.executionInput?.ideaId === idea.id ||
              item.sourceSpecification?.ideaId === idea.id ||
              (item.promotion && idea.conversationIds.includes(item.promotion.sourceConversationId))
          )
        )
          throw new UserFacingError(
            'This Idea has derived Work Items and cannot be reassociated with another Project.'
          )
        idea.projectId = command.projectId
        break
      case 'focus':
        idea.conversationIds.push(focused!.id)
        break
      case 'propose':
        this.validateSources(command.sources, idea, state)
        idea.findings.push({
          id: randomUUID(),
          text: command.text,
          sources: command.sources,
          status: 'proposed'
        })
        break
      case 'decide': {
        const finding = idea.findings.find(({ id }) => id === command.findingId)
        if (!finding) throw new UserFacingError('Finding was not found.')
        finding.status = command.status
        break
      }
      case 'question':
        idea.questions.push({
          id: randomUUID(),
          text: command.text,
          blocking: command.blocking,
          answer: null
        })
        break
      case 'dismissQuestion':
        idea.dismissedQuestions = [...new Set([...(idea.dismissedQuestions ?? []), command.text])]
        break
      case 'dismissScopeProposal':
        idea.scopeProposals = idea.scopeProposals?.filter(({ id }) => id !== command.proposalId)
        break
      case 'confirmAnswer':
      case 'answer': {
        const question = idea.questions.find(({ id }) => id === command.questionId)
        if (!question) throw new UserFacingError('Question was not found.')
        if (command.action === 'confirmAnswer') {
          if (question.answer)
            throw new UserFacingError(
              'This question was already answered. Refresh the discussion suggestions.'
            )
          validateDiscussionSources(command.sources, discussionRecords(state, idea), 'user')
        }
        question.answer = command.answer
        break
      }
      case 'draft': {
        if ((idea.revisions.at(-1)?.id ?? null) !== command.baseRevisionId)
          throw new UserFacingError('The specification changed. Reload before saving your draft.')
        const ids = command.content.requirements.map(({ id }) => id)
        if (new Set(ids).size !== ids.length)
          throw new UserFacingError('Requirement identities must be unique.')
        const decisions = command.content.decisionIds.map((id) => {
          const finding = idea.findings.find(
            (finding) => finding.id === id && finding.status === 'adopted'
          )
          if (!finding)
            throw new UserFacingError('Specifications may reference only human-adopted decisions.')
          return { id: finding.id, text: finding.text, sources: finding.sources }
        })
        this.validateSources(
          [
            ...command.content.sources,
            ...command.content.requirements.flatMap(({ sources }) => sources)
          ],
          idea,
          state
        )
        if (!specificationHasChanges(command.content, idea, idea.revisions.at(-1)))
          throw new UserFacingError('No specification changes to save.')
        idea.revisions.push({
          id: randomUUID(),
          number: idea.revisions.length + 1,
          content: command.content,
          questions: structuredClone(idea.questions),
          decisions: structuredClone(decisions),
          createdAt: new Date().toISOString(),
          reviewedAt: null,
          ...(idea.generatedSpecification?.method
            ? { method: idea.generatedSpecification.method }
            : {})
        })
        delete idea.generatedSpecification
        break
      }
      case 'review': {
        const revision = idea.revisions.at(-1)
        if (!revision || revision.id !== command.revisionId)
          throw new UserFacingError('The specification changed. Review the current revision.')
        if (specificationIsStale(revision, idea))
          throw new UserFacingError(
            'Questions or decisions changed. Save a new specification revision before reviewing.'
          )
        if (revision.questions.some((question) => question.blocking && !question.answer))
          throw new UserFacingError(
            'Answer all blocking questions before reviewing the specification.'
          )
        revision.reviewedAt ??= new Date().toISOString()
        break
      }
    }
    ideaSchema.parse(idea)
  }

  private validateSources(sources: IdeaSource[], idea: Idea, state: PersistedAppState): void {
    for (const source of sources) {
      const conversation = state.conversations.find(({ id }) => id === source.conversationId)
      const turn = conversation?.turns.find(({ id }) => id === source.turnId)
      const message = turn?.messages.find(({ id }) => id === source.messageId)
      if (
        !idea.conversationIds.includes(source.conversationId) ||
        !message ||
        turn?.status !== 'completed'
      )
        throw new UserFacingError('Evidence must reference a completed message in this Idea.')
    }
  }
}
