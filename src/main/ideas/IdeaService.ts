import { UserFacingError, userMessage } from '../UserFacingError.ts'
import { randomUUID } from 'node:crypto'
import { IdeaConversations } from './IdeaConversations.ts'
import { IdeaGeneration } from './IdeaGeneration.ts'
import { IdeaDeliveryService, isDeliveryRequest } from './IdeaDeliveryService.ts'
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
import type { PersistenceService } from '../persistence/PersistenceService.ts'
import type { ProjectService } from '../projects/ProjectService.ts'
import type { ConversationService } from '../conversations/ConversationService.ts'

export class IdeaService {
  constructor(
    private readonly persistence: PersistenceService,
    private readonly projects: ProjectService,
    conversations: ConversationService
  ) {
    this.conversations = new IdeaConversations(conversations)
    this.generation = new IdeaGeneration(conversations.context)
    this.delivery = new IdeaDeliveryService(persistence, this.conversations, this.generation)
  }

  readonly generation: IdeaGeneration
  private readonly conversations: IdeaConversations
  private readonly delivery: IdeaDeliveryService

  private queue: Promise<unknown> = Promise.resolve()
  private readonly generations = new Map<string, { cancelled: boolean }>()

  request<Request extends IdeaRequest>(input: Request): Promise<IdeaReply<Request['action']>>
  request(input: unknown): Promise<IdeaReply>
  request(input: unknown): Promise<IdeaReply> {
    const parsed = ideaRequestSchema.safeParse(input)
    if (parsed.success && parsed.data.action === 'cancelGeneration')
      for (const [key, generation] of this.generations)
        if (key.startsWith(`${parsed.data.ideaId}:`)) generation.cancelled = true
    if (
      parsed.success &&
      (parsed.data.action === 'generate' ||
        parsed.data.action === 'projectDefaults' ||
        parsed.data.action === 'extract' ||
        parsed.data.action === 'generateBreakdown')
    ) {
      const command = parsed.data
      const key = `${command.ideaId}:${command.action === 'extract' || command.action === 'projectDefaults' ? 'discovery' : 'artifact'}`
      if (this.generations.has(key))
        return Promise.resolve({ ok: false, error: 'Idea generation is already active.' })
      const generation = { cancelled: false }
      this.generations.set(key, generation)
      const assertActive = (): void => {
        if (generation.cancelled) throw new UserFacingError('Idea generation was cancelled.')
      }
      const result =
        command.action === 'generateBreakdown'
          ? this.delivery.request(command, assertActive)
          : this.generate(command, assertActive)
      return result.finally(() => this.generations.delete(key))
    }
    if (parsed.success && isDeliveryRequest(parsed.data)) return this.delivery.request(parsed.data)
    const result = this.queue.then(() => this.execute(input))
    this.queue = result.catch(() => undefined)
    return result
  }

  private async generate(
    command: Extract<IdeaRequest, { action: 'generate' | 'extract' | 'projectDefaults' }>,
    assertActive: () => void
  ): Promise<IdeaReply> {
    try {
      const initial = await this.persistence.load()
      if (!initial.ok) throw new UserFacingError(initial.error.message)
      const owner = initial.value.ideas.find(({ id }) => id === command.ideaId)
      if (!owner) throw new UserFacingError('Idea was not found.')
      await this.conversations.flush(owner.conversationIds)
      const loaded = await this.persistence.load()
      if (!loaded.ok) throw new UserFacingError(loaded.error.message)
      const idea = loaded.value.ideas.find(({ id }) => id === command.ideaId)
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
      const records = loaded.value.conversations.filter(({ id }) =>
        idea.conversationIds.includes(id)
      )
      assertActive()
      const request = {
        idea,
        records,
        conversationId: command.conversationId,
        target: command.target
      }
      const generated =
        command.action === 'generate'
          ? await this.generation.draftSpecification(request)
          : undefined
      const output =
        command.action === 'generate'
          ? {
              generatedContent: generated!.content
            }
          : command.action === 'projectDefaults'
            ? {
                projectDefaults: await this.generation.suggestProject(request)
              }
            : {
                discussionSuggestions: await this.generation.extractDiscussion(request)
              }
      await this.conversations.flush(idea.conversationIds)
      assertActive()
      const current = await this.persistence.load()
      if (!current.ok) throw new UserFacingError(current.error.message)
      if (
        JSON.stringify(current.value.ideas.find(({ id }) => id === idea.id)) !==
          JSON.stringify(idea) ||
        JSON.stringify(
          current.value.conversations.filter(({ id }) => idea.conversationIds.includes(id))
        ) !== JSON.stringify(records)
      )
        throw new UserFacingError(
          'The Idea discussion changed while drafting. Retry using the latest discussion.'
        )
      if (generated) {
        const saved = await this.persistence.update((state) => {
          assertActive()
          if (
            JSON.stringify(state.ideas.find(({ id }) => id === idea.id)) !== JSON.stringify(idea) ||
            JSON.stringify(
              state.conversations.filter(({ id }) => idea.conversationIds.includes(id))
            ) !== JSON.stringify(records)
          )
            throw new UserFacingError(
              'The Idea discussion changed while drafting. Retry using the latest discussion.'
            )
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
        if (!saved.ok) throw new UserFacingError(saved.error.message)
      }
      const final = await this.persistence.load()
      if (!final.ok) throw new UserFacingError(final.error.message)
      return { ok: true, ideas: final.value.ideas, ...output }
    } catch (error) {
      return {
        ok: false,
        error: userMessage(error, 'Specification generation failed.')
      }
    }
  }

  private async execute(input: unknown): Promise<IdeaReply> {
    const parsed = ideaRequestSchema.safeParse(input)
    if (!parsed.success) return { ok: false, error: 'Invalid Idea request.' }
    const command = parsed.data
    if (isDeliveryRequest(command)) return this.delivery.request(command)
    try {
      if (command.action === 'create') {
        if (command.projectId) await this.projects.executionDirectory(command.projectId)
        const title = command.title ?? conversationTitleFromPrompt(command.objective)
        const record = this.conversations.newRecord(title)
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
        const saved = await this.persistence.update((state) => ({
          ok: true,
          value: {
            ...state,
            ideas: [...state.ideas, idea],
            conversations: [...state.conversations, record]
          }
        }))
        if (!saved.ok) throw new UserFacingError(saved.error.message)
        this.conversations.open(record)
      } else if (
        command.action !== 'state' &&
        command.action !== 'generate' &&
        command.action !== 'projectDefaults' &&
        command.action !== 'extract'
      ) {
        if (command.action === 'attach') await this.projects.executionDirectory(command.projectId)
        const state = await this.persistence.load()
        if (!state.ok) throw new UserFacingError(state.error.message)
        const idea = state.value.ideas.find(({ id }) => id === command.ideaId)
        if (!idea) throw new UserFacingError('Idea was not found.')
        const change = async (): Promise<void> => {
          const focused =
            command.action === 'focus'
              ? {
                  ...this.conversations.newRecord(
                    this.researchTitle(idea, state.value, command.title)
                  )
                }
              : undefined
          let refreshed: ConversationRecord[] = []
          const saved = await this.persistence.update((current) => {
            const record = current.ideas.find(({ id }) => id === command.ideaId)
            if (!record) throw new UserFacingError('Idea was not found.')
            const next = structuredClone(record)
            this.apply(command, next, current, focused)
            next.updatedAt = new Date().toISOString()
            const records = current.conversations.map((conversation) => {
              if (command.action !== 'attach' || !next.conversationIds.includes(conversation.id))
                return conversation
              return { ...conversation, provider: { threadId: null, turnId: null } }
            })
            refreshed =
              command.action === 'attach'
                ? records.filter((record) => next.conversationIds.includes(record.id))
                : focused
                  ? [focused]
                  : []
            return {
              ok: true,
              value: {
                ...current,
                ideas: current.ideas.map((record) => (record.id === next.id ? next : record)),
                conversations: focused ? [...records, focused] : records
              }
            }
          })
          if (!saved.ok) throw new UserFacingError(saved.error.message)
          refreshed.forEach((record) => this.conversations.open(record))
        }
        if (command.action === 'attach' || command.action === 'archive')
          await this.conversations.whileIdle(idea.conversationIds, change)
        else await change()
      }
      const state = await this.persistence.load()
      if (!state.ok) throw new UserFacingError(state.error.message)
      return { ok: true, ideas: state.value.ideas }
    } catch (error) {
      return {
        ok: false,
        error: userMessage(error, 'Idea operation failed.')
      }
    }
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
    command: Exclude<
      IdeaRequest,
      | { action: 'state' | 'create' | 'generate' | 'extract' | 'projectDefaults' }
      | import('./IdeaDeliveryService.ts').DeliveryRequest
    >,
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
          validateDiscussionSources(
            command.sources,
            state.conversations.filter(({ id }) => idea.conversationIds.includes(id)),
            'user'
          )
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
        if (
          JSON.stringify(revision.questions) !== JSON.stringify(idea.questions) ||
          revision.decisions.some(
            (decision) =>
              !idea.findings.some(
                (finding) => finding.id === decision.id && finding.status === 'adopted'
              )
          )
        )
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
