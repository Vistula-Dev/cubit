import { latestTimelineEntry } from '../../../shared/workItems/workItemTimeline.ts'
import { randomUUID } from 'node:crypto'
import {
  conversationTitleFromPrompt,
  type Conversation,
  type OpenConversationReply,
  type ConversationRequest
} from '../../../shared/conversations.ts'
import { executionInputContext, type ExecutionInput } from '../../../shared/ideas/executionInput.ts'
import {
  canContinuePlanning,
  extractImplementationPlan,
  isPlanningEstimatePending
} from '../../../shared/workItems/planning.ts'
import type { WorkItemData } from '../../../shared/projects.ts'
import type { ProviderId } from '../../../shared/providers.ts'
import { emptySkillMethod } from '../../../shared/skillMethods.ts'
import type { WorkItemTimelineEntryInput } from '../../../shared/workItems/workItemTimeline.ts'
import {
  buildPlanningConversationPrompt,
  planningConversationInstructions
} from '../prompts/planningConversationPrompt.ts'
import { repositoryStatus } from '../../repository/workspaceChanges.ts'
import { UserFacingError, reportUnexpectedError, userMessage } from '../../UserFacingError.ts'
import { appendToTimeline } from '../../workItems/WorkItemRuns.ts'
import { newWorkItem, nextOrdering } from '../../workItems/workItemCommands.ts'
import { canRestartMethod } from '../ConversationMethods.ts'
import { isPlanningConversation, replaceRecord, toRecord } from '../conversationRecords.ts'
import type { RuntimeConversation } from '../RuntimeConversation.ts'
import type { TurnRequest } from '../TurnRequest.ts'
import { SkillMethodError } from '../skills/SkillMethodError.ts'
import { planningContinuity } from './stageContinuity.ts'
import type { WorkflowContext } from './WorkflowContext.ts'

type StartRequest = Omit<Extract<ConversationRequest, { action: 'startPlanning' }>, 'action'>

interface PlanningTask {
  controller: AbortController
  done: Promise<void>
  /** Where the difficulty estimate runs, until it is ready. */
  estimatesOn?: ProviderId
}

const planningRetryPrompt =
  'Please retry the interrupted planning turn. Use our conversation and repository findings so far, resolve any outstanding questions with me, and finish generating the implementation plan using the required framework. Do not implement it.'

/** Binds Conversations to Work Items and runs the Planning Stage. */
export class PlanningWorkflow {
  private readonly tasks = new Map<string, PlanningTask>()
  private readonly recorded = new Set<string>()
  private readonly context: WorkflowContext

  constructor(context: WorkflowContext) {
    this.context = context
  }

  /** Whether an estimate or the first Planning Turn is in progress. */
  isStarting(conversationId: string): boolean {
    return this.tasks.has(conversationId)
  }

  assertNotStarting(conversationId: string): void {
    if (this.isStarting(conversationId)) throw new UserFacingError('Planning is already starting.')
  }

  cancel(conversationId: string): void {
    this.tasks.get(conversationId)?.controller.abort()
  }

  cancelAll(): void {
    for (const { controller } of this.tasks.values()) controller.abort()
  }

  /** Ends the estimates of the Codex process that exited, which would otherwise time out. */
  codexExited(): void {
    for (const { controller, estimatesOn } of this.tasks.values())
      if (estimatesOn === 'codex') controller.abort()
  }

  async flush(): Promise<void> {
    await Promise.all([...this.tasks.values()].map(({ done }) => done))
  }

  /** Creates a Work Item from a Conversation and one of its completed designs. */
  async promote(conversationId: string, turnId: string): Promise<OpenConversationReply> {
    const { sessions, store, directories } = this.context
    const conversation = sessions.require(conversationId).projection()
    const { projectId } = conversation
    if (!projectId)
      throw new UserFacingError(
        'Idea discovery cannot be promoted directly. Review its specification first.'
      )
    if (conversation.workItemId)
      throw new UserFacingError('Conversation is already bound to a Work Item.')
    const objective = conversation.turns[0]?.messages.find(({ role }) => role === 'user')
    const turn = conversation.turns.find(({ id }) => id === turnId)
    const design = turn?.messages.find(({ role }) => role === 'assistant')
    if (!objective || turn?.status !== 'completed' || !design?.content.trim())
      throw new UserFacingError('Choose a completed assistant design.')
    const dirtyFiles = await repositoryStatus(await directories.forConversation(conversation))
    const workItemId = randomUUID()
    const { permission: _permission, ...rest } = toRecord(conversation)
    void _permission
    const promoted = {
      ...rest,
      workItemId,
      updatedAt: new Date().toISOString()
    }
    await store.update((state) => {
      if (!state.projects.some(({ id }) => id === projectId))
        throw new UserFacingError('Project was not found.')
      if (state.conversations.find(({ id }) => id === conversationId)?.workItemId)
        throw new UserFacingError('Conversation is already bound to a Work Item.')
      const item = newWorkItem(
        {
          id: workItemId,
          projectId,
          name: conversationTitleFromPrompt(objective.content),
          description: `## Objective\n\n${objective.content}\n\n## Design\n\n${design.content}`,
          assistanceMode: true,
          ordering: nextOrdering(state.workItems.filter((other) => other.projectId === projectId)),
          promotion: {
            sourceConversationId: conversation.id,
            sourceObjectiveMessageId: objective.id,
            sourceDesignMessageId: design.id,
            dirtyFiles,
            planningResult: { content: design.content, acceptedAt: null }
          }
        },
        'Work Item promoted from Conversation.'
      )
      return {
        ...state,
        conversations: replaceRecord(state.conversations, promoted),
        workItems: [...state.workItems, item]
      }
    })
    const session = sessions.add(sessions.create(projectId, promoted))
    await sessions.announce(session)
    return sessions.reply(session)
  }

  /**
   * Estimates the difficulty and opens the Planning Conversation in the background. A restart
   * already holds the Conversation, so only then may it be changing.
   */
  async start(request: StartRequest, restarting = false): Promise<OpenConversationReply> {
    const { models, sessions, runs } = this.context
    models.require(request.estimateTarget)
    models.require(request.planningTarget)
    const session = await this.bind(request.workItemId)
    if (
      session.active ||
      this.isStarting(session.id) ||
      (!restarting && sessions.isChanging(session.id))
    )
      throw new UserFacingError('Planning is already starting.')
    const runId = randomUUID()
    await runs.claimFor(runId, async () => {
      await session.selectTarget(request.planningTarget)
      await this.record(request.workItemId, {
        type: 'planning_requested',
        description: 'Planning requested.',
        payload: { estimateTarget: request.estimateTarget, planningTarget: request.planningTarget }
      })
    })
    const controller = new AbortController()
    const task: PlanningTask = {
      controller,
      done: Promise.resolve(),
      estimatesOn: request.estimateTarget.providerId
    }
    this.tasks.set(session.id, task)
    runs.describe(runId, () => session.work('estimating', request.estimateTarget.providerId))
    try {
      await sessions.announce(session)
      const reply = await sessions.reply(session)
      task.done = this.run(session, request, runId, controller.signal).catch(reportUnexpectedError)
      return reply
    } catch (error) {
      this.tasks.delete(session.id)
      runs.release(runId)
      throw error
    }
  }

  /** Continues an interrupted or failed Planning Turn without repeating earlier files. */
  async retry(
    conversationId: string,
    expectedTurnId?: string | null
  ): Promise<OpenConversationReply> {
    const { sessions, store, directories, models, methods, diffs, checkouts, dependencies } =
      this.context
    return sessions.change(conversationId, 'Planning is changing. Retry this action.', async () => {
      const session = sessions.get(conversationId)
      if (!session || session.active || this.isStarting(conversationId))
        throw new UserFacingError('A Conversation Turn is already active.')
      await diffs.settled(conversationId)
      const conversation = session.projection()
      const latest = conversation.turns.at(-1)
      if (
        !conversation.workItemId ||
        !isPlanningConversation(conversation) ||
        !latest ||
        (latest.status !== 'failed' && latest.status !== 'interrupted')
      )
        throw new UserFacingError('Planning cannot be retried now.')
      if (expectedTurnId !== undefined && latest.id !== expectedTurnId)
        throw new UserFacingError('Planning already continued in another window.')
      const item = await store.item(conversation.workItemId)
      if (!canContinuePlanning(item))
        throw new UserFacingError(
          'Start planning from the Work Item to generate a difficulty estimate.'
        )
      const target = conversation.target
      if (!target) throw new UserFacingError('Choose an available Model Target.')
      const available = models.require(
        target,
        'The selected Model Target is unavailable. Retry or choose another target.'
      )
      const cwd = await directories.forConversation(conversation)
      const readSkills = methods.skillsReader(session, cwd)
      const pinned =
        item.executionInput?.methods.planning ??
        conversation.turns.findLast((turn) => turn.method)?.method
      const method = await methods.prepare(session, {
        cwd,
        readSkills,
        slot: 'planning',
        pinned
      })
      const turn: TurnRequest = {
        prompt: planningRetryPrompt,
        cwd,
        connect: dependencies.connect,
        permission: 'restricted',
        promptOrigin: 'injected',
        ...methods.turnOptions(session, method, readSkills),
        executionInput: item.executionInput,
        ...planningContinuity(store, item, conversation),
        developerInstructions: planningConversationInstructions,
        contextTokens:
          available.capabilities?.configuredContextTokens ??
          available.capabilities?.maxContextTokens,
        planningIsAbsurd:
          latestTimelineEntry(item.timeline, 'planning_started')?.payload.difficulty === 'absurd'
      }
      await checkouts.use(cwd, session, 'read', () => session.send(turn))
      return sessions.reply(session)
    })
  }

  /** Starts Planning again with the method that is selected now. */
  async restart(session: RuntimeConversation, workItemId: string): Promise<OpenConversationReply> {
    const { store, methods } = this.context
    const conversation = session.projection()
    const item = await store.item(workItemId)
    const previous = latestTimelineEntry(item.timeline, 'planning_requested')
    if (!canRestartMethod(conversation, item) || !previous)
      throw new SkillMethodError('Planning cannot restart at the current Stage.')
    methods.unblock(session.id)
    if (item.executionInput) await this.replacePlanningMethod(session, item.id, item.executionInput)
    return this.start({ workItemId: item.id, ...previous.payload }, true)
  }

  /** Records the outcome of the latest Planning Turn in the timeline of the Work Item. */
  async recordTurn(conversation: Conversation): Promise<void> {
    const turn = conversation.turns.at(-1)
    const { workItemId } = conversation
    if (!workItemId || !isPlanningConversation(conversation) || !turn || turn.runId) return
    await this.recordPlan(conversation)
    if (turn.status === 'failed' || turn.status === 'interrupted')
      await this.recordOnce(workItemId, `${turn.id}:${turn.status}`, {
        agentRunId: turn.id,
        type: 'planning_failed',
        description: 'Planning conversation interrupted.',
        payload: {
          message: turn.error ?? 'Planning was interrupted. Continue the conversation to retry.'
        }
      })
    for (const activity of turn.activities)
      if (activity.type === 'failure' && activity.status === 'failed')
        await this.recordOnce(workItemId, activity.id, {
          agentRunId: turn.id,
          type: 'planning_warning',
          description: 'Planning agent reported a warning.',
          payload: { message: (activity.detail || activity.title).slice(0, 300) }
        })
  }

  async recordPlan(conversation: Conversation): Promise<void> {
    const plan = extractPlanTimelineEntry(conversation)
    if (plan) await this.recordOnce(plan.workItemId, plan.key, plan.entry)
  }

  /** Pure helper for single-pass startup recovery; returns `item` unchanged if already recorded. */
  applyPlanToWorkItem(item: WorkItemData, conversation: Conversation): WorkItemData {
    const plan = extractPlanTimelineEntry(conversation)
    if (!plan || plan.workItemId !== item.id) return item
    this.recorded.add(plan.key)
    return appendIfMissing(item, plan.entry)
  }

  /** Pure helper for single-pass startup recovery; returns `item` unchanged if not pending. */
  recoverInterruptedWorkItem(item: WorkItemData): WorkItemData {
    if (!isPlanningEstimatePending(item)) return item
    return appendIfMissing(item, interruptedPlanningEntry)
  }

  /** Reports estimates that were running when the application closed as failed. */
  async recoverInterrupted(items: readonly WorkItemData[]): Promise<void> {
    for (const item of items)
      if (isPlanningEstimatePending(item)) await this.record(item.id, interruptedPlanningEntry)
  }

  private async bind(workItemId: string): Promise<RuntimeConversation> {
    const { store, sessions } = this.context
    const state = await store.state()
    const item = state.workItems.find(({ id }) => id === workItemId)
    if (!item?.assistanceMode)
      throw new UserFacingError('Only assisted Work Items can open an implementation Conversation.')
    const bound = state.conversations.find(
      (record) => record.workItemId === workItemId && isPlanningConversation(record)
    )
    if (bound) return sessions.require(bound.id)
    const record = {
      ...toRecord(sessions.create(item.projectId).projection()),
      title: item.name,
      titleIsCustom: true,
      workItemId,
      purpose: 'planning' as const
    }
    await store.update((current) => {
      if (!current.workItems.some(({ id, assistanceMode }) => id === workItemId && assistanceMode))
        throw new UserFacingError('Work Item was not found.')
      if (
        current.conversations.some(
          (other) => other.workItemId === workItemId && isPlanningConversation(other)
        )
      )
        throw new UserFacingError('Work Item already has a Conversation.')
      return { ...current, conversations: [...current.conversations, record] }
    })
    const session = sessions.add(sessions.create(record.projectId, record))
    await sessions.announce(session)
    return session
  }

  private async run(
    session: RuntimeConversation,
    request: StartRequest,
    runId: string,
    signal: AbortSignal
  ): Promise<void> {
    const { runs, sessions } = this.context
    try {
      await this.estimateAndSend(session, request, runId, signal)
      if (signal.aborted) await session.stop('user')
      await session.whenFinished()
    } catch (error) {
      await this.record(request.workItemId, {
        type: 'planning_failed',
        description: 'Planning could not complete.',
        payload: {
          message: signal.aborted
            ? 'Planning was cancelled.'
            : userMessage(error, 'The Planning agent could not start. Check its provider.'),
          ...(error instanceof SkillMethodError ? { methodError: true } : {})
        }
      })
    } finally {
      this.tasks.delete(session.id)
      runs.release(runId)
      await sessions.announce(session)
    }
  }

  private async estimateAndSend(
    session: RuntimeConversation,
    request: StartRequest,
    runId: string,
    signal: AbortSignal
  ): Promise<void> {
    const { store, directories, models, methods, runs, checkouts, dependencies } = this.context
    const capabilities = models.find(request.planningTarget)?.capabilities
    const item = await store.item(request.workItemId)
    const cwd = await directories.forConversation(session.projection())
    const method = await methods.prepare(session, {
      cwd,
      slot: 'planning',
      pinned: item.executionInput?.methods.planning
    })
    const estimate = await dependencies.estimateDifficulty(
      {
        cwd,
        workItemName: item.name,
        workItemDescription: item.description + executionInputContext(item.executionInput),
        workItemId: item.id,
        runId,
        target: request.estimateTarget
      },
      signal
    )
    signal.throwIfAborted()
    const task = this.tasks.get(session.id)
    if (task) task.estimatesOn = undefined
    runs.describe(runId, () => session.work('planning'))
    await this.record(item.id, {
      type: 'planning_started',
      description: 'Difficulty estimate ready; planning conversation started.',
      payload: estimate
    })
    const turn: TurnRequest = {
      prompt: buildPlanningConversationPrompt({
        name: item.name,
        description: item.description,
        estimate,
        initialPlan: item.promotion?.planningResult.content
      }),
      cwd,
      connect: dependencies.connect,
      // The estimate took a while, so the installed skills are read again.
      ...methods.turnOptions(session, method, methods.skillsReader(session, cwd)),
      permission: 'restricted',
      newAttempt: true,
      executionInput: item.executionInput,
      ...planningContinuity(store, item, session.projection()),
      promptOrigin: 'injected',
      planningIsAbsurd: estimate.difficulty === 'absurd',
      developerInstructions: planningConversationInstructions,
      contextTokens: capabilities?.configuredContextTokens ?? capabilities?.maxContextTokens
    }
    await checkouts.use(cwd, session, 'read', () => session.send(turn))
  }

  /** A changed method makes a new execution input, so that earlier plans no longer match it. */
  private async replacePlanningMethod(
    session: RuntimeConversation,
    workItemId: string,
    input: ExecutionInput
  ): Promise<void> {
    const { store, methods, directories } = this.context
    const planning = await methods.prepare(session, {
      cwd: await directories.forConversation(session.projection()),
      slot: 'planning'
    })
    const executionInput = {
      ...input,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      methods: { ...input.methods, planning: planning ?? emptySkillMethod('planning') }
    }
    await store.updateItem(workItemId, (current) => {
      if (current.executionInput?.id !== input.id)
        throw new SkillMethodError('The accepted Idea input changed. Retry restarting planning.')
      return { ...current, executionInput }
    })
  }

  private async recordOnce(
    workItemId: string,
    key: string,
    entry: WorkItemTimelineEntryInput
  ): Promise<void> {
    if (this.recorded.has(key)) return
    await this.record(workItemId, entry)
    this.recorded.add(key)
  }

  /** Adds an entry unless an earlier session of the application already recorded it. */
  private async record(workItemId: string, entry: WorkItemTimelineEntryInput): Promise<void> {
    const { store, sessions } = this.context
    await store.updateItem(workItemId, (item) => appendIfMissing(item, entry))
    if (entry.type === 'planning_failed' || entry.type === 'planning_requested')
      await sessions.announceWhere((conversation) => conversation.workItemId === workItemId)
  }
}

const interruptedPlanningEntry: WorkItemTimelineEntryInput = {
  type: 'planning_failed',
  description: 'Planning interrupted by application restart.',
  payload: { message: 'Start planning again to retry the difficulty estimate.' }
}

function extractPlanTimelineEntry(
  conversation: Conversation
): { workItemId: string; key: string; entry: WorkItemTimelineEntryInput } | null {
  const turn = conversation.turns.at(-1)
  const { workItemId } = conversation
  if (
    !workItemId ||
    !isPlanningConversation(conversation) ||
    turn?.status !== 'completed' ||
    turn.runId
  )
    return null
  const payload = turn.implementationPlan ?? extractImplementationPlan(turn.assistantText)
  if (!payload) return null
  return {
    workItemId,
    key: `${turn.id}:implementation_plan_ready`,
    entry: {
      type: 'implementation_plan_ready',
      description: 'Implementation Plan is ready.',
      conversationTurnId: turn.id,
      payload
    }
  }
}

function appendIfMissing(item: WorkItemData, entry: WorkItemTimelineEntryInput): WorkItemData {
  return item.timeline.some((existing) => reportsSame(entry, existing))
    ? item
    : appendToTimeline(item, entry)
}

/** Whether two entries report the same event. One Turn can report several warnings. */
function reportsSame(
  entry: WorkItemTimelineEntryInput,
  existing: WorkItemData['timeline'][number]
): boolean {
  if (entry.type === 'implementation_plan_ready' && existing.type === 'implementation_plan_ready')
    return entry.conversationTurnId === existing.conversationTurnId
  if (!entry.agentRunId || entry.agentRunId !== existing.agentRunId) return false
  return entry.type === 'planning_warning' && existing.type === 'planning_warning'
    ? entry.payload.message === existing.payload.message
    : entry.type === existing.type
}
