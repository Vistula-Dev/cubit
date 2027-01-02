import { UserFacingError, userMessage } from '../UserFacingError.ts'
import { randomUUID } from 'node:crypto'
import {
  type Idea,
  type IdeaReply,
  type IdeaRequest,
  type SpecificationRevision
} from '../../shared/ideas/ideas.ts'
import {
  breakdownIssues,
  type BreakdownRevision,
  type ExecutionMethods,
  type TicketProposal
} from '../../shared/ideas/ideaDelivery.ts'
import {
  executionInputExceedsLimit,
  type ExecutionInput
} from '../../shared/ideas/executionInput.ts'
import { withoutExcludedScope } from '../../shared/ideas/scopeExclusions.ts'
import {
  specificationImpact,
  type SpecificationImpactResult
} from '../../shared/ideas/specificationImpact.ts'
import { isPlanningEstimatePending } from '../../shared/workItems/planning.ts'
import { isConversationTurnActive } from '../../shared/conversations.ts'
import type { WorkItemData } from '../../shared/projects.ts'
import type { ConversationService } from '../conversations/ConversationService.ts'
import type { PersistedAppState } from '../persistence/PersistenceService.ts'
import type { SavedState } from '../persistence/SavedState.ts'
import { appendToTimeline } from '../workItems/WorkItemRuns.ts'
import { newWorkItem, nextOrdering } from '../workItems/workItemCommands.ts'
import type { ActiveGeneration } from './ActiveGeneration.ts'
import type { IdeaGeneration } from './IdeaGeneration.ts'
import {
  discussionBusyMessage,
  discussionIsUnchanged,
  discussionRecords
} from './ideaDiscussion.ts'
import { specificationReadiness } from '../../shared/ideas/specificationReadiness.ts'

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
type Command<Action extends DeliveryRequest['action']> = Extract<
  DeliveryRequest,
  { action: Action }
>
type AdoptCommand = Command<'adoptSpecification'>

const planningBusyMessage = 'Stop active Planning before adopting changed inputs.'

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
/** The reviewed revision without the scope that it leaves out. */
function reviewedSpecification(idea: Idea, revisionId: string): SpecificationRevision {
  const revision = idea.revisions.at(-1)
  if (!revision || revision.id !== revisionId || !revision.reviewedAt)
    throw new UserFacingError('Review the current specification revision first.')
  const { blockers } = specificationReadiness(idea, revision)
  if (blockers.length)
    throw new UserFacingError(
      ['Save and review an updated specification.', ...blockers.map(({ message }) => message)].join(
        '\n'
      )
    )
  return withoutExcludedScope(idea, revision)
}
function validateProposal(
  proposal: BreakdownRevision,
  revision: SpecificationRevision,
  ready: boolean
): void {
  const errors = breakdownIssues(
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
    methods,
    blockerWorkItemIds: ticket.blockers.map((edge) => {
      const id = workItemIds.get(edge.ticketId)
      if (!id) throw new UserFacingError('A code blocker no longer has a Work Item.')
      return id
    }),
    createdAt: new Date().toISOString()
  }
  if (executionInputExceedsLimit(input))
    throw new UserFacingError(
      `“${ticket.title}” carries too much of the specification. Shorten the specification or split the task.`
    )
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
  ordering: number,
  id: string = randomUUID()
): WorkItemData {
  const { title, objective, acceptanceCriteria, exclusions } = input.ticket
  return newWorkItem(
    {
      id,
      projectId,
      name: title,
      description: descriptionHtml(
        `${objective}\n\nAcceptance criteria:\n${acceptanceCriteria.map((text) => `- ${text}`).join('\n')}\n\nExclusions:\n${exclusions}`
      ),
      assistanceMode: true,
      ordering,
      executionInput: input
    },
    'Work Item created from a reviewed specification and breakdown.'
  )
}

/** The breakdown that a new one replaces, if it is still the one the user saw and has no batch. */
function replaceableBreakdown(
  idea: Idea,
  revision: SpecificationRevision,
  baseBreakdownId: string | null
): BreakdownRevision | undefined {
  const previous = idea.breakdowns?.findLast(
    (proposal) => proposal.specificationRevisionId === revision.id
  )
  if ((previous?.id ?? null) !== baseBreakdownId)
    throw new UserFacingError('The breakdown changed. Reload it and retry.')
  if (previous?.batch)
    throw new UserFacingError(
      'This batch was already created. Review specification impact to change derived work.'
    )
  return previous
}

function nextBreakdown(
  idea: Idea,
  revision: SpecificationRevision,
  { content, method }: Pick<BreakdownRevision, 'content' | 'method'>
): BreakdownRevision {
  const proposal: BreakdownRevision = {
    id: randomUUID(),
    number: (idea.breakdowns?.length ?? 0) + 1,
    specificationRevisionId: revision.id,
    content,
    ...(method ? { method } : {}),
    createdAt: new Date().toISOString(),
    reviewedAt: null
  }
  validateProposal(proposal, revision, false)
  return proposal
}

type AdoptedItem = WorkItemData & { executionInput: ExecutionInput }
type ReferenceReplacements = AdoptCommand['replacements']

function missingReplacements(
  impact: SpecificationImpactResult,
  revision: SpecificationRevision,
  replacements: ReferenceReplacements
): string[] {
  const validByRecord = {
    requirement: new Set(revision.content.requirements.map(({ id }) => id)),
    decision: new Set(revision.decisions.map(({ id }) => id))
  }
  const mapByRecord = {
    requirement: replacements?.requirements,
    decision: replacements?.decisions
  }
  return impact.removedReferences.flatMap((removed) => {
    if (!removed.recordId || (removed.record !== 'requirement' && removed.record !== 'decision'))
      return []
    const chosen = mapByRecord[removed.record]?.[removed.recordId]
    return chosen !== undefined && validByRecord[removed.record].has(chosen)
      ? []
      : [removed.oldText]
  })
}

function applyReplacements(
  ticket: TicketProposal,
  revision: SpecificationRevision,
  replacements: ReferenceReplacements
): TicketProposal {
  if (!replacements) return ticket
  const validRequirements = new Set(revision.content.requirements.map(({ id }) => id))
  const validDecisions = new Set(revision.decisions.map(({ id }) => id))
  const replaceIds = (
    ids: string[],
    valid: Set<string>,
    map?: Record<string, string>
  ): string[] => [...new Set(ids.map((id) => (!valid.has(id) && map?.[id] ? map[id] : id)))]
  return {
    ...ticket,
    requirementIds: replaceIds(ticket.requirementIds, validRequirements, replacements.requirements),
    decisionIds: replaceIds(ticket.decisionIds, validDecisions, replacements.decisions)
  }
}

/** The Work Item whose accepted input a reviewed specification may replace. */
function adoptableItem(
  command: AdoptCommand,
  idea: Idea,
  revision: SpecificationRevision,
  state: PersistedAppState
): AdoptedItem {
  const item = state.workItems.find(({ id }) => id === command.workItemId)
  const accepted = item?.executionInput
  if (!item || !accepted || accepted.ideaId !== idea.id || item.projectId !== idea.projectId)
    throw new UserFacingError('This Work Item does not belong to the attached Idea and Project.')
  if (accepted.id !== command.inputId)
    throw new UserFacingError('The accepted input changed. Reload the impact review.')
  const impact = specificationImpact(accepted, revision)
  if (impact.classification === 'unchanged')
    throw new UserFacingError('This Work Item has no changed scope to adopt.')
  if (impact.classification === 'reference_removed') {
    const missing = missingReplacements(impact, revision, command.replacements)
    if (missing.length)
      throw new UserFacingError(
        `A referenced requirement or decision was removed (${missing.join(', ')}). Review a new breakdown or choose an explicit replacement.`
      )
  }
  return { ...item, executionInput: accepted }
}

function hasStarted(item: WorkItemData): boolean {
  return !!item.workspace || item.implementationRuns.length > 0
}

/** The accepted input of a Work Item, renewed from the reviewed specification. */
function renewedInput(
  idea: Idea,
  revision: SpecificationRevision,
  { executionInput: accepted }: AdoptedItem,
  methods: ExecutionMethods,
  replacements?: ReferenceReplacements
): ExecutionInput {
  const proposal = idea.breakdowns?.find(({ id }) => id === accepted.breakdownRevisionId)
  if (!proposal?.batch) throw new UserFacingError('The original batch is unavailable.')
  const workItemIds = new Map(
    proposal.batch.map(({ ticketId, workItemId }) => [ticketId, workItemId])
  )
  return acceptedInput(
    idea,
    revision,
    proposal.id,
    applyReplacements(accepted.ticket, revision, replacements),
    methods,
    workItemIds
  )
}

/** Turns a reviewed specification into a breakdown and that into Work Items. */
export class IdeaDeliveryService {
  private readonly store: SavedState
  private readonly conversations: ConversationService
  private readonly generation: IdeaGeneration

  constructor(store: SavedState, conversations: ConversationService, generation: IdeaGeneration) {
    this.store = store
    this.conversations = conversations
    this.generation = generation
  }

  async request(command: DeliveryRequest): Promise<IdeaReply> {
    try {
      await this.perform(command)
      return { ok: true }
    } catch (error) {
      return { ok: false, error: userMessage(error, 'Idea delivery operation failed.') }
    }
  }

  private perform(command: DeliveryRequest): Promise<void> {
    switch (command.action) {
      case 'cancelGeneration':
        return this.generation.cancel(command.ideaId, command.kind)
      case 'generateBreakdown':
        return this.generation.run(command.ideaId, 'artifact', (active) =>
          this.generateBreakdown(command, active)
        )
      case 'saveBreakdown':
        return this.saveBreakdown(command)
      case 'reviewBreakdown':
        return this.reviewBreakdown(command)
      case 'createBatch':
        return this.createBatch(command)
      case 'adoptSpecification':
        return command.mode === 'adopt' ? this.adopt(command) : this.addFollowUp(command)
    }
  }

  private saveBreakdown(command: Command<'saveBreakdown'>): Promise<void> {
    return this.changeIdea(command.ideaId, (idea) => {
      const revision = reviewedSpecification(idea, command.revisionId)
      const previous = replaceableBreakdown(idea, revision, command.baseBreakdownId)
      const proposal = nextBreakdown(idea, revision, {
        content: command.content,
        method: previous?.method
      })
      return { ...idea, breakdowns: [...(idea.breakdowns ?? []), proposal] }
    })
  }

  private reviewBreakdown(command: Command<'reviewBreakdown'>): Promise<void> {
    return this.changeIdea(command.ideaId, (idea) => {
      const proposal = idea.breakdowns?.at(-1)
      if (!proposal || proposal.id !== command.breakdownId)
        throw new UserFacingError('The breakdown changed. Review the current revision.')
      validateProposal(
        proposal,
        reviewedSpecification(idea, proposal.specificationRevisionId),
        true
      )
      const reviewed = { ...proposal, reviewedAt: proposal.reviewedAt ?? new Date().toISOString() }
      return { ...idea, breakdowns: [...idea.breakdowns!.slice(0, -1), reviewed] }
    })
  }

  private changeIdea(ideaId: string, change: (idea: Idea) => Idea): Promise<void> {
    return this.store.update((state) => replaceIdea(state, change(activeIdea(state, ideaId))))
  }

  private async generateBreakdown(
    command: Command<'generateBreakdown'>,
    active: ActiveGeneration
  ): Promise<void> {
    const owner = activeIdea(await this.store.state(), command.ideaId)
    await this.conversations.flushIdle(owner.conversationIds, discussionBusyMessage)
    const discussed = await this.store.state()
    const idea = activeIdea(discussed, command.ideaId)
    const revision = reviewedSpecification(idea, command.revisionId)
    replaceableBreakdown(idea, revision, command.baseBreakdownId)
    const records = discussionRecords(discussed, idea)
    active.assertActive()
    const drafted = await this.generation.draftBreakdown(active, {
      idea,
      records,
      conversationId: command.conversationId,
      target: command.target
    })
    active.assertActive()
    const proposal = nextBreakdown(idea, revision, drafted)
    await this.conversations.flushIdle(idea.conversationIds, discussionBusyMessage)
    await this.store.update((state) => {
      active.assertActive()
      const current = activeIdea(state, idea.id)
      if (!discussionIsUnchanged(state, idea, records))
        throw new UserFacingError(
          'The Idea changed while generating tickets. Retry using its current revision.'
        )
      return replaceIdea(state, {
        ...current,
        breakdowns: [...(current.breakdowns ?? []), proposal]
      })
    })
  }

  private async createBatch(command: Command<'createBatch'>): Promise<void> {
    const idea = activeIdea(await this.store.state(), command.ideaId)
    const proposal = idea.breakdowns?.find(({ id }) => id === command.breakdownId)
    if (proposal?.batch) return
    if (!proposal || proposal.id !== idea.breakdowns?.at(-1)?.id || !proposal.reviewedAt)
      throw new UserFacingError('Review the current breakdown before creating Work Items.')
    const { projectId } = idea
    if (!projectId) throw new UserFacingError('Attach one Project before creating Work Items.')
    const revision = reviewedSpecification(idea, proposal.specificationRevisionId)
    validateProposal(proposal, revision, true)
    const methods = await this.conversations.ideaAgents.captureExecutionMethods(
      idea,
      command.conversationId
    )
    await this.store.update((state) => {
      const current = activeIdea(state, idea.id)
      if (current.breakdowns?.find(({ id }) => id === proposal.id)?.batch) return state
      if (current.updatedAt !== idea.updatedAt)
        throw new UserFacingError('The Idea changed. Review the current breakdown before creation.')
      if (!state.projects.some(({ id }) => id === projectId))
        throw new UserFacingError('Attach an available Project before creating Work Items.')
      const { tickets } = proposal.content
      const workItemIds = new Map(tickets.map((ticket) => [ticket.id, randomUUID()]))
      const ordering = nextOrdering(state.workItems.filter((item) => item.projectId === projectId))
      const items = tickets.map((ticket, index) =>
        workItemFromInput(
          projectId,
          acceptedInput(idea, revision, proposal.id, ticket, methods, workItemIds),
          ordering + index,
          workItemIds.get(ticket.id)
        )
      )
      const batch = items.map(({ id }, index) => ({ ticketId: tickets[index].id, workItemId: id }))
      return {
        ...replaceIdea(state, {
          ...current,
          breakdowns: current.breakdowns?.map((other) =>
            other.id === proposal.id ? { ...other, batch } : other
          )
        }),
        workItems: [...state.workItems, ...items]
      }
    })
  }

  /** Replaces the input of a Work Item that has not started and discards its earlier plans. */
  private async adopt(command: AdoptCommand): Promise<void> {
    const { methods, conversationIds } = await this.prepareAdoption(command)
    await this.conversations.changeContext(conversationIds, planningBusyMessage, (state) => {
      const idea = activeIdea(state, command.ideaId)
      const revision = reviewedSpecification(idea, command.revisionId)
      const item = adoptableItem(command, idea, revision, state)
      if (hasStarted(item))
        throw new UserFacingError(
          'Started work retains its accepted scope. Create a separate follow-up attempt.'
        )
      if (
        isPlanningEstimatePending(item) ||
        state.conversations.some(
          ({ workItemId, turns }) =>
            workItemId === item.id && isConversationTurnActive(turns.at(-1))
        )
      )
        throw new UserFacingError(planningBusyMessage)
      const adopted = appendToTimeline(
        {
          ...item,
          executionInput: renewedInput(idea, revision, item, methods, command.replacements),
          manualPlanningResult: null,
          promotion: null
        },
        {
          type: 'moved_to_draft',
          description: 'Updated specification inputs adopted; previous plans invalidated.'
        }
      )
      return {
        ...state,
        workItems: state.workItems.map((other) => (other.id === item.id ? adopted : other))
      }
    })
  }

  /** Adds a Work Item for the changed scope of one that has already started. */
  private async addFollowUp(command: AdoptCommand): Promise<void> {
    const { methods, conversationIds } = await this.prepareAdoption(command)
    const change = (state: PersistedAppState): PersistedAppState => {
      const idea = activeIdea(state, command.ideaId)
      const revision = reviewedSpecification(idea, command.revisionId)
      const isCreated = state.workItems.some(
        ({ executionInput }) =>
          executionInput?.supersedesWorkItemId === command.workItemId &&
          executionInput.specificationRevisionId === revision.id
      )
      if (isCreated) return state
      const item = adoptableItem(command, idea, revision, state)
      if (!hasStarted(item))
        throw new UserFacingError('Adopt the new inputs into this unstarted Work Item.')
      const input = {
        ...renewedInput(idea, revision, item, methods, command.replacements),
        supersedesWorkItemId: item.id
      }
      const ordering = nextOrdering(
        state.workItems.filter(({ projectId }) => projectId === item.projectId)
      )
      return {
        ...state,
        workItems: [...state.workItems, workItemFromInput(item.projectId, input, ordering)]
      }
    }
    await this.conversations.whileIdle(conversationIds, planningBusyMessage, () =>
      this.store.update(change)
    )
  }

  private async prepareAdoption(
    command: AdoptCommand
  ): Promise<{ methods: ExecutionMethods; conversationIds: string[] }> {
    const state = await this.store.state()
    const idea = activeIdea(state, command.ideaId)
    reviewedSpecification(idea, command.revisionId)
    return {
      methods: await this.conversations.ideaAgents.captureExecutionMethods(
        idea,
        command.conversationId
      ),
      conversationIds: state.conversations
        .filter(({ workItemId }) => workItemId === command.workItemId)
        .map(({ id }) => id)
    }
  }
}

function replaceIdea(state: PersistedAppState, changed: Idea): PersistedAppState {
  const idea = { ...changed, updatedAt: new Date().toISOString() }
  return { ...state, ideas: state.ideas.map((other) => (other.id === idea.id ? idea : other)) }
}
