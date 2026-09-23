import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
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
import { createWorkItemTimelineEntry } from '../../shared/workItemTimeline.ts'
import { CodexConversation, type CodexConnection } from './CodexConversation.ts'

interface ConversationSkillCacheEntry {
  projectId: string
  skills: Array<ConversationSkill & { path: string }>
  target: Conversation['target']
}

export class ConversationService {
  private readonly conversations = new Map<string, CodexConversation>()
  private readonly skillCache = new Map<string, ConversationSkillCacheEntry>()
  private readonly skillProcesses = new WeakSet<CodexConnection['process']>()

  constructor(
    private readonly executionDirectory: (projectId: string) => Promise<string>,
    private readonly connect: CodexConnector,
    private readonly emit: (event: ConversationEvent) => void,
    private readonly persistence?: PersistenceService,
    private readonly targets: () => AvailableModelTarget[] = () => [],
    private readonly defaultTarget: () => Conversation['target'] = () => {
      const target = this.targets()[0]
      return target
        ? {
            providerId: target.providerId,
            modelId: target.modelId,
            effort: target.defaultEffort
          }
        : null
    },
    private readonly emitSkills: (event: ConversationSkillsEvent) => void = () => {}
  ) {}

  async load(): Promise<PersistenceResult<void>> {
    if (!this.persistence) return { ok: true, value: undefined }
    const result = await this.persistence.load()
    if (!result.ok) return result
    const canRestoreOrphans = result.value.projects.length === 0
    try {
      for (const record of result.value.conversations) {
        if (!canRestoreOrphans && !result.value.projects.some(({ id }) => id === record.projectId))
          continue
        const recovered = recover(record)
        const conversation = this.create(recovered.projectId, recovered)
        this.conversations.set(recovered.id, conversation)
        if (recovered !== record) await this.persist(conversation.projection())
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
    const request = parsed.data

    if (request.action === 'listSkills') {
      const conversation =
        'conversationId' in request ? this.conversations.get(request.conversationId) : undefined
      if ('conversationId' in request && !conversation)
        return conversationReplySchema.parse({ ok: false, error: 'Conversation was not found.' })
      const projectId = conversation?.projectId ?? ('projectId' in request ? request.projectId : '')
      try {
        const target =
          conversation?.projection().target ?? ('target' in request ? request.target : undefined)
        const skills = publicSkills(await this.loadSkills(projectId, target))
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
      return conversationReplySchema.parse({
        ok: true,
        conversation: conversation ?? null,
        planningAccepted: conversation ? await this.planningAccepted(conversation) : undefined
      })
    }

    try {
      if (request.action === 'promote')
        return await this.promote(request.conversationId, request.turnId)
      if (request.action === 'acceptPlanning')
        return await this.acceptPlanning(request.conversationId)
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
        const selected = conversation.projection().target
        const target =
          selected &&
          this.targets().find(
            ({ providerId, modelId }) =>
              providerId === selected.providerId && modelId === selected.modelId
          )
        if (selected && !target)
          throw new Error(
            'The selected Model Target is unavailable. Retry or choose another target.'
          )
        if (selected?.effort && !target?.efforts?.includes(selected.effort))
          throw new Error('Choose a supported reasoning effort.')
        const wasRegistered = this.conversations.get(conversation.id) === conversation
        const cwd = await this.executionDirectory(conversation.projectId)
        if (wasRegistered && this.conversations.get(conversation.id) !== conversation)
          return conversationReplySchema.parse({
            ok: false,
            error: 'Conversation was deleted before the Turn could start.'
          })
        this.conversations.set(conversation.id, conversation)
        const skillName = request.prompt.match(/(?:^|\s)\$([\w:-]+)(?=\s|$)/)?.[1]
        const skill = skillName
          ? (await this.loadSkills(conversation.projectId, conversation.projection().target)).find(
              ({ name }) => name === skillName
            )
          : undefined
        await conversation.send(request.prompt, cwd, this.connect, skill)
      } else this.conversations.set(conversation.id, conversation)

      if (request.action === 'rename') await conversation.rename(request.title)
      else if (request.action === 'respondToElicitation')
        await conversation.respondToElicitation(request.activityId, request.response)
      else if (request.action === 'selectTarget') {
        const target = this.targets().find(
          ({ providerId, modelId }) =>
            providerId === request.target.providerId && modelId === request.target.modelId
        )
        if (!target) throw new Error('Choose an available Model Target.')
        if (request.target.effort && !target.efforts?.includes(request.target.effort))
          throw new Error('Choose a supported reasoning effort.')
        await conversation.selectTarget(request.target)
      } else if (request.action === 'delete') {
        if (conversation.active)
          return conversationReplySchema.parse({
            ok: false,
            error: 'Active Conversations cannot be deleted.'
          })
        this.conversations.delete(conversation.id)
        await this.persist()
        return conversationReplySchema.parse({ ok: true, conversation: null })
      } else if (request.action === 'stop') await conversation.stop()
      return conversationReplySchema.parse({ ok: true, conversation: conversation.projection() })
    } catch (error) {
      return conversationReplySchema.parse({
        ok: false,
        error:
          error instanceof Error &&
          (error.message === 'A Conversation Turn is already active.' ||
            error.message === 'Conversation was not found.' ||
            error.message === 'Choose an available Model Target.' ||
            error.message === 'Choose a supported reasoning effort.' ||
            error.message === 'Model Target cannot change during an active Turn.' ||
            error.message === 'Conversation is already bound to a Work Item.' ||
            error.message === 'Conversation is not bound to a Work Item.' ||
            error.message === 'Choose a completed assistant design.' ||
            error.message === 'Planning result is already accepted.' ||
            error.message === 'Elicitation is no longer active.' ||
            error.message === 'Elicitation response is invalid.' ||
            error.message ===
              'The selected Model Target is unavailable. Retry or choose another target.')
            ? error.message
            : request.action === 'rename'
              ? 'Conversation could not be renamed.'
              : request.action === 'delete'
                ? 'Conversation could not be deleted.'
                : request.action === 'stop'
                  ? 'Conversation could not be stopped.'
                  : 'Conversation Turn could not start. Check Codex and the Project repository.'
      })
    }
  }

  async processStopped(): Promise<void> {
    await Promise.all(
      [...this.conversations.values()].map((conversation) => conversation.processStopped())
    )
  }

  async flush(): Promise<void> {
    await Promise.all([...this.conversations.values()].map((conversation) => conversation.flush()))
  }

  hasActiveTurn(projectId?: string): boolean {
    return [...this.conversations.values()].some(
      (conversation) => (!projectId || conversation.projectId === projectId) && conversation.active
    )
  }

  deleteProject(projectId: string): void {
    for (const [key, cache] of this.skillCache)
      if (cache.projectId === projectId) this.skillCache.delete(key)
    for (const [id, conversation] of this.conversations)
      if (conversation.projectId === projectId) this.conversations.delete(id)
  }

  private async loadSkills(
    projectId: string,
    target: Conversation['target'] = this.defaultTarget(),
    forceReload = false
  ): Promise<Array<ConversationSkill & { path: string }>> {
    const key = skillCacheKey(projectId, target)
    const cached = this.skillCache.get(key)
    if (cached && !forceReload) return cached.skills
    const cwd = await this.executionDirectory(projectId)
    const connection = await this.connect(new AbortController().signal, target)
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
            void this.loadSkills(cache.projectId, cache.target, true)
              .then((skills) =>
                this.emitSkills({
                  projectId: cache.projectId,
                  skills: publicSkills(skills),
                  target: cache.target
                })
              )
              .catch(() => undefined)
          return true
        }
        return false
      })
    }
    const result = await connection.process.request(
      'skills/list',
      { cwds: [cwd], forceReload },
      skillsListSchema
    )
    const skills = (result.data.find((entry) => entry.cwd === cwd)?.skills ?? [])
      .filter(({ enabled, userInvocable }) => enabled && userInvocable !== false)
      .map(({ name, description, path }) => ({ name, description, path }))
    this.skillCache.set(key, { projectId, skills, target })
    return skills
  }

  private recent(projectId: string): Conversation[] {
    return this.recentConversations(projectId).map((conversation) => conversation.projection())
  }

  private recentConversations(projectId: string): CodexConversation[] {
    return [...this.conversations.values()]
      .filter((conversation) => conversation.projectId === projectId)
      .sort((left, right) => {
        const activity = right.projection().updatedAt.localeCompare(left.projection().updatedAt)
        return activity || right.id.localeCompare(left.id)
      })
  }

  private create(
    projectId: string,
    saved?: ConversationRecord,
    initialTarget: Conversation['target'] = this.defaultTarget()
  ): CodexConversation {
    return new CodexConversation(
      projectId,
      async (conversation) => {
        await this.persist(conversation)
        this.emit(conversationEventSchema.parse({ conversation }))
      },
      saved,
      initialTarget
    )
  }

  private async promote(conversationId: string, turnId: string): Promise<ConversationReply> {
    if (!this.persistence) throw new Error('Conversation promotion is unavailable.')
    const conversation = this.conversations.get(conversationId)?.projection()
    if (!conversation) throw new Error('Conversation was not found.')
    if (conversation.workItemId) throw new Error('Conversation is already bound to a Work Item.')
    const objective = conversation.turns[0]?.messages.find(({ role }) => role === 'user')
    const selectedTurn = conversation.turns.find(({ id }) => id === turnId)
    const design = selectedTurn?.messages.find(({ role }) => role === 'assistant')
    if (!objective || selectedTurn?.status !== 'completed' || !design?.content.trim())
      throw new Error('Choose a completed assistant design.')

    const cwd = await this.executionDirectory(conversation.projectId)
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
              projectId: conversation.projectId,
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
              workspace: null
            }
          ]
        }
      }
    })
    if (!saved.ok) throw new Error(saved.error.message)
    const restored = this.create(promoted.projectId, promoted)
    this.conversations.set(promoted.id, restored)
    const projection = restored.projection()
    this.emit(conversationEventSchema.parse({ conversation: projection }))
    return conversationReplySchema.parse({
      ok: true,
      conversation: projection,
      planningAccepted: false
    })
  }

  private async acceptPlanning(conversationId: string): Promise<ConversationReply> {
    if (!this.persistence) throw new Error('Planning acceptance is unavailable.')
    const conversation = this.conversations.get(conversationId)?.projection()
    if (!conversation?.workItemId) throw new Error('Conversation is not bound to a Work Item.')
    const acceptedAt = new Date().toISOString()
    const saved = await this.persistence.update((state) => {
      const workItem = state.workItems.find(({ id }) => id === conversation.workItemId)
      if (!workItem?.promotion) {
        return {
          ok: false,
          error: { code: 'invalid', message: 'Promoted Work Item was not found.' }
        }
      }
      if (workItem.promotion.planningResult.acceptedAt)
        return {
          ok: false,
          error: { code: 'invalid', message: 'Planning result is already accepted.' }
        }
      const promotion = workItem.promotion
      return {
        ok: true,
        value: {
          ...state,
          workItems: state.workItems.map((item) =>
            item.id === workItem.id
              ? {
                  ...item,
                  promotion: {
                    ...promotion,
                    planningResult: { ...promotion.planningResult, acceptedAt }
                  },
                  timeline: [
                    ...item.timeline,
                    createWorkItemTimelineEntry({
                      type: 'moved_to_implementing',
                      description: 'Planning Stage Result accepted.'
                    })
                  ]
                }
              : item
          )
        }
      }
    })
    if (!saved.ok) throw new Error(saved.error.message)
    return conversationReplySchema.parse({ ok: true, conversation, planningAccepted: true })
  }

  private async planningAccepted(conversation: Conversation): Promise<boolean | undefined> {
    if (!this.persistence || !conversation.workItemId) return undefined
    const state = await this.persistence.load()
    if (!state.ok) throw new Error(state.error.message)
    return Boolean(
      state.value.workItems.find(({ id }) => id === conversation.workItemId)?.promotion
        ?.planningResult.acceptedAt
    )
  }

  private async persist(changed?: Conversation): Promise<void> {
    if (!this.persistence) return
    const result = await this.persistence.update((state) => {
      if (
        changed &&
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

function publicSkills(skills: Array<ConversationSkill & { path: string }>): ConversationSkill[] {
  return skills.map(({ name, description }) => ({ name, description }))
}

function skillCacheKey(projectId: string, target: Conversation['target']): string {
  return `${projectId}:${target?.providerId ?? ''}:${target?.modelId ?? ''}:${target?.effort ?? ''}`
}

type CodexConnector = (
  signal: AbortSignal,
  target: Conversation['target']
) => Promise<CodexConnection>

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
  return {
    ...conversation,
    turns: conversation.turns.map((turn) => ({
      id: turn.id,
      messages: turn.messages,
      activities: turn.activities,
      status: turn.status,
      error: turn.error,
      createdAt: turn.createdAt,
      updatedAt: turn.updatedAt
    }))
  }
}

const executeFile = promisify(execFile)

async function repositoryStatus(cwd: string): Promise<string[]> {
  const { stdout } = await executeFile('git', ['status', '--short'], { cwd, windowsHide: true })
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter(Boolean)
}
