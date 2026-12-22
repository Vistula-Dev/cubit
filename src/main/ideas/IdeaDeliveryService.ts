import { UserFacingError, userMessage } from '../UserFacingError.ts'
import { randomUUID } from 'node:crypto'
import {
  ideaReplySchema,
  type Idea,
  type IdeaReply,
  type IdeaRequest,
  type SpecificationRevision
} from '../../shared/ideas.ts'
import {
  validateBreakdown,
  type BreakdownRevision,
  type ExecutionMethods,
  type TicketProposal
} from '../../shared/ideaDelivery.ts'
import { executionInputContext, type ExecutionInput } from '../../shared/executionInput.ts'
import { specificationImpact } from '../../shared/specificationImpact.ts'
import { createWorkItemTimelineEntry } from '../../shared/workItemTimeline.ts'
import { isPlanningEstimatePending } from '../../shared/planning.ts'
import { isConversationTurnActive } from '../../shared/conversations.ts'
import type { WorkItemData } from '../../shared/projects.ts'
import type { PersistedAppState, PersistenceService } from '../persistence/PersistenceService.ts'
import type { IdeaConversations } from './IdeaConversations.ts'
import type { IdeaGeneration } from './IdeaGeneration.ts'

export type DeliveryRequest = Extract<
  IdeaRequest,
  {
    action:
      | 'generateBreakdown'
      | 'saveBreakdown'
      | 'reviewBreakdown'
      | 'createBatch'
      | 'adoptSpecification'
      | 'cancelGeneration'
  }
>
export function isDeliveryRequest(input: IdeaRequest): input is DeliveryRequest {
  return [
    'generateBreakdown',
    'saveBreakdown',
    'reviewBreakdown',
    'createBatch',
    'adoptSpecification',
    'cancelGeneration'
  ].includes(input.action)
}

function activeIdea(state: PersistedAppState, ideaId: string): Idea {
  const idea = state.ideas.find(({ id }) => id === ideaId)
  if (!idea || idea.archived)
    throw new UserFacingError('Open an active Idea before changing its delivery work.')
  return idea
}
function reviewedSpecification(idea: Idea, revisionId: string): SpecificationRevision {
  const revision = idea.revisions.at(-1)
  if (!revision || revision.id !== revisionId || !revision.reviewedAt)
    throw new UserFacingError('Review the current specification revision first.')
  if (
    JSON.stringify(revision.questions) !== JSON.stringify(idea.questions) ||
    revision.decisions.some(
      (decision) =>
        !idea.findings.some((finding) => finding.id === decision.id && finding.status === 'adopted')
    )
  )
    throw new UserFacingError(
      'Decisions or questions changed. Save and review an updated specification.'
    )
  return revision
}
function validateProposal(
  proposal: BreakdownRevision,
  revision: SpecificationRevision,
  ready: boolean
): void {
  const errors = validateBreakdown(
    proposal.content,
    revision.content.requirements.map(({ id }) => id),
    revision.decisions.map(({ id }) => id),
    ready
  )
  if (errors.length) throw new UserFacingError(errors.join(' '))
}
function acceptedInput(
  idea: Idea,
  revision: SpecificationRevision,
  proposalId: string,
  ticket: TicketProposal,
  methods: ExecutionMethods,
  workItemIds: Map<string, string>
): ExecutionInput {
  const input: ExecutionInput = {
    id: randomUUID(),
    ideaId: idea.id,
    specificationRevisionId: revision.id,
    breakdownRevisionId: proposalId,
    ticket: structuredClone(ticket),
    problem: revision.content.problem,
    intendedBehavior: revision.content.intendedBehavior,
    constraints: revision.content.constraints,
    nonGoals: revision.content.nonGoals,
    requirements: structuredClone(
      revision.content.requirements.filter(({ id }) => ticket.requirementIds.includes(id))
    ),
    decisions: structuredClone(
      revision.decisions.filter(({ id }) => ticket.decisionIds.includes(id))
    ),
    methods: structuredClone(methods),
    blockerWorkItemIds: ticket.blockers.map((edge) => {
      const id = workItemIds.get(edge.ticketId)
      if (!id) throw new UserFacingError('A code blocker no longer has a Work Item.')
      return id
    }),
    createdAt: new Date().toISOString()
  }
  executionInputContext(input)
  return input
}
function descriptionHtml(text: string): string {
  return `<p>${text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/\r\n|\r|\n/g, '<br>')}</p>`
}

function workItemFromInput(
  projectId: string,
  input: ExecutionInput,
  id: string,
  ordering: number
): WorkItemData {
  const ticket = input.ticket
  return {
    id,
    projectId,
    name: ticket.title,
    description: descriptionHtml(
      `${ticket.objective}\n\nAcceptance criteria:\n${ticket.acceptanceCriteria.map((text) => `- ${text}`).join('\n')}\n\nExclusions:\n${ticket.exclusions}`
    ),
    assistanceMode: true,
    ordering,
    executionInput: input,
    timeline: [
      createWorkItemTimelineEntry({
        type: 'work_item_created',
        description: 'Work Item created from a reviewed specification and breakdown.'
      })
    ],
    promotion: null,
    manualPlanningResult: null,
    workspace: null,
    implementationRuns: [],
    reviewRuns: []
  }
}

export class IdeaDeliveryService {
  constructor(
    private readonly persistence: PersistenceService,
    private readonly conversations: IdeaConversations,
    private readonly generation: IdeaGeneration
  ) {}

  async request(command: DeliveryRequest, assertActive: () => void = () => {}): Promise<IdeaReply> {
    try {
      if (command.action === 'cancelGeneration') {
        await this.generation.cancel(command.ideaId)
      } else if (command.action === 'generateBreakdown') {
        await this.generate(command, assertActive)
      } else if (command.action === 'createBatch') {
        await this.createBatch(command)
      } else if (command.action === 'adoptSpecification') {
        await this.adopt(command)
      } else {
        const saved = await this.persistence.update((state) => {
          const idea = structuredClone(activeIdea(state, command.ideaId))
          if (command.action === 'saveBreakdown') {
            const revision = reviewedSpecification(idea, command.revisionId)
            const previous = idea.breakdowns?.findLast(
              (proposal) => proposal.specificationRevisionId === revision.id
            )
            if ((previous?.id ?? null) !== command.baseBreakdownId)
              throw new UserFacingError('The breakdown changed. Reload before saving.')
            if (previous?.batch)
              throw new UserFacingError(
                'This batch was already created. Review specification impact to change derived work.'
              )
            const proposal: BreakdownRevision = {
              id: randomUUID(),
              number: (idea.breakdowns?.length ?? 0) + 1,
              specificationRevisionId: revision.id,
              content: command.content,
              createdAt: new Date().toISOString(),
              reviewedAt: null,
              ...(previous?.method ? { method: previous.method } : {})
            }
            validateProposal(proposal, revision, false)
            idea.breakdowns = [...(idea.breakdowns ?? []), proposal]
          } else {
            const proposal = idea.breakdowns?.at(-1)
            if (!proposal || proposal.id !== command.breakdownId)
              throw new UserFacingError('The breakdown changed. Review the current revision.')
            validateProposal(
              proposal,
              reviewedSpecification(idea, proposal.specificationRevisionId),
              true
            )
            proposal.reviewedAt ??= new Date().toISOString()
          }
          idea.updatedAt = new Date().toISOString()
          return {
            ok: true,
            value: { ...state, ideas: state.ideas.map((i) => (i.id === idea.id ? idea : i)) }
          }
        })
        if (!saved.ok) throw new UserFacingError(saved.error.message)
      }
      const loaded = await this.persistence.load()
      if (!loaded.ok) throw new UserFacingError(loaded.error.message)
      return ideaReplySchema.parse({ ok: true, ideas: loaded.value.ideas })
    } catch (error) {
      return {
        ok: false,
        error: userMessage(error, 'Idea delivery operation failed.')
      }
    }
  }

  private async generate(
    command: Extract<DeliveryRequest, { action: 'generateBreakdown' }>,
    assertActive: () => void
  ): Promise<void> {
    const initial = await this.persistence.load()
    if (!initial.ok) throw new UserFacingError(initial.error.message)
    const owner = activeIdea(initial.value, command.ideaId)
    await this.conversations.flush(owner.conversationIds)
    const loaded = await this.persistence.load()
    if (!loaded.ok) throw new UserFacingError(loaded.error.message)
    const idea = activeIdea(loaded.value, command.ideaId)
    const revision = reviewedSpecification(idea, command.revisionId)
    const previous = idea.breakdowns?.findLast(
      (proposal) => proposal.specificationRevisionId === revision.id
    )
    if ((previous?.id ?? null) !== command.baseBreakdownId)
      throw new UserFacingError('The breakdown changed. Reload before generation.')
    if (previous?.batch)
      throw new UserFacingError(
        'This batch was already created. Review specification impact to change derived work.'
      )
    const records = loaded.value.conversations.filter(({ id }) => idea.conversationIds.includes(id))
    assertActive()
    const result = await this.generation.draftBreakdown({
      idea,
      records,
      conversationId: command.conversationId,
      target: command.target
    })
    assertActive()
    const proposal: BreakdownRevision = {
      id: randomUUID(),
      number: (idea.breakdowns?.length ?? 0) + 1,
      specificationRevisionId: revision.id,
      content: result.content,
      ...(result.method ? { method: result.method } : {}),
      createdAt: new Date().toISOString(),
      reviewedAt: null
    }
    validateProposal(proposal, revision, false)
    await this.conversations.flush(idea.conversationIds)
    const saved = await this.persistence.update((state) => {
      assertActive()
      const current = activeIdea(state, idea.id)
      if (
        JSON.stringify(current) !== JSON.stringify(idea) ||
        JSON.stringify(
          state.conversations.filter(({ id }) => idea.conversationIds.includes(id))
        ) !== JSON.stringify(records)
      )
        throw new UserFacingError(
          'The Idea changed while generating tickets. Retry using its current revision.'
        )
      return {
        ok: true,
        value: {
          ...state,
          ideas: state.ideas.map((i) =>
            i.id === idea.id
              ? {
                  ...i,
                  breakdowns: [...(i.breakdowns ?? []), proposal],
                  updatedAt: new Date().toISOString()
                }
              : i
          )
        }
      }
    })
    if (!saved.ok) throw new UserFacingError(saved.error.message)
  }

  private async createBatch(
    command: Extract<DeliveryRequest, { action: 'createBatch' }>
  ): Promise<void> {
    const initial = await this.persistence.load()
    if (!initial.ok) throw new UserFacingError(initial.error.message)
    const idea = activeIdea(initial.value, command.ideaId)
    const proposal = idea.breakdowns?.find(({ id }) => id === command.breakdownId)
    if (proposal?.batch) return
    if (!proposal || proposal.id !== idea.breakdowns?.at(-1)?.id || !proposal.reviewedAt)
      throw new UserFacingError('Review the current breakdown before creating Work Items.')
    if (!idea.projectId) throw new UserFacingError('Attach one Project before creating Work Items.')
    validateProposal(proposal, reviewedSpecification(idea, proposal.specificationRevisionId), true)
    const methods = await this.generation.captureExecutionMethods(idea, command.conversationId)
    const saved = await this.persistence.update((state) => {
      const current = structuredClone(activeIdea(state, idea.id))
      const latest = current.breakdowns?.find(({ id }) => id === command.breakdownId)
      if (latest?.batch) return { ok: true, value: state }
      if (JSON.stringify(current) !== JSON.stringify(idea))
        throw new UserFacingError('The Idea changed. Review the current breakdown before creation.')
      if (
        !latest ||
        !current.projectId ||
        !state.projects.some(({ id }) => id === current.projectId)
      )
        throw new UserFacingError('Attach an available Project before creating Work Items.')
      const revision = reviewedSpecification(current, latest.specificationRevisionId)
      validateProposal(latest, revision, true)
      const mapping = new Map(latest.content.tickets.map((ticket) => [ticket.id, randomUUID()]))
      const order =
        Math.max(
          -1,
          ...state.workItems
            .filter((item) => item.projectId === current.projectId)
            .map((item) => item.ordering)
        ) + 1
      const items = latest.content.tickets.map((ticket, index) =>
        workItemFromInput(
          current.projectId!,
          acceptedInput(current, revision, latest.id, ticket, methods, mapping),
          mapping.get(ticket.id)!,
          order + index
        )
      )
      latest.batch = items.map((item, index) => ({
        ticketId: latest.content.tickets[index].id,
        workItemId: item.id
      }))
      current.updatedAt = new Date().toISOString()
      return {
        ok: true,
        value: {
          ...state,
          ideas: state.ideas.map((i) => (i.id === current.id ? current : i)),
          workItems: [...state.workItems, ...items]
        }
      }
    })
    if (!saved.ok) throw new UserFacingError(saved.error.message)
  }

  private async adopt(
    command: Extract<DeliveryRequest, { action: 'adoptSpecification' }>
  ): Promise<void> {
    const initial = await this.persistence.load()
    if (!initial.ok) throw new UserFacingError(initial.error.message)
    const owner = activeIdea(initial.value, command.ideaId)
    reviewedSpecification(owner, command.revisionId)
    const methods = await this.generation.captureExecutionMethods(owner, command.conversationId)
    const ids = initial.value.conversations
      .filter((c) => c.workItemId === command.workItemId)
      .map((c) => c.id)
    await this.conversations.whileIdle(ids, async () => {
      const saved = await this.persistence.update((state) => {
        const idea = activeIdea(state, command.ideaId)
        const revision = reviewedSpecification(idea, command.revisionId)
        const item = state.workItems.find(({ id }) => id === command.workItemId)
        const previous = item?.executionInput
        if (!item || !previous || previous.ideaId !== idea.id || item.projectId !== idea.projectId)
          throw new UserFacingError(
            'This Work Item does not belong to the attached Idea and Project.'
          )
        if (previous.id !== command.inputId)
          throw new UserFacingError('The accepted input changed. Reload the impact review.')
        const existing = state.workItems.find(
          (candidate) =>
            candidate.executionInput?.supersedesWorkItemId === item.id &&
            candidate.executionInput.specificationRevisionId === revision.id
        )
        if (command.mode === 'followUp' && existing) return { ok: true, value: state }
        if (!specificationImpact(previous, revision))
          throw new UserFacingError('This Work Item has no changed scope to adopt.')
        const started = !!item.workspace || item.implementationRuns.length > 0
        if (command.mode === 'adopt' && started)
          throw new UserFacingError(
            'Started work retains its accepted scope. Create a separate follow-up attempt.'
          )
        if (command.mode === 'followUp' && !started)
          throw new UserFacingError('Adopt the new inputs into this unstarted Work Item.')
        if (
          command.mode === 'adopt' &&
          (isPlanningEstimatePending(item) ||
            state.conversations.some(
              (c) => c.workItemId === item.id && isConversationTurnActive(c.turns.at(-1))
            ))
        )
          throw new UserFacingError('Stop active Planning before adopting changed inputs.')
        if (
          previous.ticket.requirementIds.some(
            (id) => !revision.content.requirements.some((r) => r.id === id)
          ) ||
          previous.ticket.decisionIds.some((id) => !revision.decisions.some((d) => d.id === id))
        )
          throw new UserFacingError(
            'A referenced requirement or decision was removed. Review a new breakdown for the changed scope.'
          )
        const proposal = idea.breakdowns?.find(({ id }) => id === previous.breakdownRevisionId)
        if (!proposal?.batch) throw new UserFacingError('The original batch is unavailable.')
        const mapping = new Map(
          proposal.batch.map(({ ticketId, workItemId }) => [ticketId, workItemId])
        )
        const input = acceptedInput(idea, revision, proposal.id, previous.ticket, methods, mapping)
        const order =
          Math.max(
            -1,
            ...state.workItems.filter((i) => i.projectId === item.projectId).map((i) => i.ordering)
          ) + 1
        let items: WorkItemData[]
        if (command.mode === 'followUp') {
          input.supersedesWorkItemId = item.id
          items = [
            ...state.workItems,
            workItemFromInput(item.projectId, input, randomUUID(), order)
          ]
        } else {
          items = state.workItems.map((i) =>
            i.id === item.id
              ? {
                  ...i,
                  executionInput: input,
                  manualPlanningResult: null,
                  promotion: null,
                  timeline: [
                    ...i.timeline,
                    createWorkItemTimelineEntry({
                      type: 'moved_to_draft',
                      description:
                        'Updated specification inputs adopted; previous plans invalidated.'
                    })
                  ]
                }
              : i
          )
        }
        return {
          ok: true,
          value: {
            ...state,
            workItems: items,
            conversations: state.conversations.map((c) =>
              command.mode === 'adopt' && c.workItemId === item.id
                ? { ...c, provider: { threadId: null, turnId: null } }
                : c
            )
          }
        }
      })
      if (!saved.ok) throw new UserFacingError(saved.error.message)
      if (command.mode === 'adopt') {
        const loaded = await this.persistence.load()
        if (!loaded.ok) throw new UserFacingError(loaded.error.message)
        loaded.value.conversations
          .filter((c) => ids.includes(c.id))
          .forEach((c) => this.conversations.open(c))
      }
    })
  }
}
