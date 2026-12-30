import { randomUUID } from 'node:crypto'
import {
  isConversationTurnActive,
  queueHoldMessages,
  queuedMessageHoldDetailMax,
  type Conversation,
  type ConversationAttachment,
  type ConversationPermission,
  type ConversationRequest,
  type OpenConversationReply,
  type QueuedMessage,
  type QueuedMessageHoldReason
} from '../../shared/conversations.ts'
import type { PersistenceService } from '../persistence/PersistenceService.ts'
import {
  RunLimitError,
  UserFacingError,
  reportUnexpectedError,
  userMessage
} from '../UserFacingError.ts'
import type { AttachmentPolicy } from '../../shared/attachmentPolicy.ts'
import type { ProviderId } from '../../shared/providers.ts'
import type { SteerOutcome } from '../providers/AgentRuntimeProcess.ts'
import type { ConversationSessions } from './ConversationSessions.ts'
import type { RuntimeConversation } from './RuntimeConversation.ts'

type SendRequest = Extract<ConversationRequest, { action: 'send' }>

export type QueuedStartValidation =
  { ok: true } | { ok: false; reason: QueuedMessageHoldReason; detail: string }

export interface PreparedQueuedMessage {
  permission: ConversationPermission
  checkout: string | null
  branch: string | null
  checkoutBranch: string | null
  confirmUnownedBranch: boolean
  attachmentPolicy: AttachmentPolicy
  providerId: ProviderId
}

export interface MessageQueueHost {
  prepareQueued: (
    session: RuntimeConversation,
    request: SendRequest
  ) => Promise<PreparedQueuedMessage>
  validateBeforeStart: (
    session: RuntimeConversation,
    message: QueuedMessage,
    options: { confirmReopenImplementation?: boolean }
  ) => Promise<QueuedStartValidation>
  startQueued: (
    session: RuntimeConversation,
    message: QueuedMessage,
    attachments: ConversationAttachment[]
  ) => Promise<void>
  isBusy: (session: RuntimeConversation) => boolean
  waitUntilSettled: (session: RuntimeConversation) => Promise<void>
}

/** Owns persisted per-Conversation message queues, hold rules, and single-start FIFO draining. */
export class MessageQueue {
  private readonly sessions: ConversationSessions
  private readonly persistence: PersistenceService
  private readonly host: MessageQueueHost
  private readonly draining = new Map<string, Promise<void>>()
  private readonly drainAgain = new Set<string>()
  private readonly startingIds = new Set<string>()
  private readonly lastHandledTurn = new Map<string, string>()

  constructor(
    sessions: ConversationSessions,
    persistence: PersistenceService,
    host: MessageQueueHost
  ) {
    this.sessions = sessions
    this.persistence = persistence
    this.host = host
  }

  /**
   * Saves a message at the end of the Conversation's queue, including any attachments. `refused`
   * says why the running Turn did not take it.
   */
  async enqueue(
    session: RuntimeConversation,
    request: SendRequest,
    refused?: Exclude<SteerOutcome, 'accepted'>
  ): Promise<OpenConversationReply> {
    const prepared = await this.host.prepareQueued(session, request)
    const attachments = request.attachments ?? []
    const message: QueuedMessage = {
      id: randomUUID(),
      prompt: request.prompt,
      attachmentNames: attachments.map(({ name }) => name),
      attachmentMimeTypes: attachments.map(({ mimeType }) => mimeType),
      permission: prepared.permission,
      branch: prepared.branch,
      checkoutBranch: prepared.checkoutBranch,
      confirmUnownedBranch: prepared.confirmUnownedBranch,
      checkout: prepared.checkout,
      holdReason: null,
      holdDetail: null,
      ...(request.context?.length ? { context: request.context } : {}),
      ...(refused === 'unsupported' ? { steerRefusedBy: prepared.providerId } : {}),
      createdAt: new Date().toISOString()
    }
    if (attachments.length) {
      await this.persistence.saveAttachments(session.id, message.id, attachments)
    }
    try {
      await session.enqueueMessage(message, refused !== undefined)
    } catch (error) {
      if (attachments.length)
        await this.persistence.deleteTurnAttachments(session.id, message.id).catch(() => undefined)
      throw error
    }
    if (!this.host.isBusy(session) && session.projection().queuedMessages[0]?.holdReason === null) {
      this.scheduleDrain(session.id)
    }
    return this.sessions.reply(session)
  }

  /** Removes one queued message and discards its saved attachments. */
  async remove(session: RuntimeConversation, messageId: string): Promise<OpenConversationReply> {
    if (this.startingIds.has(messageId))
      throw new UserFacingError('Queued message is already starting.')
    const removed = await session.removeQueuedMessage(messageId)
    if (removed) {
      await this.persistence.deleteTurnAttachments(session.id, messageId)
      if (
        !this.host.isBusy(session) &&
        session.projection().queuedMessages[0]?.holdReason === null
      ) {
        this.scheduleDrain(session.id)
      }
    }
    return this.sessions.reply(session)
  }

  /** Holds queued messages on one Conversation with a reason. */
  async hold(
    conversationId: string,
    reason: QueuedMessageHoldReason,
    detail: string,
    options?: { messageId?: string; overwrite?: boolean }
  ): Promise<void> {
    const session = this.sessions.get(conversationId)
    if (!session) return
    await session.holdQueuedMessages(reason, detail, options)
  }

  /** Clears holds and starts the first queued message if the Conversation is idle. */
  async resume(
    session: RuntimeConversation,
    options?: { confirmReopenImplementation?: boolean }
  ): Promise<OpenConversationReply> {
    const head = session.projection().queuedMessages[0]
    if (!head) return this.sessions.reply(session)
    if (!this.host.isBusy(session)) {
      const check = await this.host.validateBeforeStart(session, head, options ?? {})
      if (!check.ok) {
        await session.holdQueuedMessages(check.reason, check.detail, {
          messageId: head.id,
          overwrite: true
        })
        return this.sessions.reply(session)
      }
    }
    await session.clearQueueHolds()
    if (!this.host.isBusy(session)) await this.drainNow(session.id, options)
    return this.sessions.reply(session)
  }

  /** Reacts once when a Turn ends normally by starting the first unheld queued message. */
  onConversationChanged(conversation: Conversation): void {
    const turn = conversation.turns.at(-1)
    if (!turn || isConversationTurnActive(turn)) return
    if (this.lastHandledTurn.get(conversation.id) === turn.id) return
    this.lastHandledTurn.set(conversation.id, turn.id)
    if (!conversation.queuedMessages.length) return
    if (turn.status === 'completed' && conversation.queuedMessages[0]?.holdReason === null) {
      this.scheduleDrain(conversation.id)
    }
  }

  conversationClosed(conversationId: string): void {
    this.lastHandledTurn.delete(conversationId)
    this.drainAgain.delete(conversationId)
  }

  async flush(): Promise<void> {
    await Promise.all(this.draining.values())
  }

  private scheduleDrain(conversationId: string): void {
    void this.drainNow(conversationId).catch(reportUnexpectedError)
  }

  private drainNow(
    conversationId: string,
    options?: { confirmReopenImplementation?: boolean }
  ): Promise<void> {
    const existing = this.draining.get(conversationId)
    if (existing) {
      this.drainAgain.add(conversationId)
      return existing
    }
    const task = this.runDrain(conversationId, options).finally(() => {
      if (this.draining.get(conversationId) === task) this.draining.delete(conversationId)
      if (this.drainAgain.delete(conversationId)) {
        const current = this.sessions.get(conversationId)
        if (current?.projection().queuedMessages[0]?.holdReason === null) {
          this.scheduleDrain(conversationId)
        }
      }
    })
    this.draining.set(conversationId, task)
    return task
  }

  private async runDrain(
    conversationId: string,
    options?: { confirmReopenImplementation?: boolean }
  ): Promise<void> {
    const initial = this.sessions.get(conversationId)
    if (!initial) return
    await this.host.waitUntilSettled(initial)
    const session = this.sessions.get(conversationId)
    if (!session || this.host.isBusy(session)) return
    const head = session.projection().queuedMessages[0]
    if (!head || head.holdReason !== null) return
    if (this.startingIds.has(head.id)) return

    this.startingIds.add(head.id)
    try {
      const check = await this.host.validateBeforeStart(session, head, options ?? {})
      if (!check.ok) {
        // Once the hold is visible, the user must be able to remove the message.
        this.startingIds.delete(head.id)
        await session.holdQueuedMessages(check.reason, check.detail, {
          messageId: head.id,
          overwrite: true
        })
        return
      }
      const attachments = await this.readQueuedAttachments(session.id, head)
      const currentHead = session.projection().queuedMessages[0]
      if (
        this.sessions.get(conversationId) !== session ||
        this.host.isBusy(session) ||
        currentHead?.id !== head.id ||
        currentHead.holdReason !== null
      )
        return

      const turnsBefore = session.projection().turns.length
      const taken = session.takeQueuedMessage(head.id)
      if (!taken) return

      try {
        await this.host.startQueued(session, taken, attachments)
        void this.persistence
          .deleteTurnAttachments(session.id, taken.id)
          .catch(reportUnexpectedError)
        if (
          !this.host.isBusy(session) &&
          session.projection().queuedMessages[0]?.holdReason === null
        ) {
          this.drainAgain.add(conversationId)
        }
      } catch (error) {
        if (session.projection().turns.length > turnsBefore) {
          void this.persistence
            .deleteTurnAttachments(session.id, taken.id)
            .catch(reportUnexpectedError)
          await session.holdQueuedMessages('failed', queueHoldMessages.failed)
        } else if (error instanceof RunLimitError) {
          await session.restoreQueuedMessage(taken, {
            reason: 'runCapacity',
            detail: userMessage(error, queueHoldMessages.runCapacity).slice(
              0,
              queuedMessageHoldDetailMax
            )
          })
        } else {
          await session.restoreQueuedMessage(taken, {
            reason: 'failed',
            detail: userMessage(error, 'Queued message could not start.').slice(
              0,
              queuedMessageHoldDetailMax
            )
          })
          await session.holdQueuedMessages('failed', queueHoldMessages.failed)
        }
      }
    } finally {
      this.startingIds.delete(head.id)
    }
  }

  private async readQueuedAttachments(
    conversationId: string,
    message: QueuedMessage
  ): Promise<ConversationAttachment[]> {
    return Promise.all(
      message.attachmentNames.map(async (name, index) => ({
        name,
        mimeType: message.attachmentMimeTypes[index] ?? '',
        data: await this.persistence.readAttachment(conversationId, message.id, index)
      }))
    )
  }
}
