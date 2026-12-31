import { preserveUnchangedTurns } from '../../utils/preserveUnchangedTurns'
import { watchConversation } from './useConversationDetails'
import {
  type ConversationModelTarget,
  conversationModelTargetSchema
} from '../../../../shared/modelTargets'
import { unavailableMessage } from '../../utils/useTrackedRequest'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  isConversationTurnActive,
  type Conversation,
  type ConversationAttachment,
  type ConversationPermission,
  type ConversationRequest,
  type ConversationTurn,
  type PermissionDecision,
  type SendRefusal
} from '../../../../shared/conversations'
import type { ContextChip } from '../../../../shared/contextChips'
import { useDefaultModelTarget } from '../modelTargets/useProviderStatuses'
import { useTabActive, useTabValue } from '../workbench/tabContext'

type OpenConversationRequest = Extract<
  ConversationRequest,
  {
    action:
      | 'read'
      | 'send'
      | 'retryTurn'
      | 'stop'
      | 'selectPermission'
      | 'removeQueuedMessage'
      | 'resumeQueue'
      | 'selectTarget'
      | 'respondToPermission'
      | 'retryPlanning'
      | 'restartMethod'
  }
>

const savedTargetSchema = conversationModelTargetSchema.nullable()

export interface ConversationSelection {
  conversationId: string | null
  projectId: string | null
}

/** Why a message was not sent. The composer shows a refusal, and the Conversation any other error. */
export interface SendFailure {
  error: string
  refusal?: SendRefusal
}

/** Resolves with why the message was not sent, or with null. */
export type SendMessage = (
  prompt: string,
  options: {
    /** Adds the message to a running Turn instead of queueing it. */
    steer: boolean
    permission: ConversationPermission
    branch?: string
    confirmUnownedBranch?: boolean
    /** The branch that was checked out when the user sent the message. */
    checkoutBranch?: string
    attachments: ConversationAttachment[]
    context?: ContextChip[]
  }
) => Promise<SendFailure | null>

/** Shows why something in the open Conversation failed, or clears the last failure with null. */
export type ReportError = (message: string | null) => void

/** A message that was sent but has no answer yet, shown as a Turn until the real one arrives. */
interface StartingMessage {
  turn: ConversationTurn
  previousTurnId: string | undefined
}

export interface ConversationController {
  active: boolean
  conversation: Conversation | null
  /** The Turns to show, including a message whose Turn does not exist yet. */
  turns: ConversationTurn[]
  /** When the message that is still being sent left the composer. */
  sentAt: string | undefined
  error: string | null
  reportError: ReportError
  target: ConversationModelTarget | null
  /** Whether the target is the default because this new Conversation has no own choice yet. */
  targetIsDefault: boolean
  respondToPermission: (activityId: string, decision: PermissionDecision) => Promise<void>
  selectPermission: (permission: ConversationPermission) => Promise<void>
  selectTarget: (target: ConversationModelTarget) => Promise<void>
  retryTurn: (
    request: Extract<ConversationRequest, { action: 'retryTurn' }>
  ) => Promise<SendFailure | null>
  send: SendMessage
  stop: () => Promise<void>
  removeQueuedMessage: (messageId: string) => Promise<void>
  resumeQueue: (confirmReopenImplementation?: boolean) => Promise<void>
  retryPlanning: (expectedTurnId?: string | null) => Promise<void>
  restartMethod: (expectedTurnId?: string | null) => Promise<void>
}

function startingTurn(
  prompt: string,
  attachments: ConversationAttachment[],
  permission: ConversationPermission,
  context?: ContextChip[]
): ConversationTurn {
  const now = new Date().toISOString()
  return {
    id: crypto.randomUUID(),
    messages: context?.length
      ? [{ id: crypto.randomUUID(), role: 'user', content: prompt, context, createdAt: now }]
      : [],
    activities: [],
    promptOrigin: 'user',
    permission,
    attachmentNames: attachments.map(({ name }) => name),
    attachmentMimeTypes: attachments.map(({ mimeType }) => mimeType),
    status: 'starting',
    error: null,
    createdAt: now,
    updatedAt: now,
    runId: null,
    prompt,
    assistantText: ''
  }
}

/** The composer shows why its own message was refused. Any other request has no such place. */
function isShownByComposer({ action }: OpenConversationRequest, { refusal }: SendFailure): boolean {
  return (action === 'send' || action === 'retryTurn') && refusal !== undefined
}

/** The open Conversation, the requests it accepts, and why the last of them failed. */
export function useConversation(
  projectId: string | undefined,
  conversationId: string | null,
  onConversationChange: (selection: ConversationSelection) => void
): ConversationController {
  const [conversation, setConversation] = useState<Conversation | null>(null)
  const [starting, setStarting] = useState<StartingMessage | null>(null)
  const [openId, setOpenId] = useState(conversationId)
  if (openId !== conversationId) {
    setOpenId(conversationId)
    if (conversation?.id !== conversationId) {
      setConversation(null)
      setStarting(null)
    }
  }
  const selectionChanged = useRef(onConversationChange)
  useEffect(() => {
    selectionChanged.current = onConversationChange
  }, [onConversationChange])
  const latestTurnId = conversation?.turns.at(-1)?.id
  // An error belongs to the Turn that was the latest when its request began. A newer Turn hides it,
  // because that Turn either started successfully or shows its own error.
  const [failure, setFailure] = useState<{ message: string; turnId?: string } | null>(null)
  const reportError = useCallback<ReportError>(
    (message) => setFailure(message === null ? null : { message, turnId: latestTurnId }),
    [latestTurnId]
  )
  const [draftTarget, setDraftTarget] = useTabValue('conversation-target', savedTargetSchema, null)
  const defaultTarget = useDefaultModelTarget()
  const isNew = !conversationId && !conversation
  const newTarget = draftTarget ?? defaultTarget
  const request = useCallback(
    async (input: OpenConversationRequest): Promise<SendFailure | null> => {
      reportError(null)
      try {
        const reply = await window.api.conversations.request(input)
        if (!reply.ok) {
          if (!isShownByComposer(input, reply)) reportError(reply.error)
          return reply
        }
        if (reply.conversation) {
          setConversation((previous) => preserveUnchangedTurns(previous, reply.conversation))
          if (input.action === 'send')
            selectionChanged.current({
              conversationId: reply.conversation.id,
              projectId: reply.conversation.projectId
            })
        }
        return null
      } catch {
        reportError(unavailableMessage)
        return { error: unavailableMessage }
      }
    },
    [reportError]
  )

  const visible = useTabActive()
  useEffect(() => {
    if (!conversationId || !visible) return
    return watchConversation(conversationId, (reply) => {
      if (reply.ok)
        setConversation((previous) => preserveUnchangedTurns(previous, reply.conversation))
      else setFailure({ message: reply.error })
    })
  }, [conversationId, visible])

  const permissionRequest = useRef({ conversation, request })
  useEffect(() => {
    permissionRequest.current = { conversation, request }
  }, [conversation, request])
  const respondToPermission = useCallback(
    async (activityId: string, decision: PermissionDecision): Promise<void> => {
      const { conversation, request } = permissionRequest.current
      if (conversation)
        await request({
          action: 'respondToPermission',
          conversationId: conversation.id,
          activityId,
          decision
        })
    },
    []
  )

  const turns = conversation?.turns ?? []
  const active = isConversationTurnActive(conversation?.turns.at(-1))

  return {
    active,
    conversation,
    turns: starting && starting.previousTurnId === latestTurnId ? [...turns, starting.turn] : turns,
    sentAt: starting?.turn.createdAt,
    error: failure && failure.turnId === latestTurnId ? failure.message : null,
    reportError,
    target: isNew ? newTarget : (conversation?.target ?? draftTarget),
    targetIsDefault: isNew && !draftTarget && !!defaultTarget,
    respondToPermission,
    selectPermission: async (permission) => {
      if (conversation)
        await request({ action: 'selectPermission', conversationId: conversation.id, permission })
    },
    selectTarget: async (target) => {
      if (conversation)
        await request({ action: 'selectTarget', conversationId: conversation.id, target })
      else setDraftTarget(target)
    },
    retryTurn: request,
    send: (prompt, { steer, ...options }) => {
      if (!projectId && !conversationId) {
        const error = 'Select a Project before sending a message.'
        reportError(error)
        return Promise.resolve({ error })
      }
      const selectedId = conversationId ?? conversation?.id
      const newConversationId = crypto.randomUUID()
      // A new Conversation is shown from its first event, so that it can be stopped while its Turn
      // starts, and so that a retry continues it if the start fails.
      let adopted = false
      const unwatch = selectedId
        ? undefined
        : watchConversation(newConversationId, (reply) => {
            if (adopted || !reply.ok || !reply.conversation) return
            adopted = true
            const { id, projectId } = reply.conversation
            setConversation((previous) => preserveUnchangedTurns(previous, reply.conversation))
            selectionChanged.current({ conversationId: id, projectId })
          })
      if (!active) {
        setStarting({
          turn: startingTurn(prompt, options.attachments, options.permission, options.context),
          previousTurnId: latestTurnId
        })
      }
      return request(
        selectedId
          ? { action: 'send', conversationId: selectedId, prompt, steer, ...options }
          : {
              action: 'send',
              projectId: projectId!,
              newConversationId,
              prompt,
              target: newTarget ?? undefined,
              ...options
            }
      ).finally(() => {
        unwatch?.()
        if (!active) setStarting(null)
      })
    },
    retryPlanning: async (expectedTurnId) => {
      if (conversation)
        await request({
          action: 'retryPlanning',
          conversationId: conversation.id,
          ...(expectedTurnId === undefined ? {} : { expectedTurnId })
        })
    },
    restartMethod: async (expectedTurnId) => {
      if (conversation)
        await request({
          action: 'restartMethod',
          conversationId: conversation.id,
          ...(expectedTurnId === undefined ? {} : { expectedTurnId })
        })
    },
    stop: async () => {
      if (conversation) await request({ action: 'stop', conversationId: conversation.id })
    },
    removeQueuedMessage: async (messageId) => {
      if (conversation)
        await request({
          action: 'removeQueuedMessage',
          conversationId: conversation.id,
          messageId
        })
    },
    resumeQueue: async (confirmReopenImplementation) => {
      if (conversation)
        await request({
          action: 'resumeQueue',
          conversationId: conversation.id,
          ...(confirmReopenImplementation ? { confirmReopenImplementation: true } : {})
        })
    }
  }
}
