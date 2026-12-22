import { UserFacingError } from '../UserFacingError.ts'
import { executionInputContext, type ExecutionInput } from '../../shared/executionInput.ts'
import { randomUUID } from 'node:crypto'
import {
  implementationPlanSchema,
  implementationPlanSections
} from '../../shared/implementationPlan.ts'
import { extractImplementationPlan } from '../../shared/planning.ts'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import {
  getAttachmentPolicy,
  validateAttachments,
  type AttachmentPolicy
} from '../../shared/attachmentPolicy.ts'
import {
  conversationTitleFromPrompt,
  conversationActivityTitleMax,
  conversationTextMax,
  conversationCitationSchema,
  isConversationTurnActive,
  type ConversationActivity,
  type Conversation,
  type ConversationModelTarget,
  type ConversationMessage,
  type ConversationRecord,
  type ConversationSkill,
  type ConversationTurnRecord,
  type ConversationPermission,
  type ConversationAttachment,
  type PermissionDecision
} from '../../shared/conversations.ts'
import {
  runtimeMessageSchema,
  emptyResultSchema,
  threadStartSchema,
  turnStartSchema,
  type RuntimeActivityItem,
  type ElicitationRequestedSchema
} from './protocol.ts'
import type { AgentRuntimeProcess } from './AgentRuntimeProcess.ts'
import type { ConnectRuntime } from './RuntimeConnection.ts'
import { isInsideWorkspace } from './runtimeProtocol.ts'
import type { ExecutionProfile } from '../../shared/implementationRuns.ts'
import { cubitMethodInstructions, type SkillMethod } from '../../shared/skillMethods.ts'

type ChangeListener = (conversation: Conversation) => Promise<void> | void
const implementationInstructions = `Implement through an iterative conversation. Work only inside the current Git worktree. Stay on its primary branch; temporary branches are allowed for complex work, but return to the primary branch with one HEAD before presenting changes. Never create commits: the application commits only when the user accepts the implementation. Never modify, merge, rebase, or check out a branch used by another worktree. Never interact with Git remotes, publish, deploy, or cause external side effects through tools or MCPs. You may read files outside the repository, but never create, edit, or remove them. Follow repository instructions unless they conflict with these boundaries. For turns lasting longer than two minutes, provide brief progress updates at least once a minute explaining actual work and any blockers. Stop cleanly when interrupted.`

export class RuntimeConversation {
  readonly id: string
  readonly projectId: string | null
  private readonly record: ConversationRecord
  private readonly emit: ChangeListener
  private process?: AgentRuntimeProcess
  private unsubscribe?: () => void
  private terminal?: Promise<void>
  private resolveTerminal?: () => void
  private ready?: Promise<void>
  private resolveReady?: () => void
  private changeQueue: Promise<void> = Promise.resolve()
  private pendingProcessStop?: Promise<void>
  private finishing?: Promise<void>
  private startupController?: AbortController
  private outputLimitExceeded = false
  private readonly assistantItems = new Map<string, string>()
  private readonly assistantItemPhases = new Map<string, 'commentary' | 'final_answer'>()
  private finalAssistantItemId?: string
  private planError?: string
  private planningIsAbsurd = false
  private stopError?: unknown
  private stopping = false
  private readonly pendingElicitations = new Map<
    string,
    { requestId: number | string; schema?: ElicitationRequestedSchema }
  >()
  private readonly pendingPermissions = new Map<
    string,
    { requestId: number | string; key: string }
  >()
  private readonly runPermissions = new Set<string>()
  private permissionRunId?: string
  private turnPermission: ConversationPermission = 'restricted'
  private turnDirectory = ''
  private attachmentDirectory?: string

  constructor(
    projectId: string | null,
    emit: ChangeListener,
    saved?: ConversationRecord,
    initialTarget: ConversationModelTarget | null = null
  ) {
    this.record = saved ?? {
      id: randomUUID(),
      projectId,
      title: 'New Conversation',
      titleIsCustom: false,
      turns: [],
      selectedTurnId: null,
      status: 'idle',
      error: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      provider: { threadId: null, turnId: null },
      target: initialTarget,
      workItemId: null,
      purpose: 'general'
    }
    this.id = this.record.id
    this.projectId = this.record.projectId
    this.emit = emit
  }

  get active(): boolean {
    return isConversationTurnActive(this.record.turns.at(-1))
  }

  get finalAssistantText(): string {
    const id =
      this.finalAssistantItemId ??
      [...this.assistantItems.keys()]
        .reverse()
        .find((itemId) => this.assistantItemPhases.get(itemId) !== 'commentary')
    return id ? (this.assistantItems.get(id) ?? '') : ''
  }

  whenFinished(): Promise<void> {
    return this.terminal ?? Promise.resolve()
  }

  async setTurnDiff(turnId: string, diff: string): Promise<void> {
    const turn = this.record.turns.find(({ id }) => id === turnId)
    if (!turn || isConversationTurnActive(turn)) return
    turn.diff = diff
    this.record.updatedAt = new Date().toISOString()
    await this.changed()
  }

  projection(): Conversation {
    return {
      ...this.record,
      turns: this.record.turns.map((turn) => ({
        ...turn,
        messages: turn.messages.map((message) => ({ ...message })),
        activities: turn.activities.map((activity) => ({ ...activity })),
        prompt: turn.messages.find(({ role }) => role === 'user')?.content ?? '',
        assistantText: turn.messages
          .filter(({ role }) => role === 'assistant')
          .map(({ content }) => content)
          .join('')
      }))
    }
  }

  async send(
    prompt: string,
    cwd: string,
    connect: ConnectRuntime,
    skills: Array<ConversationSkill & { path: string }> = [],
    governed?: { runId: string; profile: ExecutionProfile; promptOrigin?: 'injected' },
    options: {
      executionInput?: ExecutionInput
      method?: SkillMethod
      validateMethod?: () => Promise<void>
      newAttempt?: boolean
      planningIsAbsurd?: boolean
      developerInstructions?: string
      promptOrigin?: 'injected'
      permission?: ConversationPermission
      attachments?: ConversationAttachment[]
      attachmentPolicy?: AttachmentPolicy
      saveAttachments?: (turnId: string, attachments: ConversationAttachment[]) => Promise<void>
    } = {}
  ): Promise<void> {
    if (this.active) throw new UserFacingError('A Conversation Turn is already active.')
    await this.finishing?.catch(() => undefined)
    this.finishing = undefined
    await this.pendingProcessStop
    this.pendingProcessStop = undefined
    const now = new Date().toISOString()
    const turn: ConversationTurnRecord = {
      id: randomUUID(),
      messages: [this.message('user', prompt, now)],
      activities: [],
      ...(options.executionInput
        ? { executionInput: structuredClone(options.executionInput) }
        : {}),
      ...(options.method ? { method: { ...options.method, dispatched: [] } } : {}),
      promptOrigin: governed?.promptOrigin ?? options.promptOrigin ?? 'user',
      attachmentNames: options.attachments?.map(({ name }) => name) ?? [],
      attachmentMimeTypes: options.attachments?.map(({ mimeType }) => mimeType) ?? [],
      runId: governed?.runId ?? null,
      status: 'starting',
      error: null,
      createdAt: now,
      updatedAt: now
    }
    this.record.turns.push(turn)
    if (this.record.turns.length === 1 && !this.record.titleIsCustom)
      this.record.title = conversationTitleFromPrompt(prompt)
    this.record.selectedTurnId = turn.id
    this.record.status = 'starting'
    this.record.error = null
    this.record.provider.turnId = null
    if (options.newAttempt || (governed && this.record.turns.at(-2)?.runId !== governed.runId))
      this.record.provider.threadId = null
    if (this.permissionRunId !== governed?.runId) this.runPermissions.clear()
    this.permissionRunId = governed?.runId
    this.turnDirectory = cwd
    this.turnPermission = options.permission ?? (governed ? 'allowAll' : 'restricted')
    this.outputLimitExceeded = false
    this.assistantItems.clear()
    this.assistantItemPhases.clear()
    this.finalAssistantItemId = undefined
    this.planError = undefined
    this.planningIsAbsurd = options.planningIsAbsurd ?? false
    this.stopError = undefined
    this.touch(now)
    this.stopping = false
    this.terminal = new Promise((resolve) => {
      this.resolveTerminal = resolve
    })
    this.ready = new Promise((resolve) => {
      this.resolveReady = resolve
    })
    const startupController = new AbortController()
    this.startupController = startupController

    try {
      const attachmentInputs: Array<{ type: 'image' | 'audio'; url: string }> = []
      const attachmentPaths: string[] = []
      if (options.attachments?.length) {
        const issue = validateAttachments(
          options.attachments.map((attachment) => ({
            name: attachment.name,
            mimeType: attachment.mimeType,
            size: Buffer.byteLength(attachment.data, 'base64')
          })),
          options.attachmentPolicy ?? getAttachmentPolicy()
        )
        if (issue) throw new UserFacingError(issue)
        await options.saveAttachments?.(turn.id, options.attachments)
        this.attachmentDirectory = await mkdtemp(join(tmpdir(), 'cubit-attachment-'))
        for (const [index, attachment] of options.attachments.entries()) {
          const bytes = Buffer.from(attachment.data, 'base64')
          if (attachment.mimeType.startsWith('image/'))
            attachmentInputs.push({
              type: 'image',
              url: `data:${attachment.mimeType};base64,${attachment.data}`
            })
          else {
            const path = join(this.attachmentDirectory, `${index}-${basename(attachment.name)}`)
            await writeFile(path, bytes)
            attachmentPaths.push(path)
          }
        }
      }
      await this.changed()
      let restoredFromHistory = false
      const { connection, threadId } = await (async () => {
        for (let attempt = 0; ; attempt++) {
          try {
            const connection = await connect(
              startupController.signal,
              governed?.profile.target ?? this.record.target
            )
            this.attachProcess(connection.process)
            const policy = {
              cwd,
              sandbox:
                options.permission === 'restricted'
                  ? 'read-only'
                  : (governed?.profile.accessScope ??
                    (options.permission ? 'workspace-write' : 'read-only')),
              approvalPolicy:
                options.permission && options.permission !== 'restricted' ? 'on-request' : 'never',
              serviceName: 'cubit',
              developerInstructions: [
                options.developerInstructions ??
                  (governed ? implementationInstructions : undefined),
                cubitMethodInstructions
              ]
                .filter(Boolean)
                .join('\n\n'),
              ...(connection.model ? { model: connection.model } : {}),
              ...(connection.modelProvider ? { modelProvider: connection.modelProvider } : {})
            }
            const { thread } = await connection.process.request(
              this.record.provider.threadId ? 'thread/resume' : 'thread/start',
              this.record.provider.threadId
                ? { ...policy, threadId: this.record.provider.threadId }
                : policy,
              threadStartSchema,
              15000,
              startupController.signal
            )
            this.record.provider.threadId = thread.id
            await this.changed()
            return { connection, threadId: thread.id }
          } catch (error) {
            await this.pendingProcessStop
            if (attempt > 0 || !this.active || startupController.signal.aborted) throw error
            if (this.record.provider.threadId) {
              this.record.provider.threadId = null
              restoredFromHistory = true
            }
          }
        }
      })()
      const contextPrompt = prompt + executionInputContext(turn.executionInput)
      const turnPrompt = restoredFromHistory
        ? `The provider session was lost. Continue using this retained conversation history, preserving existing work.\n\n${this.record.turns
            .slice(0, -1)
            .map((previous) =>
              previous.messages.map(({ role, content }) => `${role}: ${content}`).join('\n')
            )
            .join('\n\n')
            .slice(-100_000)}\n\nCurrent request:\n${contextPrompt}`
        : contextPrompt
      await options.validateMethod?.()
      const started = await connection.process.request(
        'turn/start',
        {
          threadId,
          approvalPolicy:
            this.turnPermission === 'restricted' || this.turnPermission === 'allowAll'
              ? 'never'
              : 'on-request',
          sandboxPolicy:
            this.turnPermission === 'restricted'
              ? { type: 'readOnly', networkAccess: false }
              : {
                  type: 'workspaceWrite',
                  writableRoots: [cwd],
                  networkAccess: false,
                  excludeTmpdirEnvVar: true,
                  excludeSlashTmp: true
                },
          input: [
            ...skills.map(({ name, path }) => ({ type: 'skill' as const, name, path })),
            {
              type: 'text',
              text: attachmentPaths.length
                ? `${turnPrompt}\n\nAttached files:\n${attachmentPaths.join('\n')}`
                : turnPrompt
            },
            ...attachmentInputs
          ],
          ...(connection.model ? { model: connection.model } : {}),
          ...(connection.effort ? { effort: connection.effort } : {})
        },
        turnStartSchema,
        15000,
        startupController.signal
      )
      this.record.provider.turnId = started.turn.id
      if (turn.method) turn.method.dispatched = skills.map(({ id }) => id)
      await this.changed()
      this.resolveReady?.()
      if (started.turn.status === 'inProgress') {
        if (turn.status === 'starting') {
          turn.status = 'active'
          this.record.status = 'active'
          this.touch()
          await this.changed()
        }
      } else
        await this.finish(
          started.turn.status,
          started.turn.status === 'failed' ? 'Agent Runtime Turn failed.' : null
        )
    } catch (error) {
      this.resolveReady?.()
      await this.finish(
        this.stopError === undefined ? (this.stopping ? 'interrupted' : 'failed') : 'failed',
        this.stopError ?? error
      )
      throw error
    } finally {
      if (this.startupController === startupController) this.startupController = undefined
    }
  }

  async rename(title: string): Promise<void> {
    this.record.title = title
    this.record.titleIsCustom = true
    this.touch()
    await this.changed()
  }

  async selectTarget(target: ConversationModelTarget): Promise<void> {
    if (this.active) throw new UserFacingError('Model Target cannot change during an active Turn.')
    if (this.record.target?.providerId !== target.providerId)
      this.record.provider = { threadId: null, turnId: null }
    this.record.target = target
    this.touch()
    await this.changed()
  }

  async stop(error?: unknown): Promise<void> {
    if (!this.active) return
    this.stopError = error
    this.stopping = true
    this.startupController?.abort()
    try {
      if (this.ready) await Promise.race([this.ready, this.terminal])
      if (!this.process || !this.record.provider.threadId || !this.record.provider.turnId) {
        await this.finishStop()
        return
      }
      await this.process.request(
        'turn/interrupt',
        { threadId: this.record.provider.threadId, turnId: this.record.provider.turnId },
        emptyResultSchema,
        5000
      )
      let timer: ReturnType<typeof setTimeout> | undefined
      await Promise.race([
        this.terminal,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, 5000)
        })
      ])
      if (timer) clearTimeout(timer)
      if (this.active) {
        await this.process.stop()
        await this.finishStop()
      }
    } catch {
      await this.process?.stop()
      await this.finishStop()
    }
  }

  async respondToElicitation(
    activityId: string,
    response: { action: 'decline' } | { action: 'accept'; content: Record<string, unknown> }
  ): Promise<void> {
    const pending = this.pendingElicitations.get(activityId)
    const activity = this.record.turns.at(-1)?.activities.find(({ id }) => id === activityId)
    if (!pending || !activity || !this.process || !this.active)
      throw new UserFacingError('Elicitation is no longer active.')
    if (response.action === 'accept' && !matchesSchema(response.content, pending.schema))
      throw new UserFacingError('Elicitation response is invalid.')
    if (response.action === 'accept')
      this.process.acceptElicitation(pending.requestId, response.content)
    else this.process.declineElicitation(pending.requestId)
    this.pendingElicitations.delete(activityId)
    activity.status = response.action === 'accept' ? 'completed' : 'declined'
    activity.updatedAt = new Date().toISOString()
    this.touch()
    await this.changed()
  }

  async respondToPermission(activityId: string, decision: PermissionDecision): Promise<void> {
    const pending = this.pendingPermissions.get(activityId)
    const activity = this.record.turns.at(-1)?.activities.find(({ id }) => id === activityId)
    if (!pending || !activity || activity.status !== 'pending' || !this.process || !this.active)
      throw new UserFacingError('Permission request is no longer active.')
    if (decision === 'allowForRun' && !this.permissionRunId)
      throw new UserFacingError('Permission request is no longer active.')
    if (decision === 'deny') this.process.decline(pending.requestId)
    else this.process.approve(pending.requestId)
    if (decision === 'allowForRun') this.runPermissions.add(pending.key)
    this.pendingPermissions.delete(activityId)
    activity.status = decision === 'deny' ? 'declined' : 'completed'
    activity.title = `${activity.title} · ${decision === 'deny' ? 'Denied' : decision === 'allowForRun' ? 'Allowed for Run' : 'Allowed once'}`
    activity.updatedAt = new Date().toISOString()
    this.touch()
    await this.changed()
  }

  processStopped(): Promise<void> {
    // Another runtime's process stopping leaves Turns on a still-running runtime untouched.
    if (!this.active || this.process?.running) return Promise.resolve()
    this.pendingProcessStop ??= this.finish('interrupted').catch(() => {})
    return this.pendingProcessStop
  }

  async flush(): Promise<void> {
    await this.pendingProcessStop
    await this.finishing?.catch(() => undefined)
    await this.changeQueue
  }

  dispose(): void {
    this.unsubscribe?.()
    this.unsubscribe = undefined
    this.process = undefined
  }

  private attachProcess(process: AgentRuntimeProcess): void {
    if (this.process === process) return
    this.unsubscribe?.()
    this.process = process
    this.unsubscribe = process.onMessage((message) => this.receive(message))
  }

  private receive(value: unknown): boolean {
    const parsed = runtimeMessageSchema.safeParse(value)
    if (!parsed.success) {
      if (
        typeof value === 'object' &&
        value !== null &&
        'method' in value &&
        (value.method === 'item/agentMessage/delta' ||
          (value.method === 'item/completed' &&
            'params' in value &&
            typeof value.params === 'object' &&
            value.params !== null &&
            'item' in value.params &&
            typeof value.params.item === 'object' &&
            value.params.item !== null &&
            'type' in value.params.item &&
            (value.params.item.type === 'plan' || value.params.item.type === 'agentMessage')))
      )
        runtimeMessageSchema.parse(value)
      return false
    }
    const message = parsed.data
    if (message.params.threadId !== this.record.provider.threadId) return false
    if (message.method === 'mcpServer/elicitation/request') {
      if (message.params.turnId && !this.acceptsTurn(message.params.turnId)) {
        this.process?.declineElicitation(message.id)
        return true
      }
      const approval = message.params.request.meta?.codex_approval_kind === 'mcp_tool_call'
      const permitted = message.params.request.mode === 'form' && !approval
      const activity = this.addActivity(
        String(message.id),
        'userInput',
        permitted ? 'pending' : 'declined',
        permitted ? 'External tool input requested' : 'External tool elicitation declined',
        message.params.request.message
      )
      if (permitted && activity)
        this.pendingElicitations.set(activity.id, {
          requestId: message.id,
          schema: message.params.request.requestedSchema
        })
      else this.process?.declineElicitation(message.id)
      return true
    }
    if (message.method === 'item/agentMessage/delta') {
      if (!this.acceptsTurn(message.params.turnId)) return false
      this.updateAssistantText(message.params.itemId, message.params.delta, true)
      return true
    }
    if (message.method === 'turn/completed') {
      if (!this.acceptsTurn(message.params.turn.id)) return false
      const status = message.params.turn.status
      if (status !== 'inProgress')
        void this.finish(
          this.stopError === undefined ? status : 'failed',
          this.stopError ?? (status === 'failed' ? 'Agent Runtime Turn failed.' : null)
        ).catch(() => {})
      return true
    }
    if ('id' in message && message.params.turnId !== this.record.provider.turnId) {
      this.process?.decline(message.id)
      return true
    }
    if (!this.acceptsTurn(message.params.turnId)) return false
    if (message.method === 'item/started' || message.method === 'item/completed') {
      const { item } = message.params
      const completed = message.method === 'item/completed'
      if (item.type === 'agentMessage') {
        if (item.phase) this.assistantItemPhases.set(item.id, item.phase)
        if (completed) {
          this.updateAssistantText(item.id, item.text)
          if (item.phase === 'final_answer') this.finalAssistantItemId = item.id
        }
      } else if (item.type === 'plan') {
        const turn = this.record.turns.at(-1)
        if (completed && turn && this.record.workItemId && !turn.runId) {
          const plan = implementationPlanSchema.safeParse(item.text)
          this.planError = plan.success
            ? undefined
            : 'The agent returned an empty or oversized implementation plan. Ask it to generate the plan again.'
          turn.implementationPlan = plan.success ? plan.data : undefined
          this.touch()
          void this.changed().catch((error: unknown) => this.persistFailure(error))
        }
      } else if (item.type === 'webSearch') {
        if (completed && item.results) this.recordSearchResults(item.results)
      } else this.recordActivityItem(item, completed)
      return true
    }
    if (message.method === 'item/commandExecution/outputDelta') {
      this.appendActivity(message.params.itemId, message.params.delta, 'command', 'Command output')
      return true
    }
    if (message.method === 'item/mcpToolCall/progress') {
      this.appendActivity(
        message.params.itemId,
        `\n${message.params.message}`,
        'tool',
        'Tool progress'
      )
      return true
    }
    if (message.method === 'item/reasoning/summaryTextDelta') {
      this.appendActivity(
        message.params.itemId,
        message.params.delta,
        'reasoning',
        'Reasoning summary'
      )
      return true
    }
    if (message.method === 'error') {
      this.addActivity(
        null,
        'failure',
        message.params.willRetry ? 'inProgress' : 'failed',
        message.params.willRetry ? 'Runtime retry' : 'Runtime failure',
        message.params.error.message
      )
      return true
    }
    if (!('id' in message)) return false
    const mode = this.turnPermission
    const command = message.method === 'item/commandExecution/requestApproval'
    const fileChange = message.method === 'item/fileChange/requestApproval'
    // A file change names no path, so allowing it for the Run covers every change in the workspace.
    const permissionKey = command
      ? JSON.stringify([message.params.cwd, message.params.commandActions])
      : fileChange
        ? 'fileChange'
        : ''
    const directory = resolve(this.turnDirectory, message.params.cwd ?? '')
    const safe =
      command &&
      Boolean(message.params.commandActions?.length) &&
      message.params.commandActions!.every(
        (action) =>
          action.type !== 'unknown' &&
          isInsideWorkspace(this.turnDirectory, resolve(directory, action.path ?? ''))
      )
    const remembered =
      mode !== 'restricted' && this.runPermissions.has(permissionKey) && Boolean(permissionKey)
    const autoApprove =
      mode !== 'restricted' &&
      ((fileChange && mode !== 'alwaysAsk') ||
        (command && (mode === 'allowAll' || (mode === 'allowSafe' && safe))))
    const allowed = !remembered && !autoApprove && mode !== 'restricted' && (command || fileChange)
    const activity = this.addActivity(
      String(message.id),
      message.method === 'item/tool/requestUserInput' ? 'userInput' : 'permission',
      remembered || autoApprove ? 'completed' : allowed ? 'pending' : 'declined',
      message.method === 'item/tool/requestUserInput'
        ? 'External tool request declined'
        : remembered
          ? 'Permission requested · Allowed for Run'
          : 'Permission requested',
      message.params.reason ?? stringifyDetail(message.params)
    )
    if (activity?.status === 'pending')
      this.pendingPermissions.set(activity.id, { requestId: message.id, key: permissionKey })
    else if (remembered || autoApprove) this.process?.approve(message.id)
    else this.process?.decline(message.id)
    return true
  }

  private mergeSearchResults(turn: ConversationTurnRecord, results: unknown[]): boolean {
    const citations = new Map((turn.citations ?? []).map((citation) => [citation.refId, citation]))
    let changed = false
    for (const result of results) {
      if (!result || typeof result !== 'object' || Array.isArray(result)) continue
      const source = result as Record<string, unknown>
      const citation = conversationCitationSchema.safeParse({
        refId: source.ref_id,
        title: source.title,
        url: source.url
      })
      if (citation.success && (citations.has(citation.data.refId) || citations.size < 1000)) {
        changed ||=
          JSON.stringify(citations.get(citation.data.refId)) !== JSON.stringify(citation.data)
        citations.set(citation.data.refId, citation.data)
      }
    }
    if (!changed) return false
    turn.citations = [...citations.values()]
    return true
  }

  async restoreSearchResults(turnId: string, results: unknown[]): Promise<void> {
    const turn = this.record.turns.find(({ id }) => id === turnId)
    if (!turn || isConversationTurnActive(turn) || !this.mergeSearchResults(turn, results)) return
    await this.changed()
  }

  private recordSearchResults(results: unknown[]): void {
    const turn = this.record.turns.at(-1)
    if (!turn || !this.active || !this.mergeSearchResults(turn, results)) return
    this.touch()
    void this.changed().catch((error: unknown) => this.persistFailure(error))
  }

  private updateAssistantText(itemId: string, text: string, append = false): void {
    const turn = this.record.turns.at(-1)
    if (!turn || !this.active || this.outputLimitExceeded) return
    const next = append ? (this.assistantItems.get(itemId) ?? '') + text : text
    const length =
      [...this.assistantItems].reduce(
        (total, [id, content]) => total + (id === itemId ? 0 : content.length),
        next.length
      ) +
      Math.max(0, this.assistantItems.size - (this.assistantItems.has(itemId) ? 1 : 0)) * 2
    if (length > conversationTextMax) {
      this.outputLimitExceeded = true
      void this.stop('Assistant output exceeded the maximum length.').catch(() => {})
      return
    }
    this.assistantItems.set(itemId, next)
    const content = [...this.assistantItems.values()].join('\n\n')
    const assistant = turn.messages.find(({ role }) => role === 'assistant')
    if (assistant) assistant.content = content
    else turn.messages.push(this.message('assistant', content))
    this.touch()
    void this.changed().catch((error: unknown) => this.persistFailure(error))
  }

  private finish(status: 'completed' | 'interrupted' | 'failed', error?: unknown): Promise<void> {
    return (this.finishing ??= this.finishTurn(status, error))
  }

  private async finishTurn(
    status: 'completed' | 'interrupted' | 'failed',
    error?: unknown
  ): Promise<void> {
    const turn = this.record.turns.at(-1)
    if (!turn || !this.active) return
    try {
      this.declinePendingElicitations()
      for (const { requestId } of this.pendingPermissions.values()) {
        try {
          this.process?.decline(requestId)
        } catch {
          /* The provider may have exited before cancellation finished. */
        }
      }
      this.pendingPermissions.clear()
      for (const activity of turn.activities)
        if (activity.status === 'pending') {
          activity.status = 'declined'
          activity.updatedAt = new Date().toISOString()
        } else if (status !== 'completed' && activity.status === 'inProgress') {
          activity.status = 'failed'
          activity.updatedAt = new Date().toISOString()
        }
      await this.changeQueue
      if (status === 'completed' && this.record.workItemId && !turn.runId) {
        const assistant = turn.messages.find(({ role }) => role === 'assistant')
        const plan =
          assistant && extractImplementationPlan(assistant.content, this.planningIsAbsurd)
        if (assistant && plan) {
          turn.implementationPlan ??= plan
          const confirmation = assistant.content
            .slice(0, assistant.content.search(/^## Scope\s*$/m))
            .trim()
          assistant.content = confirmation || 'Implementation plan created.'
        } else if (
          assistant &&
          implementationPlanSections.some((section) =>
            new RegExp(`^## ${section}\\s*$`, 'm').test(assistant.content)
          )
        ) {
          this.planError =
            'The Implementation Plan has invalid or out-of-order sections. Ask the agent to regenerate it.'
        }
      }
      if (status === 'completed' && this.planError && !turn.implementationPlan) {
        status = 'failed'
        error = this.planError
      }
      if (
        status === 'completed' &&
        turn.implementationPlan &&
        !turn.messages.some(({ role, content }) => role === 'assistant' && content.trim())
      )
        turn.messages.push(this.message('assistant', 'Implementation plan created.'))
      const message = status === 'failed' ? safeError(error) : null
      turn.status = status
      turn.error = message
      this.record.status = status
      this.record.error = message
      this.stopError = undefined
      if (this.attachmentDirectory) {
        await rm(this.attachmentDirectory, { recursive: true, force: true })
        this.attachmentDirectory = undefined
      }
      this.touch()
      await this.changed()
    } finally {
      this.stopping = false
      this.resolveTerminal?.()
    }
  }

  private finishStop(): Promise<void> {
    return this.finish(this.stopError === undefined ? 'interrupted' : 'failed', this.stopError)
  }

  private declinePendingElicitations(): void {
    const activities = this.record.turns.at(-1)?.activities
    const now = new Date().toISOString()
    for (const [activityId, { requestId }] of this.pendingElicitations) {
      try {
        this.process?.declineElicitation(requestId)
      } catch {
        /* The provider already stopped; retained state still fails closed. */
      }
      const activity = activities?.find(({ id }) => id === activityId)
      if (activity?.status === 'pending') {
        activity.status = 'declined'
        activity.updatedAt = now
      }
    }
    this.pendingElicitations.clear()
  }

  private persistFailure(error: unknown): void {
    if (this.active) void this.stop(error).catch(() => {})
  }

  private async changed(): Promise<void> {
    const projection = this.projection()
    const change = this.changeQueue.then(() => this.emit(projection))
    this.changeQueue = change.catch(() => undefined)
    await change
  }

  private touch(at = new Date().toISOString()): void {
    this.record.updatedAt = at
    const turn = this.record.turns.at(-1)
    if (turn) turn.updatedAt = at
  }

  private message(
    role: ConversationMessage['role'],
    content: string,
    createdAt = new Date().toISOString()
  ): ConversationMessage {
    return { id: randomUUID(), role, content, createdAt }
  }

  private acceptsTurn(turnId: string): boolean {
    if (!this.active || (this.record.provider.turnId && this.record.provider.turnId !== turnId))
      return false
    this.record.provider.turnId = turnId
    return true
  }

  private recordActivityItem(item: RuntimeActivityItem, completed: boolean): void {
    if (item.type === 'commandExecution')
      this.upsertActivity(
        item.id,
        'command',
        item.status,
        item.command,
        item.aggregatedOutput ?? '',
        item.exitCode
      )
    else if (item.type === 'fileChange')
      this.upsertActivity(
        item.id,
        'fileChange',
        item.status,
        'File change',
        item.changes
          .map(({ path, kind, diff }) => `${path} (${kind})${diff ? `\n${diff}` : ''}`)
          .join('\n')
      )
    else if (item.type === 'reasoning')
      this.upsertActivity(
        item.id,
        'reasoning',
        completed ? 'completed' : 'inProgress',
        'Reasoning summary',
        item.summary.join('\n')
      )
    else
      this.upsertActivity(
        item.id,
        'tool',
        item.status,
        item.type === 'mcpToolCall' ? `${item.server}: ${item.tool}` : item.tool,
        item.type === 'mcpToolCall'
          ? this.toolDetail(
              item.id,
              item.error?.message ?? stringifyDetail(item.result ?? item.arguments)
            )
          : stringifyDetail(item.contentItems ?? item.arguments)
      )
  }

  private toolDetail(providerItemId: string, detail: string): string {
    const progress = this.record.turns
      .at(-1)
      ?.activities.find((activity) => activity.providerItemId === providerItemId)?.detail
    return progress ? `${progress}\n${detail}` : detail
  }

  private appendActivity(
    providerItemId: string,
    detail: string,
    type: 'command' | 'tool' | 'reasoning',
    title: string
  ): void {
    const turn = this.record.turns.at(-1)
    const activity = turn?.activities.find((item) => item.providerItemId === providerItemId)
    if (activity) {
      activity.detail = `${activity.detail}${detail}`.slice(0, conversationTextMax)
      activity.updatedAt = new Date().toISOString()
    } else this.upsertActivity(providerItemId, type, 'inProgress', title, detail)
    this.touch()
    void this.changed().catch((error: unknown) => this.persistFailure(error))
  }

  private upsertActivity(
    providerItemId: string,
    type: ConversationActivity['type'],
    status: ConversationActivity['status'],
    title: string,
    detail: string,
    exitCode?: number | null
  ): void {
    const turn = this.record.turns.at(-1)
    if (!turn) return
    title = title.slice(0, conversationActivityTitleMax) || 'Agent activity'
    const existing = turn.activities.find((activity) => activity.providerItemId === providerItemId)
    const now = new Date().toISOString()
    if (existing)
      Object.assign(existing, {
        type,
        status,
        title,
        detail: detail.slice(0, conversationTextMax),
        ...(exitCode !== undefined ? { exitCode } : {}),
        updatedAt: now
      })
    else
      turn.activities.push({
        id: randomUUID(),
        providerItemId,
        type,
        status,
        title,
        detail: detail.slice(0, conversationTextMax),
        ...(exitCode !== undefined ? { exitCode } : {}),
        createdAt: now,
        updatedAt: now
      })
    this.touch(now)
    void this.changed().catch((error: unknown) => this.persistFailure(error))
  }

  private addActivity(
    providerItemId: string | null,
    type: ConversationActivity['type'],
    status: ConversationActivity['status'],
    title: string,
    detail: string
  ): ConversationActivity | undefined {
    const turn = this.record.turns.at(-1)
    if (!turn) return undefined
    const now = new Date().toISOString()
    const activity = {
      id: randomUUID(),
      providerItemId,
      type,
      status,
      title: title.slice(0, conversationActivityTitleMax) || 'Agent activity',
      detail: detail.slice(0, conversationTextMax),
      createdAt: now,
      updatedAt: now
    }
    turn.activities.push(activity)
    this.touch(now)
    void this.changed().catch((error: unknown) => this.persistFailure(error))
    return activity
  }
}

function matchesSchema(
  content: Record<string, unknown>,
  schema?: ElicitationRequestedSchema
): boolean {
  if (!schema) return Object.keys(content).length === 0
  if (schema.required?.some((key) => !(key in content))) return false
  return Object.entries(content).every(([key, value]) => {
    const property = schema.properties?.[key]
    if (!property || value === null) return false
    if (property.enum && !property.enum.includes(value as string | number | boolean)) return false
    return property.type === 'integer' ? Number.isInteger(value) : typeof value === property.type
  })
}

function safeError(error: unknown): string {
  return (
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'Conversation Turn failed.'
  ).slice(0, 300)
}

function stringifyDetail(value: unknown): string {
  if (value === undefined) return ''
  try {
    return JSON.stringify(value, null, 2).slice(0, conversationTextMax)
  } catch {
    return ''
  }
}
