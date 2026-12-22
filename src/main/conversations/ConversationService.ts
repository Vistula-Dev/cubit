import { generateReviewChanges } from './generateReviewChanges.ts'
import {
  buildReviewPrompt,
  reviewConversationInstructions
} from '../agents/reviewConversationPrompt.ts'
import { discoverProjectStandards, resolveStandardFile } from '../projects/projectStandards.ts'
import { GitHubWorkspace } from '../integrations/github/GitHubWorkspace.ts'
import { generateCommitMessage } from './generateCommitMessage.ts'
import { generateBreakdown } from '../ideas/generateBreakdown.ts'
import { generateProjectDefaults } from '../ideas/generateProjectDefaults.ts'
import type { IdeaProjectDefaults } from '../../shared/ideas.ts'
import { executionInputContext, type ExecutionInput } from '../../shared/executionInput.ts'
import type { BreakdownContent, ExecutionMethods } from '../../shared/ideaDelivery.ts'
import { generateSpecification } from '../ideas/generateSpecification.ts'
import { extractDiscussion } from '../ideas/extractDiscussion.ts'
import type { IdeaGenerationInput } from '../ideas/generateIdeaContent.ts'
import {
  canContinuePlanning,
  extractImplementationPlan,
  getPlanningProposal,
  getSavedPlans,
  isPlanningEstimatePending
} from '../../shared/planning.ts'
import {
  buildPlanningConversationPrompt,
  planningConversationInstructions
} from '../agents/planningConversationPrompt.ts'
import type { DifficultyEstimate } from '../../shared/difficultyEstimate.ts'
import type { ConversationModelTarget, ConversationRequest } from '../../shared/conversations.ts'
import { execFile } from 'node:child_process'
import { mergeLocalReview } from './mergeLocalReview.ts'
import type { Idea, SpecificationContent, IdeaDiscussionSuggestions } from '../../shared/ideas.ts'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative, resolve, isAbsolute, sep } from 'node:path'
import { promisify } from 'node:util'
import { z } from 'zod'
import { getAttachmentPolicy, validateAttachments } from '../../shared/attachmentPolicy.ts'
import {
  conversationTitleFromPrompt,
  conversationEventSchema,
  conversationReplySchema,
  conversationRequestSchema,
  isConversationTurnActive,
  type Conversation,
  type AvailableModelTarget,
  type ConversationEvent,
  type ConversationReply,
  type ConversationRecord,
  type ConversationSkill,
  type ConversationSkillsEvent
} from '../../shared/conversations.ts'
import { skillsListSchema } from '../providers/protocol.ts'
import type { PersistenceResult } from '../persistence/AtomicJsonFile.ts'
import type { PersistenceService } from '../persistence/PersistenceService.ts'
import {
  createWorkItemTimelineEntry,
  getCurrentWorkItemTimeline,
  type WorkItemTimelineEntryInput
} from '../../shared/workItemTimeline.ts'
import { CodexConversation, type CodexConnection } from './CodexConversation.ts'
import {
  citationThreadSchema,
  missingSearchCitations,
  recoverSearchCitations
} from './recoverSearchCitations.ts'
import type { ExecutionProfile, ImplementationRun } from '../../shared/implementationRuns.ts'
import type { ProjectData, WorkItemData } from '../../shared/projects.ts'
import { CheckRunner } from '../checks/CheckRunner.ts'
import type { CheckResult, ProjectCheck } from '../../shared/checks.ts'
import { getReviewChecks, reviewNeedsImplementationChanges } from '../../shared/review.ts'
import { getWorkItemLifecycle } from '../../shared/workItemLifecycle.ts'
import { SkillMethods, skillIdentity } from './SkillMethods.ts'
import { SkillMethodError } from './SkillMethodError.ts'
import { WorkspaceGitError } from './WorkspaceGitError.ts'
import { runtimeSkillTools } from './runtimeSkillTools.ts'
import {
  presetSteps,
  methodInputs,
  emptySkillMethod,
  type SkillMethod,
  type SkillPreset,
  type SkillSlot
} from '../../shared/skillMethods.ts'

interface ConversationSkillCacheEntry {
  projectId: string
  directory: string
  skills: Array<ConversationSkill & { path: string }>
  target: Conversation['target']
}

/** Everything a Conversation needs from the rest of the application. */
export interface ConversationDependencies {
  persistence: PersistenceService
  executionDirectory: (projectId: string) => Promise<string>
  workItemDirectory: (workItemId: string) => Promise<string>
  prepareWorkItemDirectory: (workItemId: string) => Promise<string>
  beforeWorkItemExecution: (workItemId: string) => Promise<void>
  connect: (signal: AbortSignal, target: Conversation['target']) => Promise<CodexConnection>
  targets: () => AvailableModelTarget[]
  defaultTarget: () => Conversation['target']
  preferredTarget: (
    key: 'git.commitMessageTarget' | 'ideas.discussionTarget'
  ) => Conversation['target']
  estimateDifficulty: (
    input: {
      cwd: string
      workItemName: string
      workItemDescription: string
      workItemId: string
      runId: string
      target: ConversationModelTarget
    },
    signal: AbortSignal
  ) => Promise<DifficultyEstimate>
  claimRun: (runId: string) => void
  releaseRun: (runId: string) => void
  emit: (event: ConversationEvent) => void
  emitSkills: (event: ConversationSkillsEvent) => void
}

export class ConversationService {
  private readonly ideaGenerators = new Map<
    string,
    { generator?: CodexConversation; cancelled: boolean }
  >()
  private readonly skillTools = new WeakMap<ConversationSkill[], string[]>()
  private readonly skillMethods = new SkillMethods((catalog) => this.skillTools.get(catalog) ?? [])
  private readonly methodBlockedConversations = new Set<string>()
  private readonly recordedPlanningEvents = new Set<string>()
  private readonly planningTasks = new Map<
    string,
    { controller: AbortController; done: Promise<void> }
  >()
  private readonly reviewControllers = new Map<string, AbortController>()
  private readonly reviewTasks = new Map<string, Promise<void>>()
  private readonly checkRunner = new CheckRunner()
  private readonly conversations = new Map<string, CodexConversation>()
  private readonly citationRecovery = new Set<string>()
  private readonly citationRecoveryCompleted = new Set<string>()
  private readonly implementationDeadlines = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly recordedActivityIds = new Set<string>()
  private readonly runTransitions = new Set<string>()
  private readonly turnDiffTasks = new Map<string, Promise<void>>()
  private readonly settledTurns = new Set<string>()
  private readonly skillCache = new Map<string, ConversationSkillCacheEntry>()
  private readonly skillProcesses = new WeakSet<CodexConnection['process']>()

  private readonly persistence: PersistenceService
  private loadFailure: string | null = null

  constructor(private readonly dependencies: ConversationDependencies) {
    this.persistence = dependencies.persistence
  }

  private recoverCitations(conversation: Conversation): void {
    const threadId = conversation.provider.threadId
    if (
      !threadId ||
      conversation.turns.some(isConversationTurnActive) ||
      !conversation.turns.some(missingSearchCitations) ||
      this.citationRecovery.has(conversation.id) ||
      this.citationRecoveryCompleted.has(conversation.id)
    )
      return
    const owner = this.conversations.get(conversation.id)
    if (!owner) return
    this.citationRecovery.add(conversation.id)
    void (async () => {
      try {
        const connection = await this.dependencies.connect(
          new AbortController().signal,
          conversation.target
        )
        const thread = await connection.process.request(
          'thread/read',
          { threadId, includeTurns: true },
          citationThreadSchema
        )
        if (this.conversations.get(conversation.id) !== owner) return
        for (const { turnId, results } of recoverSearchCitations(conversation, thread))
          await owner.restoreSearchResults(turnId, results)
        this.citationRecoveryCompleted.add(conversation.id)
      } catch {
        // The conversation remains readable if the provider or its history is unavailable.
      } finally {
        this.citationRecovery.delete(conversation.id)
      }
    })()
  }

  /** Restores saved Conversations. A failure is also reported by every later request. */
  async load(): Promise<PersistenceResult<void>> {
    const result = await this.restore()
    this.loadFailure = result.ok ? null : result.error.message
    return result
  }

  private async restore(): Promise<PersistenceResult<void>> {
    const result = await this.persistence.load()
    if (!result.ok) return result
    const interruptedRunIds = new Set(
      result.value.conversations.flatMap((record) => {
        const turn = record.turns.at(-1)
        return turn?.runId && isConversationTurnActive(turn) ? [turn.runId] : []
      })
    )
    const canRestoreOrphans = result.value.projects.length === 0
    try {
      const orphaned = new Set(
        result.value.conversations
          .filter(
            (record) =>
              record.workItemId &&
              !result.value.workItems.some(({ id }) => id === record.workItemId)
          )
          .map(({ id }) => id)
      )
      if (orphaned.size) {
        const removed = await this.persistence.update((state) => ({
          ok: true,
          value: {
            ...state,
            conversations: state.conversations.filter(({ id }) => !orphaned.has(id))
          }
        }))
        if (!removed.ok) return removed
        for (const id of orphaned) {
          this.conversations.get(id)?.dispose()
          this.conversations.delete(id)
          void this.persistence.deleteAttachments(id).catch(() => undefined)
        }
      }
      for (const record of result.value.conversations) {
        if (orphaned.has(record.id)) continue
        if (
          record.projectId &&
          !canRestoreOrphans &&
          !result.value.projects.some(({ id }) => id === record.projectId)
        )
          continue
        const recovered = recover(record)
        const conversation = this.create(recovered.projectId, recovered)
        this.conversations.set(recovered.id, conversation)
        if (recovered !== record) await this.persist(conversation.projection())
        await this.recordImplementationPlan(conversation.projection())
      }
      const recoveredReviews = await this.persistence.update((state) => ({
        ok: true,
        value: {
          ...state,
          workItems: state.workItems.map((item) => ({
            ...item,
            reviewRuns: item.reviewRuns.map((run) =>
              run.status === 'starting' ||
              (run.status === 'active' && interruptedRunIds.has(run.id))
                ? { ...run, status: 'failed' as const, finishedAt: new Date().toISOString() }
                : run
            )
          }))
        }
      }))
      if (!recoveredReviews.ok) return recoveredReviews
      for (const item of result.value.workItems)
        if (isPlanningEstimatePending(item))
          await this.appendPlanningEvent(item.id, {
            type: 'planning_failed',
            description: 'Planning interrupted by application restart.',
            payload: { message: 'Start planning again to retry the difficulty estimate.' }
          })
      if (
        result.value.workItems.some((item) =>
          item.implementationRuns.some(
            (run) =>
              run.status === 'starting' ||
              (run.status === 'active' && interruptedRunIds.has(run.id))
          )
        )
      ) {
        const recoveredRuns = await this.persistence.update((state) => ({
          ok: true,
          value: {
            ...state,
            workItems: state.workItems.map((item) => ({
              ...item,
              ...(item.implementationRuns.some(
                (run) =>
                  run.status === 'starting' ||
                  (run.status === 'active' && interruptedRunIds.has(run.id))
              )
                ? {
                    timeline: [
                      ...item.timeline,
                      createWorkItemTimelineEntry({
                        agentRunId: item.implementationRuns.find(
                          (run) =>
                            run.status === 'starting' ||
                            (run.status === 'active' && interruptedRunIds.has(run.id))
                        )?.id,
                        type: 'implementation_error',
                        description: 'Implementation Run failed after application restart.',
                        payload: {
                          message: 'Implementation Run interrupted by application restart.',
                          terminal: true
                        }
                      })
                    ]
                  }
                : {}),
              implementationRuns: item.implementationRuns.map((run) =>
                run.status === 'starting' ||
                (run.status === 'active' && interruptedRunIds.has(run.id))
                  ? { ...run, status: 'failed' as const, finishedAt: new Date().toISOString() }
                  : run
              )
            }))
          }
        }))
        if (!recoveredRuns.ok) throw new Error(recoveredRuns.error.message)
      }
    } catch {
      return {
        ok: false,
        error: { code: 'write_failed', message: 'Could not restore persisted Conversations.' }
      }
    }
    return { ok: true, value: undefined }
  }

  async request(input: unknown): Promise<ConversationReply> {
    const parsed = conversationRequestSchema.safeParse(input)
    if (!parsed.success)
      return conversationReplySchema.parse({ ok: false, error: 'Invalid Conversation request.' })
    if (this.loadFailure)
      return conversationReplySchema.parse({ ok: false, error: this.loadFailure })
    const request = parsed.data

    if (request.action === 'listSkills') {
      const conversation =
        'conversationId' in request ? this.conversations.get(request.conversationId) : undefined
      if ('conversationId' in request && !conversation)
        return conversationReplySchema.parse({ ok: false, error: 'Conversation was not found.' })
      const projectId = conversation?.id ?? ('projectId' in request ? request.projectId : '')
      try {
        const target =
          conversation?.projection().target ?? ('target' in request ? request.target : undefined)
        const skills = publicSkills(
          await this.loadSkills(
            projectId,
            target,
            false,
            conversation ? await this.conversationDirectory(conversation.projection()) : undefined
          )
        )
        return conversationReplySchema.parse({ ok: true, conversation: null, skills })
      } catch {
        return conversationReplySchema.parse({ ok: false, error: 'Skills could not be loaded.' })
      }
    }

    if (request.action === 'list') {
      const conversations = this.recent(request.projectId)
      return conversationReplySchema.parse({
        ok: true,
        conversation: conversations[0] ?? null,
        conversations
      })
    }

    if (request.action === 'read') {
      const conversation =
        'projectId' in request
          ? this.recent(request.projectId)[0]
          : this.conversations.get(request.conversationId)?.projection()
      if (conversation) setTimeout(() => this.recoverCitations(conversation), 0)
      return conversationReplySchema.parse({
        ok: true,
        conversation: conversation ? await this.withRun(conversation) : null,
        planningAccepted: conversation ? await this.planningAccepted(conversation) : undefined
      })
    }

    if (request.action === 'readAttachment') {
      const turn = this.conversations
        .get(request.conversationId)
        ?.projection()
        .turns.find(({ id }) => id === request.turnId)
      const name = turn?.attachmentNames[request.index]
      if (!name)
        return conversationReplySchema.parse({ ok: false, error: 'Attachment is unavailable.' })
      try {
        const data = await this.persistence.readAttachment(
          request.conversationId,
          request.turnId,
          request.index
        )
        return conversationReplySchema.parse({
          ok: true,
          conversation: null,
          attachment: { name, mimeType: turn.attachmentMimeTypes[request.index] ?? '', data }
        })
      } catch {
        return conversationReplySchema.parse({ ok: false, error: 'Attachment is unavailable.' })
      }
    }

    if (request.action === 'gitContext') {
      try {
        const state = await this.persistence.load()
        if (!state.ok) throw new Error(state.error.message)
        const workItem = state.value.workItems.find(
          ({ id, projectId }) => id === request.workItemId && projectId === request.projectId
        )
        if (request.workItemId && !workItem) throw new Error('Work Item was not found.')
        const cwd = workItem?.workspace
          ? await this.dependencies.workItemDirectory(workItem.id)
          : await this.dependencies.executionDirectory(request.projectId)
        const currentBranch = (
          await executeFile('git', ['branch', '--show-current'], { cwd, windowsHide: true })
        ).stdout.trim()
        const primaryBranch = workItem?.workspace?.branch ?? currentBranch
        const branches = (
          await executeFile('git', ['for-each-ref', '--format=%(refname:short)', 'refs/heads'], {
            cwd,
            windowsHide: true
          })
        ).stdout
          .trim()
          .split(/\r?\n/)
          .filter(Boolean)
        return conversationReplySchema.parse({
          ok: true,
          conversation: null,
          gitContext: {
            worktree: cwd,
            worktreeLabel: workItem?.workspace ? workItem.name : 'Current checkout',
            currentBranch,
            primaryBranch,
            branches: await Promise.all(
              branches.map(async (name) => ({
                name,
                owned:
                  name === primaryBranch ||
                  (await branchDescendsFrom(
                    cwd,
                    workItem?.workspace?.baseCommit ?? primaryBranch,
                    name
                  ))
              }))
            )
          }
        })
      } catch {
        return conversationReplySchema.parse({ ok: false, error: 'Git branches are unavailable.' })
      }
    }

    try {
      if (
        [
          'startPlanning',
          'acceptPlanning',
          'resumeImplementation',
          'restartMethod',
          'send',
          'rerunChecks',
          'finishImplementation',
          'prepareReview',
          'completeReview',
          'retryReview',
          'generateReviewChanges',
          'applyReviewChanges'
        ].includes(request.action)
      ) {
        const workItemId =
          'workItemId' in request
            ? request.workItemId
            : 'conversationId' in request
              ? this.conversations.get(request.conversationId)?.projection().workItemId
              : null
        if (workItemId) await this.dependencies.beforeWorkItemExecution(workItemId)
      }
      if (
        request.action === 'readPreset' ||
        request.action === 'selectPresetSkill' ||
        request.action === 'selectPreset'
      )
        return await this.presetRequest(request)
      if (request.action === 'restartMethod')
        return await this.restartMethod(request.conversationId)
      if (request.action === 'startPlanning') return await this.startPlanning(request)
      if (request.action === 'promote')
        return await this.promote(request.conversationId, request.turnId)
      if (request.action === 'bindWorkItem') return await this.bindWorkItem(request.workItemId)
      if (request.action === 'acceptPlanning')
        return await this.acceptPlanning(request.conversationId, request.proposalId, request.target)
      if (request.action === 'resumeImplementation') {
        if (this.runTransitions.has(request.conversationId))
          throw new Error('Implementation is changing. Retry this action.')
        this.runTransitions.add(request.conversationId)
        try {
          return await this.resumeImplementation(request.conversationId)
        } finally {
          this.runTransitions.delete(request.conversationId)
        }
      }
      if (request.action === 'implementationChanges') {
        const conversation = this.conversations.get(request.conversationId)?.projection()
        if (!conversation?.workItemId || conversation.purpose !== 'implementation')
          throw new Error('Implementation was not found.')
        const cwd = await this.dependencies.workItemDirectory(conversation.workItemId)
        const item = await this.planningWorkItem(conversation.workItemId)
        const changes = await repositoryChanges(cwd, item.workspace!.baseCommit)
        return conversationReplySchema.parse({
          ok: true,
          conversation: await this.withRun(conversation),
          diff: [changes.committedDiff, changes.workingTreeDiff].filter(Boolean).join('\n'),
          hasChanges: (await repositoryChanges(cwd, 'HEAD')).changedFiles.length > 0
        })
      }
      if (request.action === 'finishImplementation')
        return await this.finishImplementation(request.conversationId, request.target)
      if (request.action === 'prepareReview' || request.action === 'completeReview')
        return await this.prepareReview(request.conversationId, request.action === 'completeReview')
      if (request.action === 'retryReview') return await this.retryReview(request.conversationId)
      if (request.action === 'generateReviewChanges' || request.action === 'applyReviewChanges')
        return await this.postReviewChanges(
          request.conversationId,
          request.action === 'applyReviewChanges' ? request.prompt : undefined
        )
      if (request.action === 'rerunChecks') {
        const itemId = this.conversations.get(request.conversationId)?.projection().workItemId
        const review = itemId && this.reviewConversation(itemId)
        if (!review) throw new Error('Accept implementation before rerunning Review checks.')
        return await this.retryReview(review.id)
      }
      const conversation: CodexConversation | undefined =
        'conversationId' in request
          ? this.conversations.get(request.conversationId)
          : this.create(request.projectId, undefined, request.target)
      if (!conversation)
        return conversationReplySchema.parse({
          ok: false,
          error: 'Conversation was not found.'
        })
      if (request.action === 'send') {
        if (conversation.active) throw new Error('A Conversation Turn is already active.')
        if (this.runTransitions.has(conversation.id))
          throw new Error('Implementation Run is changing. Retry this action.')
        this.runTransitions.add(conversation.id)
        try {
          await this.turnDiffTasks.get(conversation.id)
          const current = conversation.projection()
          if (current.sourceIdeaId)
            throw new SkillMethodError(
              'Generation method history is read-only. Continue the original Idea Conversation.'
            )
          if (current.purpose === 'review')
            return await this.sendReviewFollowUp(conversation, request)
          const idea = await this.ideaForConversation(current.id)
          if (idea?.archived) throw new Error('Reopen this Idea before continuing discovery.')
          if (idea && request.branch)
            throw new Error('Idea discovery uses the attached Project checkout read-only.')
          const run = (await this.withRun(current)).implementationRun
          const governed = current.purpose === 'implementation' ? run : null
          if (current.purpose === 'implementation' && !governed)
            throw new Error('Implementation is unavailable.')
          if (governed && request.permission === 'restricted')
            throw new Error('Implementation requires write permission.')
          if (governed && current.turns.at(-1)?.runId !== governed.id)
            throw new Error('Implementation Run cannot be continued from this Conversation.')
          const selected = governed?.profile.target ?? current.target
          const target =
            selected &&
            this.dependencies
              .targets()
              .find(
                ({ providerId, modelId }) =>
                  providerId === selected.providerId && modelId === selected.modelId
              )
          if (selected && !target)
            throw new Error(
              'The selected Model Target is unavailable. Retry or choose another target.'
            )
          if (selected?.effort && !target?.efforts?.includes(selected.effort))
            throw new Error('Choose a supported reasoning effort.')
          const attachmentPolicy = getAttachmentPolicy(target?.capabilities)
          const attachmentError = validateAttachments(
            (request.attachments ?? []).map((attachment) => ({
              name: attachment.name,
              mimeType: attachment.mimeType,
              size: Buffer.byteLength(attachment.data, 'base64')
            })),
            attachmentPolicy
          )
          if (attachmentError)
            return conversationReplySchema.parse({
              ok: false,
              error: attachmentError.slice(0, 300)
            })
          const wasRegistered = this.conversations.get(conversation.id) === conversation
          const linkedState = current.workItemId ? await this.persistence.load() : undefined
          if (linkedState && !linkedState.ok) throw new Error(linkedState.error.message)
          const linkedWorkItem = linkedState?.ok
            ? linkedState.value.workItems.find(({ id }) => id === current.workItemId)
            : undefined
          if (this.planningTasks.has(conversation.id))
            throw new Error('Planning is already starting.')
          if (linkedWorkItem && !governed && !canContinuePlanning(linkedWorkItem))
            throw new Error('Start planning from the Work Item to generate a difficulty estimate.')
          let cwd = governed
            ? await this.checkImplementationReadiness(current.workItemId!)
            : linkedWorkItem?.workspace
              ? await this.dependencies.workItemDirectory(current.workItemId!)
              : await this.conversationDirectory(conversation.projection())
          const planning = Boolean(linkedWorkItem && !governed)
          const planningEstimate = linkedWorkItem?.timeline.findLast(
            ({ type }) => type === 'planning_started'
          )
          const permission =
            planning || idea
              ? 'restricted'
              : (request.permission ?? (governed ? 'allowAll' : 'restricted'))
          let temporaryWorktree: string | undefined
          if (request.branch) {
            const currentBranch = (
              await executeFile('git', ['branch', '--show-current'], { cwd, windowsHide: true })
            ).stdout.trim()
            // Only verify other branches: the current one may be unborn in a repository without commits.
            if (request.branch !== currentBranch)
              await executeFile('git', ['show-ref', '--verify', `refs/heads/${request.branch}`], {
                cwd,
                windowsHide: true
              })
            if (request.branch !== currentBranch && permission === 'restricted') {
              temporaryWorktree = await mkdtemp(join(tmpdir(), 'cubit-branch-'))
              await rm(temporaryWorktree, { recursive: true })
              await executeFile(
                'git',
                ['worktree', 'add', '--detach', temporaryWorktree, request.branch],
                { cwd, windowsHide: true }
              )
              cwd = temporaryWorktree
            } else if (request.branch !== currentBranch) {
              const primary = linkedWorkItem?.workspace?.branch ?? currentBranch
              const owned =
                request.branch === primary ||
                (await branchDescendsFrom(
                  cwd,
                  linkedWorkItem?.workspace?.baseCommit ?? primary,
                  request.branch
                ))
              if (!owned && !request.confirmUnownedBranch)
                throw new Error('Switching to an unowned branch requires confirmation.')
              await executeFile('git', ['switch', request.branch], { cwd, windowsHide: true })
              if (!owned && linkedWorkItem?.workspace) {
                const saved = await this.persistence.update((state) => ({
                  ok: true,
                  value: {
                    ...state,
                    workItems: state.workItems.map((item) =>
                      item.id === linkedWorkItem.id && item.workspace
                        ? {
                            ...item,
                            workspace: {
                              ...item.workspace,
                              approvedBranches: [
                                ...new Set([
                                  ...(item.workspace.approvedBranches ?? []),
                                  request.branch!
                                ])
                              ]
                            }
                          }
                        : item
                    )
                  }
                }))
                if (!saved.ok) {
                  await executeFile('git', ['switch', currentBranch], { cwd, windowsHide: true })
                  throw new Error(saved.error.message)
                }
              }
            }
          }
          if (wasRegistered && this.conversations.get(conversation.id) !== conversation)
            return conversationReplySchema.parse({
              ok: false,
              error: 'Conversation was deleted before the Turn could start.'
            })
          this.conversations.set(conversation.id, conversation)
          const mentions = [
            ...request.prompt.matchAll(/(?:^|\s)\$([\w:-]+)(?:@([a-f0-9]{64}))?(?=\s|$)/g)
          ]
          const catalog = mentions.length
            ? await this.loadSkills(conversation.id, conversation.projection().target, true, cwd)
            : []
          const skills = mentions.map(([, name, id]) => {
            const matching = catalog.filter(
              (skill) =>
                skill.userInvocable !== false && skill.name === name && (!id || skill.id === id)
            )
            if (matching.length !== 1)
              throw new SkillMethodError(
                `Skill ${name} is ${matching.length ? 'ambiguous; select its source in the skill menu' : 'missing'}.`
              )
            return matching[0]
          })
          if (governed) await this.checkImplementationReadiness(current.workItemId!)
          const executionInput = governed ? governed.executionInput : linkedWorkItem?.executionInput
          const pinned = governed
            ? (governed.executionInput?.methods.implementation ??
              governed.method ??
              emptySkillMethod('implementation'))
            : planning || idea
              ? (executionInput?.methods.planning ??
                current.turns.findLast((turn) => turn.method)?.method)
              : undefined
          const method = await this.prepareMethod(
            conversation,
            cwd,
            skills,
            planning ? 'planning' : idea ? 'discovery' : null,
            pinned
          )
          const beforeTree = permission === 'restricted' ? null : await this.snapshotTree(cwd)
          try {
            if (governed) {
              this.dependencies.claimRun(governed.id)
              await this.reopenRun(current.workItemId!, governed)
              this.scheduleDeadline(conversation, current.workItemId!, {
                ...governed,
                startedAt: new Date().toISOString()
              })
            }
            await conversation.send(
              request.prompt,
              cwd,
              this.dependencies.connect,
              method ? methodInputs(method) : skills,
              governed ? { runId: governed.id, profile: governed.profile } : undefined,
              {
                method,
                executionInput,
                validateMethod: method?.selected.length
                  ? async () =>
                      this.validateTurnMethod(
                        conversation.id,
                        method,
                        conversation.projection().target,
                        cwd
                      )
                  : undefined,
                permission,
                developerInstructions: idea
                  ? this.ideaInstructions(idea, current)
                  : planning
                    ? planningConversationInstructions
                    : undefined,
                planningIsAbsurd:
                  planningEstimate?.type === 'planning_started' &&
                  planningEstimate.payload.difficulty === 'absurd',
                attachments: request.attachments,
                attachmentPolicy,
                saveAttachments: this.persistence
                  ? (turnId, attachments) =>
                      this.persistence.saveAttachments(conversation.id, turnId, attachments)
                  : undefined
              }
            )
          } catch (error) {
            if (governed) {
              this.clearDeadline(governed.id)
              this.dependencies.releaseRun(governed.id)
            }
            if (temporaryWorktree)
              await executeFile('git', ['worktree', 'remove', '--force', temporaryWorktree], {
                cwd: await this.conversationDirectory(conversation.projection()),
                windowsHide: true
              })
            throw error
          }
          const turnCwd = cwd
          const turnId = conversation.projection().turns.at(-1)!.id
          this.trackTurnDiff(
            conversation.id,
            conversation
              .whenFinished()
              .then(async () => {
                try {
                  if (permission !== 'restricted') {
                    const { stdout: changed } = await executeFile(
                      'git',
                      ['diff', '--no-ext-diff', beforeTree!, await this.snapshotTree(turnCwd)],
                      { cwd: turnCwd, windowsHide: true, maxBuffer: 10_000_000 }
                    )
                    if (changed && this.conversations.get(conversation.id) === conversation)
                      await conversation.setTurnDiff(turnId, changed.slice(0, 10_000_000))
                  }
                } finally {
                  if (temporaryWorktree) {
                    const root = await this.conversationDirectory(conversation.projection())
                    await executeFile('git', ['worktree', 'remove', '--force', temporaryWorktree], {
                      cwd: root,
                      windowsHide: true
                    })
                  }
                }
              })
              .catch(() => undefined)
          )
        } finally {
          this.runTransitions.delete(conversation.id)
        }
      } else this.conversations.set(conversation.id, conversation)

      if (request.action === 'rename') await conversation.rename(request.title)
      else if (request.action === 'respondToPermission')
        await conversation.respondToPermission(request.activityId, request.decision)
      else if (request.action === 'respondToElicitation')
        await conversation.respondToElicitation(request.activityId, request.response)
      else if (request.action === 'selectTarget') {
        if (conversation.projection().purpose === 'review')
          throw new Error('Review retains its original Model Target.')
        if (this.planningTasks.has(conversation.id))
          throw new Error('Planning is already starting.')
        if (
          ['starting', 'active', 'paused'].includes(
            (
              (await this.withRun(conversation.projection())).reviewRun ??
              (await this.withRun(conversation.projection())).implementationRun
            )?.status ?? ''
          )
        )
          throw new Error('Model Target cannot change during an active Run.')
        const target = this.dependencies
          .targets()
          .find(
            ({ providerId, modelId }) =>
              providerId === request.target.providerId && modelId === request.target.modelId
          )
        if (!target) throw new Error('Choose an available Model Target.')
        if (request.target.effort && !target.efforts?.includes(request.target.effort))
          throw new Error('Choose a supported reasoning effort.')
        await conversation.selectTarget(request.target)
      } else if (request.action === 'delete') {
        if (await this.ideaForConversation(conversation.id))
          throw new Error('Archive the Idea to retain its Conversation evidence.')
        if (
          conversation.active ||
          this.planningTasks.has(conversation.id) ||
          this.runTransitions.has(conversation.id)
        )
          return conversationReplySchema.parse({
            ok: false,
            error: 'Active Conversations cannot be deleted.'
          })
        if (
          ['starting', 'active', 'paused'].includes(
            (
              (await this.withRun(conversation.projection())).reviewRun ??
              (await this.withRun(conversation.projection())).implementationRun
            )?.status ?? ''
          )
        )
          return conversationReplySchema.parse({
            ok: false,
            error: 'Finish the active Run before deleting this Conversation.'
          })
        this.conversations.delete(conversation.id)
        await this.persist()
        await this.persistence.deleteAttachments(conversation.id)
        return conversationReplySchema.parse({ ok: true, conversation: null })
      } else if (request.action === 'stop') {
        this.reviewControllers.get(conversation.id)?.abort()
        this.planningTasks.get(conversation.id)?.controller.abort()
        await conversation.stop()
      }
      return conversationReplySchema.parse({
        ok: true,
        conversation: await this.withRun(conversation.projection())
      })
    } catch (error) {
      if (
        error instanceof SkillMethodError &&
        'conversationId' in request &&
        request.action !== 'restartMethod'
      ) {
        this.methodBlockedConversations.add(request.conversationId)
        const blocked = this.conversations.get(request.conversationId)
        if (blocked)
          void this.withRun(blocked.projection())
            .then((conversation) =>
              this.dependencies.emit(conversationEventSchema.parse({ conversation }))
            )
            .catch(() => undefined)
      }
      return conversationReplySchema.parse({
        ok: false,
        error:
          error instanceof Error &&
          (error instanceof SkillMethodError ||
            error instanceof WorkspaceGitError ||
            [
              'acceptPlanning',
              'finishImplementation',
              'resumeImplementation',
              'implementationChanges',
              'prepareReview',
              'completeReview',
              'retryReview',
              'generateReviewChanges',
              'applyReviewChanges'
            ].includes(request.action) ||
            error.message ===
              'Start planning from the Work Item to generate a difficulty estimate.' ||
            error.message === 'Planning is already starting.' ||
            error.message === 'The plan proposal changed. Review the current proposal.' ||
            error.message === 'No unaccepted Implementation Plan is available.' ||
            error.message === 'Wait for planning to finish before accepting.' ||
            error.message === 'A Conversation Turn is already active.' ||
            error.message === 'Reopen this Idea before continuing discovery.' ||
            error.message === 'Idea discovery uses the attached Project checkout read-only.' ||
            error.message === 'Archive the Idea to retain its Conversation evidence.' ||
            error.message ===
              'Idea discovery cannot be promoted directly. Review its specification first.' ||
            error.message === 'Conversation was not found.' ||
            error.message === 'Choose an available Model Target.' ||
            error.message === 'Choose a supported reasoning effort.' ||
            error.message === 'Implementation Runs require autonomous workspace-write access.' ||
            error.message === 'Model Target cannot change during an active Turn.' ||
            error.message === 'Model Target cannot change during an active Run.' ||
            error.message === 'Conversation is already bound to a Work Item.' ||
            error.message === 'Conversation is not bound to a Work Item.' ||
            error.message === 'Choose a completed assistant design.' ||
            error.message === 'Planning result is already accepted.' ||
            error.message === 'Add a Work Item description before accepting Planning.' ||
            error.message === 'Only assisted Work Items can open an implementation Conversation.' ||
            error.message === 'Elicitation is no longer active.' ||
            error.message === 'Permission request is no longer active.' ||
            error.message === 'Implementation Run cannot be finished now.' ||
            error.message === 'Implementation Run cannot be paused now.' ||
            error.message === 'Implementation Run cannot be resumed now.' ||
            error.message === 'Implementation Run cannot be cancelled now.' ||
            error.message === 'Start an Implementation Run before sending to this Work Item.' ||
            error.message === 'Implementation Run cannot be continued from this Conversation.' ||
            error.message === 'Implementation Run is changing. Retry this action.' ||
            error.message === 'Checks can only be re-run after Implementation finishes.' ||
            error.message === 'Project has no checks to run.' ||
            error.message === 'Elicitation response is invalid.' ||
            error.message === 'An Agent Run is already active.' ||
            error.message === 'Implementation is already complete.' ||
            error.message === 'Accept Planning before starting Implementation.' ||
            error.message === 'Accept an Implementation Plan before starting Implementation.' ||
            error.message ===
              'The Project repository has uncommitted changes. Commit or discard them before starting an Implementation Run.' ||
            error.message === 'A Conversation Turn is already active.' ||
            error.message === 'Reopen this Idea before continuing discovery.' ||
            error.message === 'Idea discovery uses the attached Project checkout read-only.' ||
            error.message === 'Archive the Idea to retain its Conversation evidence.' ||
            error.message ===
              'Idea discovery cannot be promoted directly. Review its specification first.' ||
            error.message ===
              'The selected Model Target is unavailable. Retry or choose another target.')
            ? error.message.slice(0, 300)
            : request.action === 'rename'
              ? 'Conversation could not be renamed.'
              : request.action === 'delete'
                ? 'Conversation could not be deleted.'
                : request.action === 'stop'
                  ? 'Conversation could not be stopped.'
                  : request.action === 'rerunChecks'
                    ? 'Checks could not be run.'
                    : 'Conversation Turn could not start. Check Codex and the Project repository.'
      })
    }
  }

  async processStopped(): Promise<void> {
    for (const active of this.ideaGenerators.values()) {
      active.cancelled = true
      await active.generator?.processStopped()
    }
    for (const task of this.planningTasks.values()) task.controller.abort()
    await Promise.all(
      [...this.conversations.values()].map((conversation) => conversation.processStopped())
    )
  }

  async flush(): Promise<void> {
    await Promise.all(
      [...this.ideaGenerators.keys()].map((id) => this.cancelIdeaGeneration(id.split(':')[0]))
    )
    for (const task of this.planningTasks.values()) task.controller.abort()
    for (const controller of this.reviewControllers.values()) controller.abort()
    await Promise.all(this.reviewTasks.values())
    await Promise.all([...this.conversations.values()].map((conversation) => conversation.stop()))
    await Promise.all([...this.planningTasks.values()].map(({ done }) => done))
    await Promise.all([...this.conversations.values()].map((conversation) => conversation.flush()))
    await Promise.all(this.turnDiffTasks.values())
  }

  hasActiveTurn(projectId?: string): boolean {
    return [...this.conversations.values()].some(
      (conversation) =>
        (!projectId || conversation.projectId === projectId) &&
        (conversation.active ||
          this.planningTasks.has(conversation.id) ||
          this.runTransitions.has(conversation.id))
    )
  }

  deleteProject(projectId: string): void {
    for (const [key, cache] of this.skillCache)
      if (cache.projectId === projectId) this.skillCache.delete(key)
    for (const [id, conversation] of this.conversations)
      if (conversation.projectId === projectId) {
        this.removeConversation(id, conversation)
      }
  }

  deleteWorkItem(workItemId: string): void {
    for (const [id, conversation] of this.conversations)
      if (conversation.projection().workItemId === workItemId)
        this.removeConversation(id, conversation)
  }

  private removeConversation(id: string, conversation: CodexConversation): void {
    conversation.dispose()
    this.conversations.delete(id)
    void this.persistence.deleteAttachments(id).catch(() => undefined)
  }

  private async loadSkills(
    projectId: string,
    target: Conversation['target'] = this.dependencies.defaultTarget(),
    forceReload = false,
    directory?: string
  ): Promise<Array<ConversationSkill & { path: string }>> {
    const cwd = directory ?? (await this.scopeDirectory(projectId))
    const key = `${skillCacheKey(projectId, target)}:${cwd}`
    const cached = this.skillCache.get(key)
    if (cached && !forceReload) return cached.skills
    const connection = await this.dependencies.connect(new AbortController().signal, target)
    if (!this.skillProcesses.has(connection.process)) {
      this.skillProcesses.add(connection.process)
      connection.process.onMessage((message) => {
        if (
          typeof message === 'object' &&
          message !== null &&
          'method' in message &&
          message.method === 'skills/changed'
        ) {
          for (const cache of this.skillCache.values())
            void this.loadSkills(cache.projectId, cache.target, true, cache.directory)
              .then((skills) => {
                this.dependencies.emitSkills({
                  projectId: cache.projectId,
                  skills: publicSkills(skills),
                  target: cache.target
                })
                void this.emitProjectConversations(cache.projectId).catch(() => undefined)
              })
              .catch(() => undefined)
          return true
        }
        return false
      })
    }
    let result = await connection.process.request(
      'skills/list',
      { cwds: [cwd], forceReload },
      skillsListSchema
    )
    if (
      !result.data.some(({ skills }) =>
        skills.some(({ name }) => name === 'superpowers:brainstorming')
      )
    ) {
      try {
        // Reading the installed plugin hydrates its native catalog on a fresh CLI connection.
        const plugin = await connection.process.request(
          'plugin/read',
          {
            remoteMarketplaceName: 'openai-curated-remote',
            pluginName: 'superpowers'
          },
          z.object({
            plugin: z.object({
              summary: z.object({ installed: z.boolean(), enabled: z.boolean() })
            })
          }),
          5000
        )
        if (plugin.plugin.summary.installed && plugin.plugin.summary.enabled)
          result = await connection.process.request(
            'skills/list',
            { cwds: [cwd], forceReload: true },
            skillsListSchema
          )
      } catch {
        // Keep native catalog results usable when the optional plugin or endpoint is unavailable.
      }
    }
    const skills = (result.data.find((entry) => entry.cwd === cwd)?.skills ?? [])
      .filter(({ enabled }) => enabled)
      .map(({ name, description, path, scope = 'unknown', userInvocable }) => ({
        name,
        description,
        path,
        scope,
        id: skillIdentity(scope, path),
        ...(userInvocable === undefined ? {} : { userInvocable })
      }))
    this.skillTools.set(skills, await runtimeSkillTools(connection.process))
    this.skillCache.set(key, { projectId, directory: cwd, skills, target })
    return skills
  }

  private initialPreset(
    catalog: ConversationSkill[],
    name: SkillPreset['name'] = 'Matt'
  ): SkillPreset {
    return {
      name,
      version: 1,
      revision: 1,
      selections: Object.fromEntries(
        presetSteps(name).flatMap(({ slot, skill }) => {
          const matching = catalog.filter(
            ({ name, userInvocable }) => name === skill && userInvocable !== false
          )
          return matching.length === 1 ? [[slot, matching[0]]] : []
        })
      )
    }
  }

  private async presetRequest(
    request: Extract<
      ConversationRequest,
      { action: 'readPreset' | 'selectPresetSkill' | 'selectPreset' }
    >
  ): Promise<ConversationReply> {
    const state = await this.persistence.load()
    if (!state.ok) throw new SkillMethodError(state.error.message)
    const project = state.value.projects.find(({ id }) => id === request.projectId)
    if (!project) throw new SkillMethodError('Project was not found.')
    const catalog = await this.loadSkills(project.id, request.target, true)
    let preset = project.skillPreset ?? this.initialPreset(catalog)
    const compatibility = await Promise.all(
      catalog
        .filter(({ userInvocable }) => userInvocable !== false)
        .map(async (skill) => ({
          skill,
          ...(await this.skillMethods.inspect(skill, catalog))
        }))
    )
    if (request.action !== 'readPreset') {
      if (request.revision !== (project.skillPreset?.revision ?? 0))
        throw new SkillMethodError('Preset changed. Reload before editing.')
      const candidate =
        request.action === 'selectPresetSkill'
          ? compatibility.find(({ skill }) => skill.id === request.skillId)
          : undefined
      if (
        request.action === 'selectPresetSkill' &&
        (!candidate || candidate.errors.length || !candidate.slots.includes(request.slot))
      )
        throw new SkillMethodError(
          (candidate?.errors.join(' ') || 'Selected skill has no compatible slot contract.').slice(
            0,
            300
          )
        )
      preset = {
        ...(request.action === 'selectPreset' ? this.initialPreset(catalog, request.name) : preset),
        revision: (project.skillPreset?.revision ?? 0) + 1,
        ...(request.action === 'selectPresetSkill' && candidate
          ? { selections: { ...preset.selections, [request.slot]: candidate.skill } }
          : {})
      }
      const savedPreset = preset
      const saved = await this.persistence.update((current) => {
        const currentProject = current.projects.find(({ id }) => id === project.id)
        if (!currentProject || (currentProject.skillPreset?.revision ?? 0) !== request.revision)
          return {
            ok: false,
            error: { code: 'invalid', message: 'Preset changed. Reload before editing.' }
          }
        return {
          ok: true,
          value: {
            ...current,
            projects: current.projects.map((item) =>
              item.id === project.id ? { ...item, skillPreset: savedPreset } : item
            )
          }
        }
      })
      if (!saved.ok) throw new SkillMethodError(saved.error.message)
      await this.emitProjectConversations(project.id)
    }
    return conversationReplySchema.parse({
      ok: true,
      conversation: null,
      preset,
      compatibility,
      presetConfigured: !!project.skillPreset || request.action !== 'readPreset'
    })
  }

  private async prepareMethod(
    conversation: CodexConversation,
    cwd: string,
    direct: ConversationSkill[],
    slot: SkillSlot | null,
    pinned?: SkillMethod,
    target = conversation.projection().target
  ): Promise<SkillMethod | undefined> {
    try {
      if (pinned) {
        if (!pinned.selected.length && !direct.length) return { ...pinned, dispatched: [] }
        const catalog = await this.loadSkills(conversation.id, target, true, cwd)
        const state = await this.persistence.load()
        if (!state.ok) throw new Error(state.error.message)
        const repository = state.value.projects.find(
          ({ id }) => id === conversation.projectId
        )?.repositoryLocation
        const relocate = (path: string): string => {
          if (!repository) return path
          const local = relative(repository, path)
          return !isAbsolute(local) && local !== '..' && !local.startsWith(`..${sep}`)
            ? resolve(cwd, local)
            : path
        }
        const selected = pinned.selected.map((skill) => {
          const path = relocate(skill.path)
          if (path === skill.path) return skill
          const current = catalog.find(
            (entry) =>
              entry.scope === skill.scope &&
              entry.name === skill.name &&
              resolve(entry.path) === path
          )
          if (!current)
            throw new Error(`Selected skill ${skill.name} is missing in the Work Item Workspace.`)
          // Package digests include absolute filenames; only relocate paths, preserving accepted contents.
          const files = skill.files.map((file) => ({ ...file, path: relocate(file.path) }))
          return {
            ...skill,
            id: current.id,
            path: current.path,
            files,
            digest: createHash('sha256').update(JSON.stringify(files)).digest('hex')
          }
        })
        const mapped = {
          ...pinned,
          selected,
          inputs: pinned.inputs.map(
            (id) => selected[pinned.selected.findIndex((skill) => skill.id === id)]!.id
          ),
          dispatched: []
        }
        await this.skillMethods.validate(mapped, catalog)
        if (direct.some(({ id }) => !mapped.selected.some((skill) => skill.id === id)))
          throw new Error(
            'This attempt pins a different method. Review and start a new attempt to change skills.'
          )
        return mapped
      }
      const state = await this.persistence.load()
      if (!state.ok) throw new Error(state.error.message)
      const project = state.value.projects.find(
        ({ id }) =>
          id ===
          (conversation.projectId ??
            state.value.ideas.find(({ conversationIds }) =>
              conversationIds.includes(conversation.id)
            )?.projectId)
      )
      const preset = project?.skillPreset
      if (!direct.length && !slot) return undefined
      if (!direct.length && !preset) return emptySkillMethod(slot)
      const catalog = await this.loadSkills(conversation.id, target, true, cwd)
      const selection = slot && preset ? preset.selections[slot] : undefined
      if (slot && preset && !selection)
        throw new Error(`Select an available ${slot} method in the Project preset.`)
      const local =
        selection && project ? relative(project.repositoryLocation, selection.path) : undefined
      const mappedPath =
        local && !isAbsolute(local) && local !== '..' && !local.startsWith(`..${sep}`)
          ? resolve(cwd, local)
          : undefined
      const selected = selection
        ? catalog.find(
            (skill) =>
              skill.id === selection.id ||
              (mappedPath &&
                skill.scope === selection.scope &&
                skill.name === selection.name &&
                resolve(skill.path) === mappedPath)
          )
        : undefined
      if (selection && (!selected || selected.userInvocable === false))
        throw new Error(`Selected skill ${selection.name} is missing. Review the Project preset.`)
      return await this.skillMethods.pin(
        selected ? [selected, ...direct] : direct,
        catalog,
        slot,
        preset?.revision ?? null
      )
    } catch (error) {
      throw new SkillMethodError(errorMessage(error).slice(0, 300))
    }
  }

  private recent(projectId?: string): Conversation[] {
    return this.recentConversations(projectId).map((conversation) => conversation.projection())
  }

  private recentConversations(projectId?: string): CodexConversation[] {
    return [...this.conversations.values()]
      .filter((conversation) => !projectId || conversation.projectId === projectId)
      .sort((left, right) => {
        const activity = right.projection().updatedAt.localeCompare(left.projection().updatedAt)
        return activity || right.id.localeCompare(left.id)
      })
  }

  private async ideaForConversation(conversationId: string): Promise<Idea | undefined> {
    const state = await this.persistence.load()
    if (!state.ok) throw new Error(state.error.message)
    return state.value.ideas.find(
      (idea) =>
        idea.conversationIds.includes(conversationId) ||
        idea.id === this.conversations.get(conversationId)?.projection().sourceIdeaId
    )
  }

  private async scopeDirectory(scopeId: string): Promise<string> {
    const conversation = this.conversations.get(scopeId)
    if (conversation) return this.conversationDirectory(conversation.projection())
    const idea = await this.ideaForConversation(scopeId)
    return idea ? this.ideaDirectory(idea) : this.dependencies.executionDirectory(scopeId)
  }

  private async ideaDirectory(idea: Idea): Promise<string> {
    return idea.projectId
      ? this.dependencies.executionDirectory(idea.projectId)
      : this.persistence.advisoryDirectory(idea.id)
  }

  private async conversationDirectory(
    conversation: Pick<Conversation, 'id' | 'projectId'> & Partial<Pick<Conversation, 'workItemId'>>
  ): Promise<string> {
    if (conversation.workItemId) {
      const state = await this.persistence.load()
      if (!state.ok) throw new Error(state.error.message)
      const item = state.value.workItems.find(({ id }) => id === conversation.workItemId)
      if (item?.workspace) return this.dependencies.workItemDirectory(item.id)
    }
    if (conversation.projectId) return this.dependencies.executionDirectory(conversation.projectId)
    const idea = await this.ideaForConversation(conversation.id)
    if (!idea) throw new Error('The Conversation has no Idea context.')
    return this.ideaDirectory(idea)
  }

  private ideaInstructions(idea: Idea, conversation: Conversation): string {
    const history = idea.conversationIds
      .filter((id) => id !== conversation.id || !conversation.provider.threadId)
      .flatMap(
        (id) =>
          this.conversations
            .get(id)
            ?.projection()
            .turns.filter((turn) => turn.status === 'completed')
            .flatMap((turn) =>
              turn.messages.map((message) => ({
                createdAt: message.createdAt,
                text: `[${id}/${turn.id}/${message.id}] ${message.role}: ${message.content}`
              }))
            ) ?? []
      )
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map(({ text }) => text)
      .join('\n')
      .slice(-100_000)
    const agreements = JSON.stringify({
      adoptedDecisions: idea.findings.filter((finding) => finding.status === 'adopted'),
      questions: idea.questions
    }).slice(-100_000)
    return `You are discussing Idea ${idea.id}: ${idea.title}. Objective: ${idea.objective}.
Discovery is advisory and read-only. Never write files, run implementation, create worktrees, commit, publish, deploy, or cause external side effects through tools or MCPs. Findings are proposals; only the human can adopt decisions, answer blocking questions, or review a specification. Repository attachment is context only. Discussion evidence may include unaccepted suggestions; treat only the adopted decisions as approved.
Current adopted decisions and tracked questions (latest 100000 characters):\n${agreements}
Retained source Conversation context (latest 100000 characters):\n${history}`
  }

  async withAdvisoryTransition<T>(ids: string[], operation: () => Promise<T>): Promise<T> {
    if (ids.some((id) => this.runTransitions.has(id) || this.conversations.get(id)?.active))
      throw new Error('Stop active Idea Turns before changing Project context.')
    ids.forEach((id) => this.runTransitions.add(id))
    try {
      await Promise.all(ids.map((id) => this.conversations.get(id)?.flush()))
      return await operation()
    } finally {
      ids.forEach((id) => this.runTransitions.delete(id))
    }
  }

  async flushIdeaConversations(ids: string[]): Promise<void> {
    if (ids.some((id) => this.conversations.get(id)?.active || this.runTransitions.has(id)))
      throw new Error('Wait for the Idea discussion to finish before drafting.')
    await Promise.all(ids.map((id) => this.conversations.get(id)?.flush()))
  }

  async draftIdeaSpecification(
    idea: Idea,
    records: ConversationRecord[],
    conversationId: string,
    target?: ConversationModelTarget
  ): Promise<{ content: SpecificationContent; method?: SkillMethod }> {
    return this.generateIdeaArtifact(
      idea,
      records,
      conversationId,
      'specification',
      generateSpecification,
      target
    )
  }

  async draftIdeaBreakdown(
    idea: Idea,
    records: ConversationRecord[],
    conversationId: string,
    target?: ConversationModelTarget
  ): Promise<{ content: BreakdownContent; method?: SkillMethod }> {
    return this.generateIdeaArtifact(
      idea,
      records,
      conversationId,
      'tickets',
      generateBreakdown,
      target
    )
  }

  private async generateIdeaArtifact<T>(
    idea: Idea,
    records: ConversationRecord[],
    conversationId: string,
    slot: 'discovery' | 'specification' | 'tickets',
    generate: (input: IdeaGenerationInput) => Promise<T>,
    selectedTarget?: ConversationModelTarget
  ): Promise<{ content: T; method?: SkillMethod }> {
    const generationId = `${idea.id}:${slot === 'discovery' ? 'discovery' : 'artifact'}`
    if (this.ideaGenerators.has(generationId)) throw new Error('Idea generation is already active.')
    const active: { generator?: CodexConversation; cancelled: boolean } = { cancelled: false }
    this.ideaGenerators.set(generationId, active)
    // Staged generation replaces active.generator per request, so the method generator is kept separately.
    let methodGenerator: CodexConversation | undefined
    try {
      if (selectedTarget) this.validatePlanningTarget(selectedTarget)
      const input = await this.ideaGenerationInput(idea, records, conversationId, selectedTarget)
      const context = await this.advisoryMethodContext(idea, conversationId, slot, input.target)
      methodGenerator = context.generator
      active.generator = context.generator
      if (active.cancelled) throw new Error('Idea generation was cancelled.')
      const target = this.dependencies
        .targets()
        .find(
          ({ providerId, modelId }) =>
            providerId === input.target.providerId && modelId === input.target.modelId
        )
      const content = await generate({
        ...input,
        ...context,
        contextTokens:
          target?.capabilities?.configuredContextTokens ?? target?.capabilities?.maxContextTokens,
        assertActive: () => {
          if (active.cancelled) throw new Error('Idea generation was cancelled.')
        },
        setActiveGenerator: (generator) => {
          active.generator = generator
        }
      })
      if (active.cancelled) throw new Error('Idea generation was cancelled.')
      return {
        content,
        method: context.generator?.projection().turns.at(-1)?.method ?? context.method
      }
    } finally {
      active.generator?.dispose()
      methodGenerator?.dispose()
      this.ideaGenerators.delete(generationId)
    }
  }

  async cancelIdeaGeneration(ideaId: string): Promise<void> {
    await Promise.all(
      [...this.ideaGenerators]
        .filter(([id]) => id.startsWith(`${ideaId}:`))
        .map(async ([, active]) => {
          active.cancelled = true
          await active.generator?.stop('Idea generation was cancelled.')
        })
    )
  }

  async captureIdeaExecutionMethods(idea: Idea, conversationId: string): Promise<ExecutionMethods> {
    const source = this.conversations.get(conversationId)
    if (!idea.projectId || !source || !idea.conversationIds.includes(conversationId))
      throw new Error('Attach one Project and choose a Conversation belonging to this Idea.')
    const target = source.projection().target ?? this.dependencies.defaultTarget()
    if (!target) throw new Error('Select a Model Target before creating work.')
    this.validatePlanningTarget(target)
    const cwd = await this.ideaDirectory(idea)
    const temporary = new CodexConversation(idea.projectId, () => {}, undefined, target)
    try {
      return {
        planning:
          (await this.prepareMethod(temporary, cwd, [], 'planning')) ??
          emptySkillMethod('planning'),
        implementation:
          (await this.prepareMethod(temporary, cwd, [], 'implementation')) ??
          emptySkillMethod('implementation')
      }
    } finally {
      temporary.dispose()
    }
  }

  async advisoryMethodContext(
    idea: Idea,
    conversationId: string,
    slot: 'discovery' | 'specification' | 'tickets',
    target?: ConversationModelTarget
  ): Promise<Pick<IdeaGenerationInput, 'method' | 'generator' | 'validateMethod'>> {
    const source = this.conversations.get(conversationId)
    if (!source || !idea.conversationIds.includes(conversationId))
      throw new SkillMethodError('Choose a Conversation belonging to this Idea.')
    const cwd = await this.ideaDirectory(idea)
    const record = {
      ...this.newAdvisoryRecord(`${slot}: ${idea.title}`.slice(0, 200)),
      projectId: idea.projectId,
      sourceIdeaId: idea.id,
      target: target ?? source.projection().target ?? this.dependencies.defaultTarget()
    }
    let generator = this.create(idea.projectId, record)
    const method = await this.prepareMethod(generator, cwd, [], slot)
    if (method?.selected.length) this.conversations.set(generator.id, generator)
    else {
      generator.dispose()
      generator = new CodexConversation(idea.projectId, () => {}, record, record.target)
    }
    return {
      method,
      generator,
      validateMethod: method
        ? async () =>
            this.skillMethods.validate(
              method,
              await this.loadSkills(generator.id, record.target, true, cwd)
            )
        : undefined
    }
  }

  async extractIdeaDiscussion(
    idea: Idea,
    records: ConversationRecord[],
    conversationId: string,
    target?: ConversationModelTarget
  ): Promise<IdeaDiscussionSuggestions> {
    return (
      await this.generateIdeaArtifact(
        idea,
        records,
        conversationId,
        'discovery',
        extractDiscussion,
        target
      )
    ).content
  }

  async suggestIdeaProject(
    idea: Idea,
    records: ConversationRecord[],
    conversationId: string,
    target?: ConversationModelTarget
  ): Promise<IdeaProjectDefaults> {
    return (
      await this.generateIdeaArtifact(
        idea,
        records,
        conversationId,
        'discovery',
        generateProjectDefaults,
        target
      )
    ).content
  }

  private async ideaGenerationInput(
    idea: Idea,
    records: ConversationRecord[],
    conversationId: string,
    selectedTarget?: ConversationModelTarget
  ): Promise<IdeaGenerationInput> {
    const conversation = this.conversations.get(conversationId)
    if (!idea.conversationIds.includes(conversationId) || !conversation)
      throw new Error('Choose a Conversation belonging to this Idea.')
    if (idea.conversationIds.some((id) => this.conversations.get(id)?.active))
      throw new Error('Wait for the Idea discussion to finish before drafting.')
    const target =
      selectedTarget ?? conversation.projection().target ?? this.dependencies.defaultTarget()
    if (!target) throw new Error('Select a Model Target before drafting.')
    return {
      idea,
      conversations: records,
      cwd: await this.ideaDirectory(idea),
      target,
      connect: this.dependencies.connect
    }
  }

  newAdvisoryRecord(title: string): ConversationRecord {
    const preferred = this.dependencies.preferredTarget('ideas.discussionTarget')
    const available =
      preferred &&
      this.dependencies
        .targets()
        .some(
          ({ providerId, modelId }) =>
            providerId === preferred.providerId && modelId === preferred.modelId
        )
    return {
      ...toRecord(this.create(null, undefined, available ? preferred : undefined).projection()),
      title,
      titleIsCustom: true
    }
  }

  restoreAdvisory(record: ConversationRecord): void {
    this.conversations.get(record.id)?.dispose()
    const conversation = this.create(null, record)
    this.conversations.set(record.id, conversation)
    for (const [key, cached] of this.skillCache)
      if (cached.projectId === record.id) {
        this.skillCache.delete(key)
        void this.loadSkills(record.id, cached.target, true)
          .then((skills) =>
            this.dependencies.emitSkills({
              projectId: record.id,
              skills: publicSkills(skills),
              target: cached.target
            })
          )
          .catch(() => undefined)
      }
    this.dependencies.emit({ conversation: conversation.projection() })
  }

  private create(
    projectId: string | null,
    saved?: ConversationRecord,
    initialTarget: Conversation['target'] = this.dependencies.defaultTarget()
  ): CodexConversation {
    return new CodexConversation(
      projectId,
      async (conversation) => {
        await this.persist(conversation)
        await this.updateRun(conversation)
        await this.recordPlanningEvents(conversation)
        this.dependencies.emit(
          conversationEventSchema.parse({ conversation: await this.withRun(conversation) })
        )
      },
      saved,
      initialTarget
    )
  }

  private async bindWorkItem(workItemId: string): Promise<ConversationReply> {
    const state = await this.persistence.load()
    if (!state.ok) throw new Error(state.error.message)
    const workItem = state.value.workItems.find(({ id }) => id === workItemId)
    if (!workItem?.assistanceMode)
      throw new Error('Only assisted Work Items can open an implementation Conversation.')
    const bound = state.value.conversations.find(
      ({ workItemId: id, purpose }) =>
        id === workItemId && purpose !== 'implementation' && purpose !== 'review'
    )
    if (bound) {
      const conversation = this.conversations.get(bound.id)
      if (!conversation) throw new Error('Conversation was not found.')
      return conversationReplySchema.parse({
        ok: true,
        conversation: await this.withRun(conversation.projection()),
        planningAccepted: planningIsAccepted(workItem)
      })
    }
    const record: ConversationRecord = {
      ...toRecord(this.create(workItem.projectId).projection()),
      title: workItem.name,
      titleIsCustom: true,
      workItemId,
      purpose: 'planning'
    }
    const saved = await this.persistence.update((current) => {
      if (!current.workItems.some(({ id, assistanceMode }) => id === workItemId && assistanceMode))
        return { ok: false, error: { code: 'invalid', message: 'Work Item was not found.' } }
      if (
        current.conversations.some(
          ({ workItemId: id, purpose }) =>
            id === workItemId && purpose !== 'implementation' && purpose !== 'review'
        )
      )
        return {
          ok: false,
          error: { code: 'invalid', message: 'Work Item already has a Conversation.' }
        }
      return { ok: true, value: { ...current, conversations: [...current.conversations, record] } }
    })
    if (!saved.ok) throw new Error(saved.error.message)
    const conversation = this.create(record.projectId, record)
    this.conversations.set(record.id, conversation)
    const projection = conversation.projection()
    this.dependencies.emit(conversationEventSchema.parse({ conversation: projection }))
    return conversationReplySchema.parse({
      ok: true,
      conversation: projection,
      planningAccepted: planningIsAccepted(workItem)
    })
  }

  private async promote(conversationId: string, turnId: string): Promise<ConversationReply> {
    const conversation = this.conversations.get(conversationId)?.projection()
    if (!conversation) throw new Error('Conversation was not found.')
    if (!conversation.projectId)
      throw new Error('Idea discovery cannot be promoted directly. Review its specification first.')
    const projectId = conversation.projectId
    if (conversation.workItemId) throw new Error('Conversation is already bound to a Work Item.')
    const objective = conversation.turns[0]?.messages.find(({ role }) => role === 'user')
    const selectedTurn = conversation.turns.find(({ id }) => id === turnId)
    const design = selectedTurn?.messages.find(({ role }) => role === 'assistant')
    if (!objective || selectedTurn?.status !== 'completed' || !design?.content.trim())
      throw new Error('Choose a completed assistant design.')

    const cwd = await this.conversationDirectory(conversation)
    const dirtyFiles = await repositoryStatus(cwd)
    const now = new Date().toISOString()
    const workItemId = randomUUID()
    const promoted = { ...toRecord(conversation), workItemId, updatedAt: now }
    const saved = await this.persistence.update((state) => {
      if (!state.projects.some(({ id }) => id === conversation.projectId))
        return { ok: false, error: { code: 'invalid', message: 'Project was not found.' } }
      if (state.conversations.find(({ id }) => id === conversationId)?.workItemId)
        return {
          ok: false,
          error: { code: 'invalid', message: 'Conversation is already bound to a Work Item.' }
        }
      const ordering =
        Math.max(
          -1,
          ...state.workItems
            .filter(({ projectId }) => projectId === conversation.projectId)
            .map(({ ordering }) => ordering)
        ) + 1
      return {
        ok: true,
        value: {
          ...state,
          conversations: replaceConversation(state.conversations, promoted),
          workItems: [
            ...state.workItems,
            {
              id: workItemId,
              projectId,
              name: conversationTitleFromPrompt(objective.content),
              description: `## Objective\n\n${objective.content}\n\n## Design\n\n${design.content}`,
              assistanceMode: true,
              ordering,
              timeline: [
                createWorkItemTimelineEntry({
                  type: 'work_item_created',
                  description: 'Work Item promoted from Conversation.'
                })
              ],
              promotion: {
                sourceConversationId: conversation.id,
                sourceObjectiveMessageId: objective.id,
                sourceDesignMessageId: design.id,
                dirtyFiles,
                planningResult: { content: design.content, acceptedAt: null }
              },
              manualPlanningResult: null,
              workspace: null,
              implementationRuns: [],
              reviewRuns: []
            }
          ]
        }
      }
    })
    if (!saved.ok) throw new Error(saved.error.message)
    const restored = this.create(promoted.projectId, promoted)
    this.conversations.set(promoted.id, restored)
    const projection = restored.projection()
    this.dependencies.emit(conversationEventSchema.parse({ conversation: projection }))
    return conversationReplySchema.parse({
      ok: true,
      conversation: projection,
      planningAccepted: false
    })
  }

  private async recordPlanningEvents(conversation: Conversation): Promise<void> {
    const turn = conversation.turns.at(-1)
    if (
      !conversation.workItemId ||
      conversation.purpose === 'implementation' ||
      conversation.purpose === 'review' ||
      !turn ||
      turn.runId
    )
      return
    await this.recordImplementationPlan(conversation)
    const entries: Array<{ key: string; entry: WorkItemTimelineEntryInput }> = []
    if (turn.status === 'failed' || turn.status === 'interrupted')
      entries.push({
        key: `${turn.id}:${turn.status}`,
        entry: {
          agentRunId: turn.id,
          type: 'planning_failed',
          description: 'Planning conversation interrupted.',
          payload: {
            message: turn.error ?? 'Planning was interrupted. Continue the conversation to retry.'
          }
        }
      })
    for (const activity of turn.activities)
      if (activity.type === 'failure' && activity.status === 'failed')
        entries.push({
          key: activity.id,
          entry: {
            agentRunId: turn.id,
            type: 'planning_warning',
            description: 'Planning agent reported a warning.',
            payload: { message: (activity.detail || activity.title).slice(0, 300) }
          }
        })
    for (const { key, entry } of entries)
      if (!this.recordedPlanningEvents.has(key)) {
        await this.appendPlanningEvent(conversation.workItemId, entry)
        this.recordedPlanningEvents.add(key)
      }
  }

  private async recordImplementationPlan(conversation: Conversation): Promise<void> {
    const turn = conversation.turns.at(-1)
    if (
      !conversation.workItemId ||
      conversation.purpose === 'implementation' ||
      conversation.purpose === 'review' ||
      turn?.status !== 'completed' ||
      turn.runId
    )
      return
    const content = turn.implementationPlan ?? extractImplementationPlan(turn.assistantText)
    if (!content) return
    const key = `${turn.id}:implementation_plan_ready`
    if (this.recordedPlanningEvents.has(key)) return
    await this.appendPlanningEvent(conversation.workItemId, {
      type: 'implementation_plan_ready',
      description: 'Implementation Plan is ready.',
      conversationTurnId: turn.id,
      payload: content
    })
    this.recordedPlanningEvents.add(key)
  }

  private async appendPlanningEvent(
    workItemId: string,
    entry: WorkItemTimelineEntryInput
  ): Promise<void> {
    const saved = await this.persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        workItems: state.workItems.map((item) => {
          if (item.id !== workItemId) return item
          const exists = item.timeline.some(
            (existing) =>
              entry.type === existing.type &&
              ((entry.agentRunId && entry.agentRunId === existing.agentRunId) ||
                (entry.type === 'implementation_plan_ready' &&
                  existing.type === 'implementation_plan_ready' &&
                  entry.conversationTurnId === existing.conversationTurnId))
          )
          return exists
            ? item
            : {
                ...item,
                timeline: [...item.timeline, createWorkItemTimelineEntry(entry)]
              }
        })
      }
    }))
    if (!saved.ok) throw new Error(saved.error.message)
    if (entry.type === 'planning_failed' || entry.type === 'planning_requested')
      for (const conversation of this.conversations.values())
        if (conversation.projection().workItemId === workItemId)
          this.dependencies.emit(
            conversationEventSchema.parse({
              conversation: await this.withRun(conversation.projection())
            })
          )
  }

  private validatePlanningTarget(target: ConversationModelTarget): void {
    const available = this.dependencies
      .targets()
      .find(
        ({ providerId, modelId }) => providerId === target.providerId && modelId === target.modelId
      )
    if (!available) throw new Error('Choose an available Model Target.')
    if (target.effort && !available.efforts?.includes(target.effort))
      throw new Error('Choose a supported reasoning effort.')
  }

  private async startPlanning(
    request: Extract<ConversationRequest, { action: 'startPlanning' }>,
    restarting = false
  ): Promise<ConversationReply> {
    this.validatePlanningTarget(request.estimateTarget)
    this.validatePlanningTarget(request.planningTarget)
    const reply = await this.bindWorkItem(request.workItemId)
    if (!reply.ok || !reply.conversation) return reply
    const conversation = this.conversations.get(reply.conversation.id)!
    if (
      conversation.active ||
      this.planningTasks.has(conversation.id) ||
      (!restarting && this.runTransitions.has(conversation.id))
    )
      throw new Error('Planning is already starting.')
    const runId = randomUUID()
    this.dependencies.claimRun(runId)
    try {
      await conversation.selectTarget(request.planningTarget)
      await this.appendPlanningEvent(request.workItemId, {
        type: 'planning_requested',
        description: 'Planning requested.',
        payload: { estimateTarget: request.estimateTarget, planningTarget: request.planningTarget }
      })
    } catch (error) {
      this.dependencies.releaseRun(runId)
      throw error
    }
    const controller = new AbortController()
    const done = Promise.resolve()
      .then(async () => {
        try {
          const state = await this.persistence.load()
          if (!state.ok) throw new Error(state.error.message)
          const workItem = state.value.workItems.find(({ id }) => id === request.workItemId)
          if (!workItem) throw new Error('Work Item was not found.')
          const cwd = await this.conversationDirectory(conversation.projection())
          const method = await this.prepareMethod(
            conversation,
            cwd,
            [],
            'planning',
            workItem.executionInput?.methods.planning
          )
          const estimate = await this.dependencies.estimateDifficulty(
            {
              cwd,
              workItemName: workItem.name,
              workItemDescription:
                workItem.description + executionInputContext(workItem.executionInput),
              workItemId: workItem.id,
              runId,
              target: request.estimateTarget
            },
            controller.signal
          )
          controller.signal.throwIfAborted()
          await this.appendPlanningEvent(workItem.id, {
            type: 'planning_started',
            description: 'Difficulty estimate ready; planning conversation started.',
            payload: estimate
          })
          await conversation.send(
            buildPlanningConversationPrompt({
              name: workItem.name,
              description: workItem.description,
              estimate,
              initialPlan: workItem.promotion?.planningResult.content
            }),
            cwd,
            this.dependencies.connect,
            methodInputs(method),
            undefined,
            {
              permission: 'restricted',
              newAttempt: true,
              executionInput: workItem.executionInput,
              method,
              validateMethod: method?.selected.length
                ? async () =>
                    this.validateTurnMethod(
                      conversation.id,
                      method,
                      conversation.projection().target,
                      cwd
                    )
                : undefined,
              promptOrigin: 'injected',
              planningIsAbsurd: estimate.difficulty === 'absurd',
              developerInstructions: planningConversationInstructions
            }
          )
          if (controller.signal.aborted) await conversation.stop()
          await conversation.whenFinished()
        } catch (error) {
          await this.appendPlanningEvent(request.workItemId, {
            type: 'planning_failed',
            description: 'Planning could not complete.',
            payload: {
              message: controller.signal.aborted ? 'Planning was cancelled.' : errorMessage(error),
              ...(error instanceof SkillMethodError ? { methodError: true } : {})
            }
          })
        } finally {
          this.planningTasks.delete(conversation.id)
          this.dependencies.releaseRun(runId)
          this.dependencies.emit(
            conversationEventSchema.parse({
              conversation: await this.withRun(conversation.projection())
            })
          )
        }
      })
      .catch(() => undefined)
    this.planningTasks.set(conversation.id, { controller, done })
    this.dependencies.emit(
      conversationEventSchema.parse({ conversation: conversation.projection() })
    )
    return conversationReplySchema.parse({ ok: true, conversation: conversation.projection() })
  }

  private async acceptPlanning(
    conversationId: string,
    proposalId: string,
    requestedTarget?: ConversationModelTarget
  ): Promise<ConversationReply> {
    const conversation = this.conversations.get(conversationId)?.projection()
    if (!conversation?.workItemId) throw new Error('Conversation is not bound to a Work Item.')
    if (
      isConversationTurnActive(conversation.turns.at(-1)) ||
      this.planningTasks.has(conversationId)
    )
      throw new Error('Wait for planning to finish before accepting.')
    if (this.runTransitions.has(conversationId))
      throw new Error('Plan acceptance is already in progress.')
    this.runTransitions.add(conversationId)
    let reservation: string | undefined
    let started = false
    let implementationId: string | undefined
    try {
      const item = await this.planningWorkItem(conversation.workItemId)
      const proposal = getPlanningProposal(conversation, item)
      if (
        item.executionInput &&
        conversation.turns.find(({ id }) => id === proposalId)?.executionInput?.id !==
          item.executionInput.id
      )
        throw new Error('The accepted Idea input changed. Generate a new plan before accepting.')
      if (!proposal || proposal.id !== proposalId)
        throw new Error('The plan proposal changed. Review the current proposal.')
      const implementation = [...this.conversations.values()].find(
        (candidate) =>
          candidate.projection().workItemId === conversation.workItemId &&
          candidate.projection().purpose === 'implementation'
      )
      const priorRun =
        implementation && (await this.withRun(implementation.projection())).implementationRun
      const target = implementation
        ? (priorRun?.profile.target ?? implementation.projection().target)
        : requestedTarget
      if (!implementation && !target)
        return conversationReplySchema.parse({
          ok: true,
          conversation,
          implementationTargetRequired: true
        })
      if (!target) throw new Error('The implementation Model Target is unavailable.')
      this.validatePlanningTarget(target)
      if (implementation && this.runTransitions.has(implementation.id))
        throw new Error('Implementation is changing. Retry this action.')
      if (implementation?.active)
        throw new Error('Wait for the implementation turn to finish before accepting a new plan.')
      if (implementation) {
        implementationId = implementation.id
        this.runTransitions.add(implementation.id)
      }
      if (implementation) await this.turnDiffTasks.get(implementation.id)
      reservation = priorRun?.id ?? randomUUID()
      this.dependencies.claimRun(reservation)
      const methodDirectory = await this.dependencies.prepareWorkItemDirectory(
        conversation.workItemId
      )
      const method = await this.prepareMethod(
        this.conversations.get(conversationId)!,
        methodDirectory,
        [],
        'implementation',
        priorRun?.executionInput?.methods.implementation ??
          priorRun?.method ??
          item.executionInput?.methods.implementation,

        target
      )
      const saved = await this.persistence.update((state) => {
        const workItem = state.workItems.find(({ id }) => id === conversation.workItemId)
        if (!workItem?.assistanceMode)
          return {
            ok: false,
            error: { code: 'invalid', message: 'Assisted Work Item was not found.' }
          }
        const latest = this.conversations.get(conversationId)!.projection()
        if (isConversationTurnActive(latest.turns.at(-1)))
          return {
            ok: false,
            error: { code: 'invalid', message: 'Wait for planning to finish before accepting.' }
          }
        if (
          workItem.executionInput &&
          latest.turns.find(({ id }) => id === proposalId)?.executionInput?.id !==
            workItem.executionInput.id
        )
          return {
            ok: false,
            error: {
              code: 'invalid',
              message: 'The accepted Idea input changed. Generate a new plan before accepting.'
            }
          }
        const proposal = getPlanningProposal(latest, workItem)
        if (!proposal)
          return {
            ok: false,
            error: { code: 'invalid', message: 'No unaccepted Implementation Plan is available.' }
          }
        if (proposal.id !== proposalId)
          return {
            ok: false,
            error: {
              code: 'invalid',
              message: 'The plan proposal changed. Review the current proposal.'
            }
          }
        const entry = createWorkItemTimelineEntry({
          type: 'implementation_plan_accepted',
          description: 'Implementation Plan accepted.',
          payload: {
            content: proposal.content,
            proposalId: proposal.id,
            version: getSavedPlans(workItem).length + 1
          }
        })
        return {
          ok: true,
          value: {
            ...state,
            workItems: state.workItems.map((item) =>
              item.id === workItem.id ? { ...item, timeline: [...item.timeline, entry] } : item
            )
          }
        }
      })
      if (!saved.ok) throw new Error(saved.error.message)
      const latest = this.conversations.get(conversationId)!.projection()
      this.dependencies.emit(conversationEventSchema.parse({ conversation: latest }))
      const acceptedWorkItem = await this.planningWorkItem(conversation.workItemId)
      let next = implementation
      if (!next) {
        const record: ConversationRecord = {
          ...toRecord(this.create(conversation.projectId, undefined, target).projection()),
          workItemId: conversation.workItemId,
          purpose: 'implementation',
          title: `${conversation.title} - Implementation`.slice(0, 200),
          titleIsCustom: true
        }
        next = this.create(conversation.projectId, record)
        this.conversations.set(next.id, next)
        await this.persist(next.projection())
      }
      const profile: ExecutionProfile = {
        target,
        accessScope: 'workspace-write',
        interactionMode: 'autonomous',
        executionLimits: { wallClockMinutes: 90 }
      }
      const existing = (await this.withRun(next.projection())).implementationRun
      const followUp = existing
        ? `The user accepted a revised Implementation Plan. Treat it as a request for follow-up changes. Compare it with the previously accepted plan and focus on the differences, preserving existing work.\n\nPrevious plan:\n${getSavedPlans(acceptedWorkItem).at(-2)?.content ?? '(none)'}\n\nRevised plan:\n${getSavedPlans(acceptedWorkItem).at(-1)!.content}`
        : undefined
      if (!existing) await next.selectTarget(target)
      if (existing) {
        const reply = await this.resumeImplementation(next.id, followUp, true)
        started = true
        return reply
      }
      const reply = await this.startImplementation(next.id, profile, reservation, followUp, method)
      started = true
      return reply
    } finally {
      this.runTransitions.delete(conversationId)
      if (implementationId) this.runTransitions.delete(implementationId)
      if (reservation && !started) this.dependencies.releaseRun(reservation)
    }
  }

  private async planningWorkItem(workItemId: string): Promise<WorkItemData> {
    const state = await this.persistence.load()
    if (!state.ok) throw new Error(state.error.message)
    const item = state.value.workItems.find(({ id }) => id === workItemId)
    if (!item) throw new Error('Work Item was not found.')
    return item
  }

  private async planningAccepted(conversation: Conversation): Promise<boolean | undefined> {
    if (!conversation.workItemId) return undefined
    const state = await this.persistence.load()
    if (!state.ok) throw new Error(state.error.message)
    return planningIsAccepted(
      state.value.workItems.find(({ id }) => id === conversation.workItemId)
    )
  }

  private async startImplementation(
    conversationId: string,
    profile: ExecutionProfile,
    reservedId: string,
    followUp?: string,
    pinnedMethod?: SkillMethod,
    pinnedInput?: ExecutionInput
  ): Promise<ConversationReply> {
    const conversation = this.conversations.get(conversationId)
    const current = conversation?.projection()
    if (!conversation || !current?.workItemId)
      throw new Error('Conversation is not bound to a Work Item.')
    if (conversation.active) throw new Error('A Conversation Turn is already active.')
    const state = await this.persistence.load()
    if (!state.ok) throw new Error(state.error.message)
    const workItem = state.value.workItems.find(({ id }) => id === current.workItemId)
    const plan = approvedImplementationPlan(workItem)
    if (!workItem || !plan)
      throw new Error('Accept an Implementation Plan before starting Implementation.')
    if (profile.accessScope !== 'workspace-write' || profile.interactionMode !== 'autonomous')
      throw new Error('Implementation Runs require autonomous workspace-write access.')
    if (
      workItem.implementationRuns.at(-1)?.status === 'active' ||
      workItem.implementationRuns.at(-1)?.status === 'starting' ||
      workItem.implementationRuns.at(-1)?.status === 'paused'
    )
      throw new Error('An Agent Run is already active.')
    const target = this.dependencies
      .targets()
      .find(
        ({ providerId, modelId }) =>
          providerId === profile.target.providerId && modelId === profile.target.modelId
      )
    if (!target) throw new Error('Choose an available Model Target.')
    if (profile.target.effort && !target.efforts?.includes(profile.target.effort))
      throw new Error('Choose a supported reasoning effort.')
    const cwd = await this.dependencies.prepareWorkItemDirectory(workItem.id)
    const method =
      pinnedMethod ??
      (await this.prepareMethod(
        conversation,
        cwd,
        [],
        'implementation',
        workItem.executionInput?.methods.implementation
      ))
    const executionInput = pinnedInput ?? workItem.executionInput
    const run: ImplementationRun = {
      id: reservedId,
      profile,
      ...(executionInput ? { executionInput: structuredClone(executionInput) } : {}),
      ...(method ? { method } : {}),
      status: 'starting',
      startedAt: new Date().toISOString(),
      finishedAt: null,
      turnId: null,
      actionLedger: [],
      stageResult: null
    }
    try {
      const saved = await this.persistence.update((state) => {
        const current = state.workItems.find(({ id }) => id === workItem.id)
        if (
          !current ||
          !approvedImplementationPlan(current) ||
          !current.workspace ||
          !state.conversations.some(
            ({ id, workItemId }) => id === conversationId && workItemId === current.id
          )
        )
          return {
            ok: false,
            error: { code: 'invalid', message: 'Work Item is no longer ready for Implementation.' }
          }
        return {
          ok: true,
          value: {
            ...state,
            workItems: state.workItems.map((item) =>
              item.id === workItem.id
                ? {
                    ...item,
                    implementationRuns: [...item.implementationRuns, run],
                    timeline: [
                      ...item.timeline,
                      createWorkItemTimelineEntry({
                        agentRunId: run.id,
                        type: 'implementation_started',
                        description: 'Implementation Run started.',
                        payload: {
                          target: run.profile.target,
                          executionLimits: run.profile.executionLimits
                        }
                      })
                    ]
                  }
                : item
            )
          }
        }
      })
      if (!saved.ok) throw new Error(saved.error.message)
      this.scheduleDeadline(conversation, workItem.id, run)
      await this.sendImplementation(
        conversation,
        cwd,
        run,
        followUp ??
          `Implement the approved Implementation Plan in the current Work Item Workspace. Never create commits or interact with remotes.\n\n${plan}`
      )

      return conversationReplySchema.parse({
        ok: true,
        conversation: await this.withRun(conversation.projection()),
        planningAccepted: true
      })
    } catch (error) {
      try {
        await this.failRun(workItem.id, run.id, errorMessage(error))
      } finally {
        this.clearDeadline(run.id)
        this.dependencies.releaseRun(run.id)
      }
      throw error
    }
  }

  private async reopenRun(workItemId: string, run: ImplementationRun): Promise<void> {
    const saved = await this.persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        workItems: state.workItems.map((item) =>
          item.id === workItemId
            ? {
                ...item,
                [runCollection(item, run.id)]: item[runCollection(item, run.id)].map((candidate) =>
                  candidate.id === run.id
                    ? {
                        ...candidate,
                        profile: run.profile,
                        status: 'active' as const,
                        startedAt: new Date().toISOString(),
                        finishedAt: null
                      }
                    : candidate
                )
              }
            : item
        )
      }
    }))
    if (!saved.ok) throw new Error(saved.error.message)
  }

  private trackTurnDiff(conversationId: string, task: Promise<void>): void {
    const tracked = task.catch(() => undefined)
    this.turnDiffTasks.set(conversationId, tracked)
    void tracked.then(() => {
      if (this.turnDiffTasks.get(conversationId) === tracked)
        this.turnDiffTasks.delete(conversationId)
    })
  }

  private async checkImplementationReadiness(workItemId: string): Promise<string> {
    try {
      await this.dependencies.beforeWorkItemExecution(workItemId)
      return await this.dependencies.workItemDirectory(workItemId)
    } catch (error) {
      throw new SkillMethodError(errorMessage(error))
    }
  }

  private async sendImplementation(
    conversation: CodexConversation,
    cwd: string,
    run: ImplementationRun,
    prompt: string
  ): Promise<void> {
    await this.turnDiffTasks.get(conversation.id)
    await this.checkImplementationReadiness(conversation.projection().workItemId!)
    const method = await this.prepareMethod(
      conversation,
      cwd,
      [],
      'implementation',
      run.executionInput?.methods.implementation ?? run.method ?? emptySkillMethod('implementation')
    )
    const before = await this.snapshotTree(cwd)
    await conversation.send(
      prompt,
      cwd,
      this.dependencies.connect,
      methodInputs(method),
      {
        runId: run.id,
        profile: run.profile,
        promptOrigin: 'injected'
      },
      {
        executionInput: run.executionInput,
        method,
        validateMethod: method?.selected.length
          ? async () => this.validateTurnMethod(conversation.id, method, run.profile.target, cwd)
          : undefined
      }
    )
    const turnId = conversation.projection().turns.at(-1)!.id
    this.trackTurnDiff(
      conversation.id,
      conversation
        .whenFinished()
        .then(async () => {
          const { stdout } = await executeFile(
            'git',
            ['diff', '--no-ext-diff', before, await this.snapshotTree(cwd)],
            { cwd, windowsHide: true, maxBuffer: 10_000_000 }
          )
          if (stdout && this.conversations.get(conversation.id) === conversation)
            await conversation.setTurnDiff(turnId, stdout)
        })
        .catch(() => undefined)
    )
  }

  private async restartMethod(conversationId: string): Promise<ConversationReply> {
    const conversation = this.conversations.get(conversationId)
    if (
      !conversation ||
      conversation.active ||
      this.runTransitions.has(conversationId) ||
      this.planningTasks.has(conversationId)
    )
      throw new SkillMethodError('Wait for the current Turn before restarting its method.')
    this.runTransitions.add(conversationId)
    let reservation: string | undefined
    try {
      await this.turnDiffTasks.get(conversationId)
      const current = await this.withRun(conversation.projection())
      if (!current.workItemId)
        throw new SkillMethodError('Only Work Item methods can be restarted here.')
      const state = await this.persistence.load()
      if (!state.ok) throw new SkillMethodError(state.error.message)
      const item = state.value.workItems.find(({ id }) => id === current.workItemId)
      if (current.purpose === 'planning') {
        const previous = item?.timeline.findLast(({ type }) => type === 'planning_requested')
        if (
          !item ||
          getWorkItemLifecycle(item.timeline, item.implementationRuns) !== 'planning' ||
          previous?.type !== 'planning_requested'
        )
          throw new SkillMethodError('Planning cannot restart at the current Stage.')
        this.methodBlockedConversations.delete(conversationId)
        if (item.executionInput) {
          const cwd = await this.conversationDirectory(conversation.projection())
          const method = await this.prepareMethod(
            conversation,
            cwd,
            [],
            'planning',
            undefined,
            previous.payload.planningTarget
          )
          const executionInput = {
            ...item.executionInput,
            id: randomUUID(),
            createdAt: new Date().toISOString(),
            methods: {
              ...item.executionInput.methods,
              planning: method ?? emptySkillMethod('planning')
            }
          }
          const saved = await this.persistence.update((latest) => {
            const workItem = latest.workItems.find(({ id }) => id === item.id)
            if (workItem?.executionInput?.id !== item.executionInput?.id)
              throw new Error('The accepted Idea input changed. Retry restarting planning.')
            return {
              ok: true,
              value: {
                ...latest,
                workItems: latest.workItems.map((workItem) =>
                  workItem.id === item.id ? { ...workItem, executionInput } : workItem
                )
              }
            }
          })
          if (!saved.ok) throw new SkillMethodError(saved.error.message)
        }
        return await this.startPlanning(
          {
            action: 'startPlanning',
            workItemId: item.id,
            ...previous.payload
          },
          true
        )
      }
      const prior = current.implementationRun
      if (
        current.purpose !== 'implementation' ||
        !item ||
        getWorkItemLifecycle(item.timeline, item.implementationRuns) !== 'implementing' ||
        !prior ||
        prior.status === 'completed' ||
        !approvedImplementationPlan(item)
      )
        throw new SkillMethodError('Implementation method cannot restart at the current Stage.')
      const cwd = await this.dependencies.workItemDirectory(current.workItemId)
      const method = await this.prepareMethod(conversation, cwd, [], 'implementation')
      reservation = randomUUID()
      this.dependencies.claimRun(reservation)
      const saved = await this.persistence.update((latest) => ({
        ok: true,
        value: {
          ...latest,
          workItems: latest.workItems.map((workItem) =>
            workItem.id === current.workItemId
              ? {
                  ...workItem,
                  implementationRuns: workItem.implementationRuns.map((run) =>
                    run.id === prior.id && !run.finishedAt
                      ? {
                          ...run,
                          status: 'cancelled' as const,
                          finishedAt: new Date().toISOString()
                        }
                      : run
                  )
                }
              : workItem
          )
        }
      }))
      if (!saved.ok) throw new SkillMethodError(saved.error.message)
      this.clearDeadline(prior.id)
      this.methodBlockedConversations.delete(conversationId)
      return await this.startImplementation(
        conversationId,
        prior.profile,
        reservation,
        `Continue the accepted Implementation Plan using this newly reviewed method. Preserve all existing workspace work. Never create commits or interact with remotes.\n\n${approvedImplementationPlan(item)}`,
        method,
        prior.executionInput
          ? {
              ...prior.executionInput,
              id: randomUUID(),
              createdAt: new Date().toISOString(),
              methods: {
                ...prior.executionInput.methods,
                implementation: method ?? emptySkillMethod('implementation')
              }
            }
          : undefined
      )
    } finally {
      this.runTransitions.delete(conversationId)
      if (reservation && !conversation.active) this.dependencies.releaseRun(reservation)
    }
  }

  private async snapshotTree(cwd: string): Promise<string> {
    const index = join(tmpdir(), `cubit-index-${randomUUID()}`)
    const options = { cwd, windowsHide: true, env: { ...process.env, GIT_INDEX_FILE: index } }
    try {
      await executeFile('git', ['read-tree', 'HEAD'], options)
      await executeFile('git', ['add', '-A', '--', '.'], options)
      return (await executeFile('git', ['write-tree'], options)).stdout.trim()
    } catch (error) {
      throw new WorkspaceGitError('prepare the Work Item Workspace', error)
    } finally {
      await rm(index, { force: true })
    }
  }

  private async resumeImplementation(
    conversationId: string,
    followUp?: string,
    reserved = false
  ): Promise<ConversationReply> {
    const conversation = this.conversations.get(conversationId)
    if (conversation?.active) throw new Error('A Conversation Turn is already active.')
    await this.turnDiffTasks.get(conversationId)
    const current = conversation?.projection()
    const run = conversation && (await this.withRun(current!)).implementationRun
    if (
      !conversation ||
      !current?.workItemId ||
      conversation.active ||
      !run ||
      (!followUp && !['failed', 'interrupted'].includes(current.turns.at(-1)?.status ?? ''))
    )
      throw new Error('Implementation cannot be retried now.')
    this.validatePlanningTarget(run.profile.target)
    if (!reserved) this.dependencies.claimRun(run.id)
    try {
      await this.reopenRun(current.workItemId, run)
      this.scheduleDeadline(conversation, current.workItemId, {
        ...run,
        startedAt: new Date().toISOString()
      })
      await this.sendImplementation(
        conversation,
        await this.dependencies.workItemDirectory(current.workItemId),
        run,
        followUp ??
          'Retry the interrupted turn from the current worktree and conversation state. Preserve completed work and continue the latest user request.'
      )
      return conversationReplySchema.parse({
        ok: true,
        conversation: await this.withRun(conversation.projection())
      })
    } catch (error) {
      await this.failRun(current.workItemId, run.id, errorMessage(error))
      this.clearDeadline(run.id)
      this.dependencies.releaseRun(run.id)
      throw error
    }
  }

  private async finishImplementation(
    conversationId: string,
    target?: ConversationModelTarget
  ): Promise<ConversationReply> {
    const conversation = this.conversations.get(conversationId)
    if (!conversation || conversation.active)
      throw new Error('Implementation Run cannot be finished now.')
    if (this.runTransitions.has(conversationId))
      throw new Error('Implementation Run is changing. Retry this action.')
    this.runTransitions.add(conversationId)
    try {
      await this.turnDiffTasks.get(conversationId)
      const current = await this.withRun(conversation.projection())
      const review = this.reviewConversation(current.workItemId!)
      const reviewTarget = review?.projection().target ?? target
      if (!reviewTarget) throw new Error('Choose a Model Target for Review.')
      this.validatePlanningTarget(reviewTarget)
      if (review && (review.active || this.runTransitions.has(review.id)))
        throw new Error('Review is already active.')
      const run = current.implementationRun
      if (!run || current.turns.at(-1)?.runId !== run.id)
        throw new Error('Implementation Run cannot be finished now.')
      const turns = current.turns.filter(({ runId }) => runId === run.id)
      const result = turns.at(-1)?.assistantText ?? ''
      const workItemState = await this.persistence.load()
      if (!workItemState.ok) throw new Error(workItemState.error.message)
      const baseCommit = workItemState.value.workItems.find(({ id }) => id === current.workItemId)
        ?.workspace?.baseCommit
      if (!baseCommit) throw new Error('Work Item Workspace is unavailable.')
      const workItem = workItemState.value.workItems.find(({ id }) => id === current.workItemId)
      const checks = workItemState.value.projects.find(
        ({ id }) => id === workItem?.projectId
      )?.checks
      if (!workItem || !checks) throw new Error('Project checks are unavailable.')
      const workingDirectory = await this.dependencies.workItemDirectory(current.workItemId!)
      const branch = (
        await executeFile('git', ['branch', '--show-current'], {
          cwd: workingDirectory,
          windowsHide: true
        })
      ).stdout.trim()
      if (branch !== workItem.workspace?.branch)
        throw new Error('Return to the implementation primary branch before accepting.')
      if (!(await repositoryChanges(workingDirectory, 'HEAD')).changedFiles.length)
        throw new Error('There are no changes to accept.')
      let commitMessage: string
      this.dependencies.claimRun(run.id)
      try {
        const tree = await this.snapshotTree(workingDirectory)
        const pending = await repositoryChanges(workingDirectory, 'HEAD')
        const project = workItemState.value.projects.find(({ id }) => id === workItem.projectId)!
        const message = await generateCommitMessage(
          workItem.projectId,
          workingDirectory,
          this.dependencies.preferredTarget('git.commitMessageTarget') ?? run.profile.target,
          project.commitInstructions,
          pending.workingTreeDiff,
          this.dependencies.connect
        )
        commitMessage = message
        if (tree !== (await this.snapshotTree(workingDirectory)))
          throw new Error(
            'Files changed while generating the commit message. Review the changes and accept again.'
          )
        try {
          await executeFile('git', ['add', '-A', '--', '.'], {
            cwd: workingDirectory,
            windowsHide: true
          })
          await executeFile('git', ['commit', '-m', message], {
            cwd: workingDirectory,
            windowsHide: true
          })
        } catch (error) {
          throw new WorkspaceGitError('commit the implementation changes', error)
        }
      } finally {
        this.dependencies.releaseRun(run.id)
      }
      const commit = (
        await executeFile('git', ['rev-parse', 'HEAD'], {
          cwd: workingDirectory,
          windowsHide: true
        })
      ).stdout.trim()
      let changes: Awaited<ReturnType<typeof repositoryChanges>>
      try {
        changes = await repositoryChanges(workingDirectory, baseCommit)
      } catch (error) {
        throw new Error(
          `Implementation commit ${commit} was created, but Cubit could not finish acceptance. Do not retry acceptance until the commit and workspace have been inspected. ${error instanceof WorkspaceGitError ? error.message : 'Check the repository.'}`
        )
      }
      const acceptedAt = new Date().toISOString()
      const actionLedger = turns.flatMap(({ activities }) =>
        activities
          .filter(({ type }) => type !== 'reasoning')
          .map(({ type, title, status, exitCode, updatedAt }) => ({
            type: type as Exclude<typeof type, 'reasoning'>,
            title,
            status,
            ...(exitCode !== undefined ? { exitCode } : {}),
            timestamp: updatedAt
          }))
      )
      const saved = await this.persistence.update((state) => ({
        ok: true,
        value: {
          ...state,
          workItems: state.workItems.map((item) =>
            item.id === current.workItemId
              ? {
                  ...item,
                  timeline: [
                    ...item.timeline,
                    createWorkItemTimelineEntry(
                      {
                        agentRunId: run.id,
                        type: 'implementation_accepted',
                        description: 'Implementation accepted.',
                        payload: { output: result, commit, message: commitMessage }
                      },
                      acceptedAt
                    )
                  ],
                  implementationRuns: item.implementationRuns.map((candidate) =>
                    candidate.id === run.id
                      ? {
                          ...candidate,
                          status: 'completed' as const,
                          finishedAt: acceptedAt,
                          actionLedger,
                          stageResult: { content: result, ...changes, acceptedAt }
                        }
                      : candidate
                  )
                }
              : item
          )
        }
      }))
      if (!saved.ok) throw new Error(saved.error.message)
      this.dependencies.emit(
        conversationEventSchema.parse({
          conversation: await this.withRun(conversation.projection())
        })
      )
      this.clearDeadline(run.id)
      this.dependencies.releaseRun(run.id)
      const next = await this.startReview(current, reviewTarget)
      return conversationReplySchema.parse({
        ok: true,
        conversation: await this.withRun(next.projection())
      })
    } finally {
      this.runTransitions.delete(conversationId)
    }
  }

  private reviewConversation(workItemId: string): CodexConversation | undefined {
    return [...this.conversations.values()].find((candidate) => {
      const record = candidate.projection()
      return record.workItemId === workItemId && record.purpose === 'review'
    })
  }

  private async startReview(
    implementation: Conversation,
    target: ConversationModelTarget
  ): Promise<CodexConversation> {
    const workItemId = implementation.workItemId!
    const id = randomUUID()
    this.dependencies.claimRun(id)
    let conversation = this.reviewConversation(workItemId)
    try {
      if (!conversation) {
        const base = toRecord(this.create(implementation.projectId, undefined, target).projection())
        conversation = this.create(implementation.projectId, {
          ...base,
          workItemId,
          purpose: 'review',
          title: `${implementation.title.replace(/ - Implementation$/, '')} - Review`.slice(0, 200),
          titleIsCustom: true
        })
        this.conversations.set(conversation.id, conversation)
        await this.persist(conversation.projection())
      }
      const run: ImplementationRun = {
        id,
        profile: {
          target,
          accessScope: 'workspace-write',
          interactionMode: 'autonomous',
          executionLimits: { wallClockMinutes: 90 }
        },
        status: 'starting',
        startedAt: new Date().toISOString(),
        finishedAt: null,
        turnId: null,
        actionLedger: [],
        stageResult: null
      }
      const saved = await this.persistence.update((state) => ({
        ok: true,
        value: {
          ...state,
          workItems: state.workItems.map((item) =>
            item.id === workItemId
              ? {
                  ...item,
                  reviewRuns: [
                    ...item.reviewRuns.map((previous) =>
                      previous.finishedAt
                        ? previous
                        : { ...previous, status: 'completed' as const, finishedAt: run.startedAt }
                    ),
                    run
                  ],
                  timeline: [
                    ...item.timeline,
                    createWorkItemTimelineEntry({
                      type: 'review_requested',
                      agentRunId: id,
                      description: 'Review requested.'
                    })
                  ]
                }
              : item
          )
        }
      }))
      if (!saved.ok) throw new Error(saved.error.message)
      const next = conversation
      this.runTransitions.add(next.id)
      this.dependencies.emit(
        conversationEventSchema.parse({ conversation: await this.withRun(next.projection()) })
      )
      const controller = new AbortController()
      this.reviewControllers.set(next.id, controller)
      const task = (async () => {
        try {
          const state = await this.persistence.load()
          if (!state.ok) throw new Error(state.error.message)
          const checks = state.value.projects.find(
            ({ id }) => id === implementation.projectId
          )!.checks
          const cwd = await this.dependencies.workItemDirectory(workItemId)
          await this.runChecks(workItemId, id, checks, cwd, controller.signal)
          if (controller.signal.aborted)
            throw new Error('Review interrupted during automated checks.')
          await this.appendTimeline(workItemId, {
            type: 'review_started',
            agentRunId: id,
            description: 'Review started.'
          })
          this.scheduleDeadline(next, workItemId, run)
          await this.sendReview(next, run)
        } catch (error) {
          await this.failRun(workItemId, id, errorMessage(error))
          this.clearDeadline(id)
          this.dependencies.releaseRun(id)
          this.dependencies.emit(
            conversationEventSchema.parse({ conversation: await this.withRun(next.projection()) })
          )
        } finally {
          this.runTransitions.delete(next.id)
          this.reviewControllers.delete(next.id)
        }
      })()
      this.reviewTasks.set(next.id, task)
      void task.finally(() => this.reviewTasks.delete(next.id)).catch(() => undefined)
      return next
    } catch (error) {
      this.dependencies.releaseRun(id)
      throw error
    }
  }

  private async sendReview(
    conversation: CodexConversation,
    run: ImplementationRun,
    request?: Extract<ConversationRequest, { action: 'send' }>
  ): Promise<void> {
    const current = conversation.projection()
    const state = await this.persistence.load()
    if (!state.ok) throw new Error(state.error.message)
    const item = state.value.workItems.find(({ id }) => id === current.workItemId)!
    const project = state.value.projects.find(({ id }) => id === current.projectId)!
    const cwd = await this.dependencies.workItemDirectory(item.id)
    const branch = (
      await executeFile('git', ['branch', '--show-current'], { cwd, windowsHide: true })
    ).stdout.trim()
    if (branch !== item.workspace?.branch)
      throw new Error('Return to the Work Item branch before reviewing.')
    const standards = await Promise.all(
      (project.standardsFiles ?? (await discoverProjectStandards(cwd))).map(async (path) => {
        try {
          return { path, content: await readFile(await resolveStandardFile(cwd, path), 'utf8') }
        } catch (error) {
          return { path, error: errorMessage(error) }
        }
      })
    )
    const results = getReviewChecks(item.timeline).flatMap(({ result }) => (result ? [result] : []))
    const directory = await mkdtemp(join(tmpdir(), 'cubit-review-'))
    const contextFile = join(directory, 'context.json')
    try {
      await writeFile(
        contextFile,
        JSON.stringify(
          {
            standards,
            checks: getReviewChecks(item.timeline).map(({ check }) => check),
            results,
            priorReview: current.turns,
            conversations: state.value.conversations.filter(
              ({ workItemId, purpose }) => workItemId === item.id && purpose !== 'review'
            )
          },
          null,
          2
        )
      )
      const changes = await repositoryChanges(cwd, item.workspace!.baseCommit)
      const prompt = request
        ? `${request.prompt}\n\nCurrent review evidence (including full prior conversations and check outputs): ${JSON.stringify(contextFile)}`
        : buildReviewPrompt({
            workItem: item,
            plan: approvedImplementationPlan(item),
            changedFiles: changes.changedFiles,
            results,
            contextFile
          })
      await conversation.send(
        prompt,
        cwd,
        this.dependencies.connect,
        undefined,
        {
          runId: run.id,
          profile: run.profile,
          ...(!request ? { promptOrigin: 'injected' as const } : {})
        },
        {
          developerInstructions: reviewConversationInstructions,
          attachments: request?.attachments,
          attachmentPolicy: getAttachmentPolicy(
            this.dependencies
              .targets()
              .find(
                ({ providerId, modelId }) =>
                  providerId === run.profile.target.providerId &&
                  modelId === run.profile.target.modelId
              )?.capabilities
          ),
          saveAttachments: (turnId, attachments) =>
            this.persistence.saveAttachments(current.id, turnId, attachments)
        }
      )
      void conversation
        .whenFinished()
        .finally(() => rm(directory, { recursive: true, force: true }))
        .catch(() => undefined)
    } catch (error) {
      await rm(directory, { recursive: true, force: true })
      throw error
    }
  }

  private async sendReviewFollowUp(
    conversation: CodexConversation,
    request: Extract<ConversationRequest, { action: 'send' }>
  ): Promise<ConversationReply> {
    const current = await this.withRun(conversation.projection())
    const run = current.reviewRun
    if (!run || current.turns.at(-1)?.runId !== run.id)
      throw new Error('Retry Review before continuing.')
    const item = await this.planningWorkItem(current.workItemId!)
    if (getWorkItemLifecycle(item.timeline, item.implementationRuns) !== 'review')
      throw new Error('Accept implementation before continuing Review.')
    if (request.permission === 'restricted')
      throw new Error('Review requires workspace-write access.')
    if (request.branch && request.branch !== item.workspace?.branch)
      throw new Error('Review must stay on the Work Item branch.')
    this.validatePlanningTarget(run.profile.target)
    this.dependencies.claimRun(run.id)
    try {
      await this.reopenRun(current.workItemId!, run)
      this.scheduleDeadline(conversation, current.workItemId!, {
        ...run,
        startedAt: new Date().toISOString()
      })
      await this.sendReview(conversation, run, request)
      return conversationReplySchema.parse({
        ok: true,
        conversation: await this.withRun(conversation.projection())
      })
    } catch (error) {
      await this.failRun(current.workItemId!, run.id, errorMessage(error))
      this.clearDeadline(run.id)
      this.dependencies.releaseRun(run.id)
      throw error
    }
  }

  private async retryReview(conversationId: string): Promise<ConversationReply> {
    const conversation = this.conversations.get(conversationId)
    const current = conversation?.projection()
    if (
      !current?.workItemId ||
      current.purpose !== 'review' ||
      conversation!.active ||
      this.runTransitions.has(conversationId)
    )
      throw new Error('Review cannot restart now.')
    const item = await this.planningWorkItem(current.workItemId)
    if (getWorkItemLifecycle(item.timeline, item.implementationRuns) !== 'review')
      throw new Error('Accept implementation before reviewing.')
    const target = current.target!
    this.validatePlanningTarget(target)
    const next = await this.startReview(current, target)
    return conversationReplySchema.parse({
      ok: true,
      conversation: await this.withRun(next.projection())
    })
  }

  private async postReviewChanges(
    conversationId: string,
    prompt?: string
  ): Promise<ConversationReply> {
    const review = this.conversations.get(conversationId)
    const current = review && (await this.withRun(review.projection()))
    if (
      !current?.workItemId ||
      current.purpose !== 'review' ||
      !current.reviewRun ||
      current.turns.at(-1)?.status !== 'completed' ||
      current.turns.at(-1)?.runId !== current.reviewRun.id
    )
      throw new Error('Finish the Review report before generating implementation changes.')
    if (!reviewNeedsImplementationChanges(current))
      throw new Error('Review has no unresolved implementation changes.')
    const state = await this.persistence.load()
    if (!state.ok) throw new Error(state.error.message)
    const item = state.value.workItems.find(({ id }) => id === current.workItemId)!
    const project = state.value.projects.find(({ id }) => id === item.projectId)!
    if (getWorkItemLifecycle(item.timeline, item.implementationRuns) !== 'review')
      throw new Error('This Work Item is not in Review.')
    const implementation = [...this.conversations.values()].find(
      (candidate) =>
        candidate.projection().workItemId === item.id &&
        candidate.projection().purpose === 'implementation'
    )
    const implementationRun = item.implementationRuns.at(-1)
    if (!implementation || implementationRun?.status !== 'completed')
      throw new Error('The accepted implementation conversation is unavailable.')
    if (
      review!.active ||
      implementation.active ||
      this.runTransitions.has(conversationId) ||
      this.runTransitions.has(implementation.id)
    )
      throw new Error('Wait for the active workflow to finish.')
    const target =
      prompt === undefined ? current.reviewRun.profile.target : implementationRun.profile.target
    this.validatePlanningTarget(target)
    const reservation = prompt === undefined ? current.reviewRun.id : implementationRun.id
    this.dependencies.claimRun(reservation)
    this.runTransitions.add(conversationId)
    this.runTransitions.add(implementation.id)
    const controller = new AbortController()
    this.reviewControllers.set(conversationId, controller)
    let started = false
    try {
      if (prompt !== undefined) {
        const reply = await this.resumeImplementation(implementation.id, prompt, true)
        started = true
        return reply
      }
      const implementationChangePrompt = await generateReviewChanges(
        {
          projectId: item.projectId,
          cwd: await this.dependencies.workItemDirectory(item.id),
          target,
          workItem: item,
          plan: approvedImplementationPlan(item),
          review: current,
          checks: getReviewChecks(item.timeline),
          standardsFiles:
            project.standardsFiles ?? (await discoverProjectStandards(project.repositoryLocation))
        },
        this.dependencies.connect,
        controller.signal
      )
      return conversationReplySchema.parse({
        ok: true,
        conversation: current,
        implementationChangePrompt
      })
    } finally {
      this.reviewControllers.delete(conversationId)
      this.runTransitions.delete(conversationId)
      this.runTransitions.delete(implementation.id)
      if (!started) this.dependencies.releaseRun(reservation)
    }
  }

  private async prepareReview(
    conversationId: string,
    complete: boolean
  ): Promise<ConversationReply> {
    const conversation = this.conversations.get(conversationId)
    if (!conversation || conversation.active || this.runTransitions.has(conversationId))
      throw new Error('Wait for Review to finish.')
    const current = await this.withRun(conversation.projection())
    const run = current.reviewRun
    if (
      current.purpose !== 'review' ||
      !current.workItemId ||
      !run ||
      current.turns.at(-1)?.status !== 'completed' ||
      current.turns.at(-1)?.runId !== run.id
    )
      throw new Error('Finish the Review report before continuing.')
    const state = await this.persistence.load()
    if (!state.ok) throw new Error(state.error.message)
    const item = state.value.workItems.find(({ id }) => id === current.workItemId)!
    if (getWorkItemLifecycle(item.timeline, item.implementationRuns) !== 'review')
      throw new Error('This Work Item is not in Review.')
    const project = state.value.projects.find(({ id }) => id === item.projectId)!
    const cwd = await this.dependencies.workItemDirectory(item.id)
    if (complete && (await new GitHubWorkspace().remotes(cwd)).length)
      throw new Error(
        'This Project has a valid GitHub remote. Open the pull request details instead.'
      )
    this.dependencies.claimRun(run.id)
    this.runTransitions.add(conversationId)
    const controller = new AbortController()
    this.reviewControllers.set(conversationId, controller)
    try {
      const branch = (
        await executeFile('git', ['branch', '--show-current'], { cwd, windowsHide: true })
      ).stdout.trim()
      if (branch !== item.workspace!.branch)
        throw new Error('Return to the Work Item branch before completing Review.')
      const pending = await repositoryChanges(cwd, 'HEAD')
      if (pending.changedFiles.length) {
        const tree = await this.snapshotTree(cwd)
        const message = await generateCommitMessage(
          item.projectId,
          cwd,
          this.dependencies.preferredTarget('git.commitMessageTarget') ?? run.profile.target,
          project.commitInstructions,
          pending.workingTreeDiff,
          this.dependencies.connect
        )
        if (tree !== (await this.snapshotTree(cwd)))
          throw new Error(
            'Files changed while generating the commit message. Retry Review completion.'
          )
        try {
          await executeFile('git', ['add', '-A', '--', '.'], { cwd, windowsHide: true })
          await executeFile('git', ['commit', '-m', message], { cwd, windowsHide: true })
        } catch (error) {
          throw new WorkspaceGitError('commit the Review changes', error)
        }
      }
      const tree = await this.snapshotTree(cwd)
      await this.runChecks(item.id, run.id, project.checks, cwd, controller.signal)
      if (controller.signal.aborted) throw new Error('Review verification interrupted.')
      if (
        tree !== (await this.snapshotTree(cwd)) ||
        (await repositoryChanges(cwd, 'HEAD')).changedFiles.length
      )
        throw new Error(
          'Checks changed files. Inspect the changes and retry to commit and verify them.'
        )
      const commit = (
        await executeFile('git', ['rev-parse', 'HEAD'], { cwd, windowsHide: true })
      ).stdout.trim()
      const changes = await repositoryChanges(cwd, item.workspace!.baseCommit)
      if (complete)
        await mergeLocalReview(
          await this.dependencies.executionDirectory(item.projectId),
          item.workspace!.sourceBranch,
          commit
        )
      const now = new Date().toISOString()
      const output = current.turns.at(-1)!.assistantText
      const saved = await this.persistence.update((state) => ({
        ok: true,
        value: {
          ...state,
          workItems: state.workItems.map((candidate) =>
            candidate.id === item.id
              ? {
                  ...candidate,
                  reviewRuns: candidate.reviewRuns.map((entry) =>
                    entry.id === run.id
                      ? {
                          ...entry,
                          status: 'completed' as const,
                          finishedAt: now,
                          stageResult: { content: output, ...changes, acceptedAt: now }
                        }
                      : entry
                  ),
                  timeline: [
                    ...candidate.timeline,
                    createWorkItemTimelineEntry(
                      {
                        type: 'review_prepared',
                        agentRunId: run.id,
                        description: 'Review changes committed and checks completed.',
                        payload: { commit, output }
                      },
                      now
                    ),
                    ...(complete
                      ? [
                          createWorkItemTimelineEntry({
                            type: 'task_completed',
                            description: 'Implementation accepted after Review.'
                          })
                        ]
                      : [])
                  ]
                }
              : candidate
          )
        }
      }))
      if (!saved.ok) throw new Error(saved.error.message)
      this.dependencies.emit(
        conversationEventSchema.parse({
          conversation: await this.withRun(conversation.projection())
        })
      )
      return conversationReplySchema.parse({
        ok: true,
        conversation: await this.withRun(conversation.projection())
      })
    } finally {
      this.runTransitions.delete(conversationId)
      this.reviewControllers.delete(conversationId)
      this.dependencies.releaseRun(run.id)
    }
  }

  private async runChecks(
    workItemId: string,
    runId: string,
    checks: readonly ProjectCheck[],
    workingDirectory: string,
    signal?: AbortSignal
  ): Promise<CheckResult[]> {
    await this.appendTimeline(workItemId, {
      agentRunId: runId,
      type: 'checks_started',
      payload: [...checks],
      description: `Running ${checks.length} Project check${checks.length === 1 ? '' : 's'}.`
    })
    const results: CheckResult[] = []
    for (const check of checks) {
      await this.appendTimeline(workItemId, {
        agentRunId: runId,
        type: 'check_started',
        description: `Running ${check.name}.`.slice(0, 300),
        payload: check
      })
      const result = await this.checkRunner.run(check, workingDirectory, signal)
      results.push(result)
      await this.appendTimeline(workItemId, {
        agentRunId: runId,
        type: result.outcome === 'pass' ? 'check_successful' : 'check_failed',
        description: `${check.name}: ${result.outcome}.`,
        payload: result
      })
    }
    const successful = results.filter(({ outcome }) => outcome === 'pass').length
    const cancelled = results.filter(({ outcome }) => outcome === 'cancelled').length
    const failed = results.length - successful - cancelled
    await this.appendTimeline(workItemId, {
      agentRunId: runId,
      type: 'checks_complete',
      description: `Checks complete: ${successful} successful, ${failed} failed, ${cancelled} cancelled.`,
      payload: { successful, failed, cancelled }
    })
    return results
  }

  private async appendTimeline(
    workItemId: string,
    entry: WorkItemTimelineEntryInput
  ): Promise<void> {
    const saved = await this.persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        workItems: state.workItems.map((item) =>
          item.id === workItemId
            ? { ...item, timeline: [...item.timeline, createWorkItemTimelineEntry(entry)] }
            : item
        )
      }
    }))
    if (!saved.ok) throw new Error(saved.error.message)
    for (const conversation of this.conversations.values())
      if (conversation.projection().workItemId === workItemId)
        this.dependencies.emit(
          conversationEventSchema.parse({
            conversation: await this.withRun(conversation.projection())
          })
        )
  }

  private async validateTurnMethod(
    conversationId: string,
    method: SkillMethod,
    target: Conversation['target'],
    cwd: string
  ): Promise<void> {
    try {
      await this.skillMethods.validate(
        method,
        await this.loadSkills(conversationId, target, true, cwd)
      )
    } catch (error) {
      this.methodBlockedConversations.add(conversationId)
      throw error
    }
  }

  private async emitProjectConversations(projectId: string): Promise<void> {
    for (const conversation of this.conversations.values()) {
      const projection = conversation.projection()
      if (
        projection.projectId === projectId &&
        projection.workItemId &&
        (projection.purpose === 'planning' || projection.purpose === 'implementation')
      )
        this.dependencies.emit(
          conversationEventSchema.parse({
            conversation: await this.withRun(projection)
          })
        )
    }
  }

  private async methodRestartAvailable(
    conversation: Conversation,
    item: WorkItemData | undefined,
    project: ProjectData | undefined
  ): Promise<boolean> {
    if (!item || (conversation.purpose !== 'planning' && conversation.purpose !== 'implementation'))
      return false
    const expectedStage = conversation.purpose === 'implementation' ? 'implementing' : 'planning'
    if (getWorkItemLifecycle(item.timeline, item.implementationRuns) !== expectedStage) return false
    if (conversation.purpose === 'planning') {
      if (!item.timeline.some(({ type }) => type === 'planning_requested')) return false
    } else {
      const prior = conversation.implementationRun
      if (!prior || prior.status === 'completed' || !approvedImplementationPlan(item)) return false
    }
    if (this.methodBlockedConversations.has(conversation.id)) return true
    if (conversation.purpose === 'planning') {
      const latestPlanningEvent = item.timeline.findLast(
        ({ type }) => type === 'planning_requested' || type === 'planning_failed'
      )
      if (
        latestPlanningEvent?.type === 'planning_failed' &&
        latestPlanningEvent.payload.methodError
      )
        return true
    }
    const pinned =
      conversation.turns.findLast((turn) => turn.method)?.method ??
      (conversation.purpose === 'planning'
        ? item.executionInput?.methods.planning
        : item.executionInput?.methods.implementation)
    if (!pinned) return false
    if (
      pinned.slot === conversation.purpose &&
      (project?.skillPreset?.revision ?? null) !== pinned.presetRevision
    )
      return true
    if (!pinned.selected.length) return false
    try {
      const cwd =
        conversation.purpose === 'implementation'
          ? await this.dependencies.workItemDirectory(item.id)
          : await this.conversationDirectory(conversation)
      return await this.skillMethods.hasChanged(
        relocateMethod(pinned, project?.repositoryLocation, cwd)
      )
    } catch {
      return true
    }
  }

  private async withRun(conversation: Conversation): Promise<Conversation> {
    if (
      !conversation.workItemId ||
      !['planning', 'implementation', 'review'].includes(conversation.purpose)
    )
      return conversation
    const state = await this.persistence.load()
    if (!state.ok) throw new Error(state.error.message)
    const item = state.value.workItems.find(({ id }) => id === conversation.workItemId)
    const project = item ? state.value.projects.find(({ id }) => id === item.projectId) : undefined
    const run =
      conversation.purpose === 'review'
        ? { reviewRun: item?.reviewRuns.at(-1) ?? null }
        : conversation.purpose === 'implementation'
          ? { implementationRun: item?.implementationRuns.at(-1) ?? null }
          : {}
    const enriched: Conversation = { ...conversation, ...run }
    if (conversation.purpose === 'review') return enriched
    return {
      ...enriched,
      methodRestartAvailable: await this.methodRestartAvailable(enriched, item, project)
    }
  }

  private async updateRun(conversation: Conversation): Promise<void> {
    const turn = conversation.turns.at(-1)
    if (!conversation.workItemId || !turn?.runId) return
    const current = await this.persistence.load()
    if (!current.ok) throw new Error(current.error.message)
    const run = current.value.workItems
      .find(({ id }) => id === conversation.workItemId)
      ?.[conversation.purpose === 'review' ? 'reviewRuns' : 'implementationRuns'].find(
        ({ id }) => id === turn.runId
      )
    if (run?.finishedAt) return
    if (!run) return
    const terminal = turn.status === 'failed'
    const paused = turn.status === 'interrupted'
    const runStatus = terminal ? 'failed' : paused ? 'paused' : 'active'
    const events = this.implementationEvents(conversation, run.id)
    if (terminal && run.status !== 'failed')
      events.push({
        agentRunId: run.id,
        type: 'implementation_error',
        description: 'Implementation Run failed.',
        payload: { message: turn.error ?? 'Agent Runtime Turn failed.', terminal: true }
      })

    if (!isConversationTurnActive(turn) && !this.settledTurns.has(turn.id)) {
      this.settledTurns.add(turn.id)
      this.clearDeadline(turn.runId)
      this.dependencies.releaseRun(turn.runId)
    }
    if (!events.length && run.status === runStatus && run.turnId === turn.id) return
    const saved = await this.persistence.update((state) => ({
      ok: true,
      value: {
        ...state,
        workItems: state.workItems.map((item) =>
          item.id === conversation.workItemId
            ? {
                ...item,
                timeline: [
                  ...item.timeline,
                  ...events.map((entry) => createWorkItemTimelineEntry(entry))
                ],
                [conversation.purpose === 'review' ? 'reviewRuns' : 'implementationRuns']: item[
                  conversation.purpose === 'review' ? 'reviewRuns' : 'implementationRuns'
                ].map((run) =>
                  run.id === turn.runId
                    ? {
                        ...run,
                        turnId: turn.id,
                        status: runStatus,
                        finishedAt: terminal ? (run.finishedAt ?? new Date().toISOString()) : null
                      }
                    : run
                )
              }
            : item
        )
      }
    }))
    if (!saved.ok) throw new Error(saved.error.message)
  }

  private implementationEvents(
    conversation: Conversation,
    runId: string
  ): WorkItemTimelineEntryInput[] {
    const events: WorkItemTimelineEntryInput[] = []
    for (const turn of conversation.turns.filter(({ runId: id }) => id === runId)) {
      for (const activity of turn.activities) {
        if (activity.type !== 'failure' || this.recordedActivityIds.has(activity.id)) continue
        this.recordedActivityIds.add(activity.id)
        events.push({
          agentRunId: runId,
          type: activity.status === 'failed' ? 'implementation_error' : 'implementation_warning',
          description: 'Implementation agent reported a problem.',
          payload: { message: activity.detail || activity.title, terminal: false }
        })
      }
    }
    return events
  }

  private async failRun(workItemId: string, runId: string, message: string): Promise<void> {
    const saved = await this.persistence.update((state) => {
      const workItem = state.workItems.find(({ id }) => id === workItemId)
      const run =
        workItem && workItem[runCollection(workItem, runId)].find(({ id }) => id === runId)
      if (!workItem || !run || run.finishedAt) return { ok: true, value: state }
      return {
        ok: true,
        value: {
          ...state,
          workItems: state.workItems.map((item) =>
            item.id === workItemId
              ? {
                  ...item,
                  timeline: [
                    ...item.timeline,
                    createWorkItemTimelineEntry({
                      agentRunId: runId,
                      type: 'implementation_error',
                      description: 'Implementation Run failed.',
                      payload: { message, terminal: true }
                    })
                  ],
                  [runCollection(item, runId)]: item[runCollection(item, runId)].map((candidate) =>
                    candidate.id === runId
                      ? {
                          ...candidate,
                          status: 'failed' as const,
                          finishedAt: new Date().toISOString()
                        }
                      : candidate
                  )
                }
              : item
          )
        }
      }
    })
    if (!saved.ok) throw new Error(saved.error.message)
  }

  private deadline(run: ImplementationRun): number {
    return Date.parse(run.startedAt) + run.profile.executionLimits.wallClockMinutes * 60_000
  }

  private scheduleDeadline(
    conversation: CodexConversation,
    workItemId: string,
    run: ImplementationRun
  ): void {
    this.clearDeadline(run.id)
    const timer = setTimeout(
      () =>
        void (async () => {
          const message = 'Implementation Run exceeded its wall-clock limit.'
          if (conversation.active) await conversation.stop(message)
          else {
            await this.failRun(workItemId, run.id, message)
            this.dependencies.emit(
              conversationEventSchema.parse({
                conversation: await this.withRun(conversation.projection())
              })
            )
          }
          this.dependencies.releaseRun(run.id)
          this.clearDeadline(run.id)
        })().catch(() => undefined),
      Math.max(0, this.deadline(run) - Date.now())
    )
    timer.unref()
    this.implementationDeadlines.set(run.id, timer)
  }

  private clearDeadline(runId: string): void {
    const timer = this.implementationDeadlines.get(runId)
    if (timer) clearTimeout(timer)
    this.implementationDeadlines.delete(runId)
  }

  private async persist(changed?: Conversation): Promise<void> {
    const result = await this.persistence.update((state) => {
      if (
        changed &&
        changed.workItemId &&
        !state.workItems.some(({ id }) => id === changed.workItemId)
      ) {
        this.conversations.delete(changed.id)
        return { ok: false, error: { code: 'invalid', message: 'The Work Item was deleted.' } }
      }
      if (
        changed &&
        changed.projectId &&
        state.projects.length > 0 &&
        !state.projects.some(({ id }) => id === changed.projectId)
      ) {
        this.conversations.delete(changed.id)
        return {
          ok: false,
          error: { code: 'invalid', message: 'The Project was deleted.' }
        }
      }
      const next = changed
        ? replaceConversation(state.conversations, toRecord(changed))
        : state.conversations.filter(({ id }) => this.conversations.has(id))
      return { ok: true, value: { ...state, conversations: next } }
    })
    if (!result.ok) throw new Error(result.error.message)
  }
}

function planningIsAccepted(workItem?: WorkItemData): boolean {
  return Boolean(
    approvedImplementationPlan(workItem) ??
    workItem?.promotion?.planningResult.acceptedAt ??
    workItem?.manualPlanningResult?.acceptedAt
  )
}

function approvedImplementationPlan(workItem?: WorkItemData): string | null {
  if (!workItem) return null
  const accepted = getCurrentWorkItemTimeline(workItem.timeline).findLast(
    ({ type }) => type === 'implementation_plan_accepted'
  )
  return accepted?.type === 'implementation_plan_accepted'
    ? (accepted.payload?.content ?? null)
    : null
}

function publicSkills(skills: Array<ConversationSkill & { path: string }>): ConversationSkill[] {
  return skills
    .filter(({ userInvocable }) => userInvocable !== false)
    .map((skill) => ({ ...skill }))
}

function errorMessage(error: unknown): string {
  return (error instanceof Error ? error.message : 'Implementation Run failed.').slice(0, 300)
}

function skillCacheKey(projectId: string, target: Conversation['target']): string {
  return `${projectId}:${target?.providerId ?? ''}:${target?.modelId ?? ''}:${target?.effort ?? ''}`
}

async function branchDescendsFrom(cwd: string, base: string, branch: string): Promise<boolean> {
  try {
    await executeFile(
      'git',
      /^[0-9a-f]{40,64}$/.test(base)
        ? ['merge-base', '--is-ancestor', base, branch]
        : ['merge-base', base, branch],
      {
        cwd,
        windowsHide: true
      }
    )
    return true
  } catch {
    return false
  }
}

function recover(record: ConversationRecord): ConversationRecord {
  const turn = record.turns.at(-1)
  if (!turn || !isConversationTurnActive(turn)) return record
  const now = new Date().toISOString()
  const error = 'Conversation Turn interrupted by application restart.'
  return {
    ...record,
    turns: record.turns.map((candidate) =>
      candidate.id === turn.id
        ? { ...candidate, status: 'interrupted', error, updatedAt: now }
        : candidate
    ),
    status: 'interrupted',
    error,
    updatedAt: now
  }
}

function replaceConversation(
  conversations: ConversationRecord[],
  changed: ConversationRecord
): ConversationRecord[] {
  const index = conversations.findIndex(({ id }) => id === changed.id)
  if (index === -1) return [...conversations, changed]
  const next = [...conversations]
  next[index] = changed
  return next
}

function toRecord(conversation: Conversation): ConversationRecord {
  const { implementationRun: _run, reviewRun: _reviewRun, ...record } = conversation
  void _run
  void _reviewRun
  return {
    ...record,
    turns: conversation.turns.map((turn) => ({
      id: turn.id,
      messages: turn.messages,
      citations: turn.citations,
      activities: turn.activities,
      promptOrigin: turn.promptOrigin,
      attachmentNames: turn.attachmentNames,
      attachmentMimeTypes: turn.attachmentMimeTypes,
      runId: turn.runId,
      status: turn.status,
      error: turn.error,
      ...(turn.implementationPlan ? { implementationPlan: turn.implementationPlan } : {}),
      ...(turn.method ? { method: turn.method } : {}),
      ...(turn.executionInput ? { executionInput: turn.executionInput } : {}),
      ...(turn.diff ? { diff: turn.diff } : {}),
      createdAt: turn.createdAt,
      updatedAt: turn.updatedAt
    }))
  }
}

const executeFile = promisify(execFile)

async function repositoryStatus(cwd: string): Promise<string[]> {
  try {
    const { stdout } = await executeFile('git', ['status', '--short'], { cwd, windowsHide: true })
    return stdout
      .split(/\r?\n/)
      .map((line) => line.trimEnd())
      .filter(Boolean)
  } catch (error) {
    throw new WorkspaceGitError('inspect repository status', error)
  }
}

function relocateMethod(
  pinned: SkillMethod,
  repository: string | undefined,
  cwd: string
): SkillMethod {
  if (!repository) return pinned
  const relocate = (path: string): string => {
    const local = relative(repository, path)
    return !isAbsolute(local) && local !== '..' && !local.startsWith(`..${sep}`)
      ? resolve(cwd, local)
      : path
  }
  return {
    ...pinned,
    selected: pinned.selected.map((skill) => {
      const path = relocate(skill.path)
      if (path === skill.path) return skill
      const files = skill.files.map((file) => ({ ...file, path: relocate(file.path) }))
      return {
        ...skill,
        path,
        files,
        digest: createHash('sha256').update(JSON.stringify(files)).digest('hex')
      }
    })
  }
}

async function repositoryChanges(
  cwd: string,
  baseCommit: string,
  fullContext = false
): Promise<{
  changedFiles: string[]
  committedDiff: string
  workingTreeDiff: string
}> {
  try {
    return await collectRepositoryChanges(cwd, baseCommit, fullContext)
  } catch (error) {
    throw new WorkspaceGitError('collect workspace changes', error)
  }
}

async function collectRepositoryChanges(
  cwd: string,
  baseCommit: string,
  fullContext: boolean
): Promise<{ changedFiles: string[]; committedDiff: string; workingTreeDiff: string }> {
  const context = fullContext ? ['--unified=999999'] : []
  const [diff, untracked, committedDiff, unstagedDiff, stagedDiff] = await Promise.all([
    executeFile('git', ['diff', '--name-only', '-z', baseCommit], { cwd, windowsHide: true }),
    executeFile('git', ['ls-files', '--others', '--exclude-standard', '-z'], {
      cwd,
      windowsHide: true
    }),
    executeFile('git', ['diff', '--no-ext-diff', ...context, `${baseCommit}..HEAD`], {
      cwd,
      windowsHide: true,
      maxBuffer: 10_000_000
    }),
    executeFile('git', ['diff', '--no-ext-diff', ...context], {
      cwd,
      windowsHide: true,
      maxBuffer: 10_000_000
    }),
    executeFile('git', ['diff', '--no-ext-diff', ...context, '--cached', 'HEAD'], {
      cwd,
      windowsHide: true,
      maxBuffer: 10_000_000
    })
  ])
  const untrackedFiles = untracked.stdout.split('\0').filter(Boolean)
  const untrackedDiffs = await Promise.all(
    untrackedFiles.map(async (file) => {
      try {
        return (
          await executeFile(
            'git',
            ['diff', '--no-index', '--no-ext-diff', '--', '/dev/null', file],
            {
              cwd,
              windowsHide: true,
              maxBuffer: 10_000_000
            }
          )
        ).stdout
      } catch (error) {
        if (
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          error.code === 1 &&
          'stdout' in error &&
          typeof error.stdout === 'string'
        )
          return error.stdout
        throw error
      }
    })
  )
  return {
    changedFiles: [...new Set([...diff.stdout.split('\0').filter(Boolean), ...untrackedFiles])],
    committedDiff: committedDiff.stdout,
    workingTreeDiff: [stagedDiff.stdout, unstagedDiff.stdout, ...untrackedDiffs]
      .filter(Boolean)
      .join('\n')
  }
}

function runCollection(item: WorkItemData, runId: string): 'implementationRuns' | 'reviewRuns' {
  return item.reviewRuns.some(({ id }) => id === runId) ? 'reviewRuns' : 'implementationRuns'
}
