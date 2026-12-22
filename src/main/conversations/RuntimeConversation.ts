import { UserFacingError, userMessage } from '../UserFacingError.ts'
import { executionInputContext, type ExecutionInput } from '../../shared/executionInput.ts'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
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
  attachmentsIssue,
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
} from '../providers/runtimeMessages.ts'
import type { AgentRuntimeProcess } from '../providers/AgentRuntimeProcess.ts'
import type { ConnectRuntime, RuntimeConnection } from '../providers/RuntimeConnection.ts'
import { isInsideWorkspace } from '../repository/isInsideWorkspace.ts'
import {
  cubitMethodInstructions,
  methodInputs,
  type SkillMethod
} from '../../shared/skillMethods.ts'

type ChangeListener = (conversation: Conversation) => Promise<void> | void

/** One message to an agent and everything that decides how its Turn runs. */
export interface TurnRequest {
  prompt: string
  cwd: string
  connect: ConnectRuntime
  /** The one source of what the agent may do. */
  permission: ConversationPermission
  /** The Work Item Run that this Turn belongs to. */
  run?: { id: string; target: ConversationModelTarget }
  /** Skills that the user mentioned, used when no method dispatches its own. */
  skills?: SkillInput[]
  method?: SkillMethod
  validateMethod?: () => Promise<void>
  executionInput?: ExecutionInput
  newAttempt?: boolean
  planningIsAbsurd?: boolean
  developerInstructions?: string
  promptOrigin?: 'injected'
  attachments?: ConversationAttachment[]
  attachmentPolicy?: AttachmentPolicy
  saveAttachments?: (turnId: string, attachments: ConversationAttachment[]) => Promise<void>
}

type SkillInput = ConversationSkill & { path: string }
type TurnInput =
  | { type: 'skill'; name: string; path: string }
  | { type: 'text'; text: string }
  | { type: 'image' | 'audio'; url: string }

type ApprovalRequest = Extract<
  z.infer<typeof runtimeMessageSchema>,
  { id: string | number; params: { turnId: string } }
>
type ApprovalDecision = 'approve' | 'remembered' | 'ask' | 'decline'

const approvalStatuses = {
  approve: 'completed',
  remembered: 'completed',
  ask: 'pending',
  decline: 'declined'
} as const satisfies Record<ApprovalDecision, ConversationActivity['status']>

const agentOutputSchema = z.union([
  z.object({ method: z.literal('item/agentMessage/delta') }),
  z.object({
    method: z.literal('item/completed'),
    params: z.object({ item: z.object({ type: z.enum(['plan', 'agentMessage']) }) })
  })
])

interface OpenThread {
  connection: RuntimeConnection
  threadId: string
  /** The provider lost its session, so the prompt must repeat the retained history. */
  restoredFromHistory: boolean
}

/** Owns one Conversation record and the agent Turns that extend it. */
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

  async send(request: TurnRequest): Promise<void> {
    if (this.active) throw new UserFacingError('A Conversation Turn is already active.')
    await this.finishing?.catch(() => undefined)
    this.finishing = undefined
    await this.pendingProcessStop
    this.pendingProcessStop = undefined
    const turn = this.beginTurn(request)
    const startupController = new AbortController()
    this.startupController = startupController
    const { signal } = startupController

    try {
      const attachments = await this.prepareAttachments(turn.id, request)
      await this.changed()
      const thread = await this.openThread(request, signal)
      await request.validateMethod?.()
      await this.startTurn(turn, request, thread, attachments, signal)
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

  /** Adds the Turn to the record and forgets everything that belonged to the previous one. */
  private beginTurn(request: TurnRequest): ConversationTurnRecord {
    const { prompt, run, attachments = [], executionInput, method } = request
    const now = new Date().toISOString()
    const turn: ConversationTurnRecord = {
      id: randomUUID(),
      messages: [this.message('user', prompt, now)],
      activities: [],
      ...(executionInput ? { executionInput: structuredClone(executionInput) } : {}),
      ...(method ? { method: { ...method, dispatched: [] } } : {}),
      promptOrigin: request.promptOrigin ?? 'user',
      attachmentNames: attachments.map(({ name }) => name),
      attachmentMimeTypes: attachments.map(({ mimeType }) => mimeType),
      runId: run?.id ?? null,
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
    if (request.newAttempt || (run && this.record.turns.at(-2)?.runId !== run.id))
      this.record.provider.threadId = null
    if (this.permissionRunId !== run?.id) this.runPermissions.clear()
    this.permissionRunId = run?.id
    this.turnDirectory = request.cwd
    this.turnPermission = request.permission
    this.outputLimitExceeded = false
    this.assistantItems.clear()
    this.assistantItemPhases.clear()
    this.finalAssistantItemId = undefined
    this.planError = undefined
    this.planningIsAbsurd = request.planningIsAbsurd ?? false
    this.stopError = undefined
    this.stopping = false
    this.touch(now)
    this.terminal = new Promise((resolve) => {
      this.resolveTerminal = resolve
    })
    this.ready = new Promise((resolve) => {
      this.resolveReady = resolve
    })
    return turn
  }

  /** Checks and saves attachments. Images are sent inline and other files by their path. */
  private async prepareAttachments(
    turnId: string,
    { attachments, attachmentPolicy = getAttachmentPolicy(), saveAttachments }: TurnRequest
  ): Promise<{ inputs: TurnInput[]; paths: string[] }> {
    const inputs: TurnInput[] = []
    const paths: string[] = []
    if (!attachments?.length) return { inputs, paths }
    const issue = attachmentsIssue(
      attachments.map(({ name, mimeType, data }) => ({
        name,
        mimeType,
        size: Buffer.byteLength(data, 'base64')
      })),
      attachmentPolicy
    )
    if (issue) throw new UserFacingError(issue)
    await saveAttachments?.(turnId, attachments)
    this.attachmentDirectory = await mkdtemp(join(tmpdir(), 'cubit-attachment-'))
    for (const [index, { name, mimeType, data }] of attachments.entries()) {
      if (mimeType.startsWith('image/')) {
        inputs.push({ type: 'image', url: `data:${mimeType};base64,${data}` })
        continue
      }
      const path = join(this.attachmentDirectory, `${index}-${basename(name)}`)
      await writeFile(path, Buffer.from(data, 'base64'))
      paths.push(path)
    }
    return { inputs, paths }
  }

  /** Resumes the provider thread, or starts a new one if there is none or it was lost. */
  private async openThread(request: TurnRequest, signal: AbortSignal): Promise<OpenThread> {
    let restoredFromHistory = false
    for (let attempt = 0; ; attempt++) {
      try {
        const connection = await request.connect(request.run?.target ?? this.record.target, signal)
        this.attachProcess(connection.process)
        const { threadId } = this.record.provider
        const { thread } = await connection.process.request(
          threadId ? 'thread/resume' : 'thread/start',
          {
            cwd: request.cwd,
            sandbox: request.permission === 'restricted' ? 'read-only' : 'workspace-write',
            approvalPolicy: approvalPolicy(request.permission),
            serviceName: 'cubit',
            developerInstructions: [request.developerInstructions, cubitMethodInstructions]
              .filter(Boolean)
              .join('\n\n'),
            ...(connection.model ? { model: connection.model } : {}),
            ...(connection.modelProvider ? { modelProvider: connection.modelProvider } : {}),
            ...(threadId ? { threadId } : {})
          },
          threadStartSchema,
          15000,
          signal
        )
        this.record.provider.threadId = thread.id
        await this.changed()
        return { connection, threadId: thread.id, restoredFromHistory }
      } catch (error) {
        await this.pendingProcessStop
        if (attempt > 0 || !this.active || signal.aborted) throw error
        if (this.record.provider.threadId) {
          this.record.provider.threadId = null
          restoredFromHistory = true
        }
      }
    }
  }

  private async startTurn(
    turn: ConversationTurnRecord,
    request: TurnRequest,
    { connection, threadId, restoredFromHistory }: OpenThread,
    attachments: { inputs: TurnInput[]; paths: string[] },
    signal: AbortSignal
  ): Promise<void> {
    const current = request.prompt + executionInputContext(turn.executionInput)
    const prompt = restoredFromHistory
      ? promptWithHistory(this.record.turns.slice(0, -1), current)
      : current
    const skills = request.method ? methodInputs(request.method) : (request.skills ?? [])
    const input: TurnInput[] = [
      ...skills.map(({ name, path }) => ({ type: 'skill' as const, name, path })),
      {
        type: 'text',
        text: attachments.paths.length
          ? `${prompt}\n\nAttached files:\n${attachments.paths.join('\n')}`
          : prompt
      },
      ...attachments.inputs
    ]
    const started = await connection.process.request(
      'turn/start',
      {
        threadId,
        approvalPolicy: approvalPolicy(request.permission),
        sandboxPolicy:
          request.permission === 'restricted'
            ? { type: 'readOnly', networkAccess: false }
            : {
                type: 'workspaceWrite',
                writableRoots: [request.cwd],
                networkAccess: false,
                excludeTmpdirEnvVar: true,
                excludeSlashTmp: true
              },
        input,
        ...(connection.model ? { model: connection.model } : {}),
        ...(connection.effort ? { effort: connection.effort } : {})
      },
      turnStartSchema,
      15000,
      signal
    )
    this.record.provider.turnId = started.turn.id
    if (turn.method) turn.method.dispatched = skills.map(({ id }) => id)
    await this.changed()
    this.resolveReady?.()
    if (started.turn.status !== 'inProgress')
      await this.finish(
        started.turn.status,
        started.turn.status === 'failed' ? 'Agent Runtime Turn failed.' : null
      )
    else if (turn.status === 'starting') {
      turn.status = 'active'
      this.record.status = 'active'
      this.touch()
      await this.changed()
    }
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
      // Losing part of the answer would leave a Turn that looks complete but is not.
      if (isAgentOutput(value)) throw parsed.error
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
          this.changedInBackground()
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
    this.answerApproval(message)
    return true
  }

  /** Approves or declines a request by the permission of the Turn, or asks the user. */
  private answerApproval(message: ApprovalRequest): void {
    const decision = this.decideApproval(message)
    const userInput = message.method === 'item/tool/requestUserInput'
    const activity = this.addActivity(
      String(message.id),
      userInput ? 'userInput' : 'permission',
      approvalStatuses[decision],
      userInput
        ? 'External tool request declined'
        : decision === 'remembered'
          ? 'Permission requested · Allowed for Run'
          : 'Permission requested',
      message.params.reason ?? stringifyDetail(message.params)
    )
    if (decision === 'ask' && activity)
      this.pendingPermissions.set(activity.id, {
        requestId: message.id,
        key: permissionKey(message)
      })
    else if (decision === 'approve' || decision === 'remembered') this.process?.approve(message.id)
    else this.process?.decline(message.id)
  }

  private decideApproval(message: ApprovalRequest): ApprovalDecision {
    const mode = this.turnPermission
    const command = message.method === 'item/commandExecution/requestApproval'
    const fileChange = message.method === 'item/fileChange/requestApproval'
    if (mode === 'restricted' || (!command && !fileChange)) return 'decline'
    if (this.runPermissions.has(permissionKey(message))) return 'remembered'
    if (mode === 'alwaysAsk') return 'ask'
    return fileChange || mode === 'allowAll' || this.staysInWorkspace(message) ? 'approve' : 'ask'
  }

  /** Whether every action of a command is understood and reads only inside the workspace. */
  private staysInWorkspace({ params: { cwd, commandActions } }: ApprovalRequest): boolean {
    const directory = resolve(this.turnDirectory, cwd ?? '')
    return (
      !!commandActions?.length &&
      commandActions.every(
        (action) =>
          action.type !== 'unknown' &&
          isInsideWorkspace(this.turnDirectory, resolve(directory, action.path ?? ''))
      )
    )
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
    this.changedInBackground()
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
    this.changedInBackground()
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
      const message = status === 'failed' ? turnError(error) : null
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

  /** Saves progress without waiting. A Turn whose progress cannot be saved is stopped. */
  private changedInBackground(): void {
    void this.changed().catch((error: unknown) => {
      if (this.active) void this.stop(error).catch(() => {})
    })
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
    this.changedInBackground()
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
    this.changedInBackground()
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
    this.changedInBackground()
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

/** Providers report failures as text; anything thrown is shown only if written for the user. */
function turnError(error: unknown): string {
  return typeof error === 'string'
    ? error.slice(0, 300)
    : userMessage(error, 'Conversation Turn failed.')
}

function approvalPolicy(permission: ConversationPermission): 'never' | 'on-request' {
  return permission === 'restricted' || permission === 'allowAll' ? 'never' : 'on-request'
}

/** What `allowForRun` remembers about a request. */
function permissionKey({ method, params }: ApprovalRequest): string {
  // A file change names no path, so allowing it for the Run covers every change in the workspace.
  return method === 'item/fileChange/requestApproval'
    ? 'fileChange'
    : JSON.stringify([params.cwd, params.commandActions])
}

/** Whether a message that could not be parsed carries part of the agent's answer. */
function isAgentOutput(value: unknown): boolean {
  return agentOutputSchema.safeParse(value).success
}

function promptWithHistory(turns: ConversationTurnRecord[], request: string): string {
  const history = turns
    .map(({ messages }) => messages.map(({ role, content }) => `${role}: ${content}`).join('\n'))
    .join('\n\n')
    .slice(-100_000)
  return `The provider session was lost. Continue using this retained conversation history, preserving existing work.\n\n${history}\n\nCurrent request:\n${request}`
}

function stringifyDetail(value: unknown): string {
  if (value === undefined) return ''
  try {
    return JSON.stringify(value, null, 2).slice(0, conversationTextMax)
  } catch {
    return ''
  }
}
