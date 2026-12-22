import { useCallback, useEffect, useRef, useState } from 'react'
import {
  isConversationTurnActive,
  type Conversation,
  type ConversationAttachment,
  type ConversationModelTarget,
  type ConversationPermission,
  type ConversationRequest,
  type PermissionDecision
} from '../../../../shared/conversations'
import { conversationModelTargetSchema } from '../../../../shared/implementationRuns'
import { useTabValue } from '../workspace/tabContext'

const savedTargetSchema = conversationModelTargetSchema.nullable()

export interface ConversationSelection {
  conversationId: string | null
  projectId: string | null
}

export type SendMessage = (
  prompt: string,
  options: {
    permission: ConversationPermission
    branch?: string
    confirmUnownedBranch?: boolean
    attachments: ConversationAttachment[]
  }
) => Promise<void>

export interface ConversationController {
  active: boolean
  conversation: Conversation | null
  error: string | null
  target: ConversationModelTarget | null
  respondToPermission: (activityId: string, decision: PermissionDecision) => Promise<void>
  selectTarget: (target: ConversationModelTarget) => Promise<void>
  send: SendMessage
  stop: () => Promise<void>
  restartMethod: () => Promise<void>
}

/** The open Conversation, the requests it accepts, and why the last of them failed. */
export function useConversation(
  projectId: string | undefined,
  conversationId: string | null,
  onConversationChange: (selection: ConversationSelection) => void
): ConversationController {
  const [conversation, setConversation] = useState<Conversation | null>(null)
  const currentConversation = useRef(conversation)
  const selectionChanged = useRef(onConversationChange)
  useEffect(() => {
    currentConversation.current = conversation
    selectionChanged.current = onConversationChange
  }, [conversation, onConversationChange])
  const [error, setError] = useState<string | null>(null)
  const [draftTarget, setDraftTarget] = useTabValue('conversation-target', savedTargetSchema, null)
  const creatingRef = useRef(false)

  const request = useCallback((input: ConversationRequest): Promise<void> => {
    setError(null)
    return window.api.conversations
      .request(input)
      .then((reply) => {
        if (!reply.ok) throw new Error(reply.error)
        if (reply.conversation) {
          setConversation(reply.conversation)
          if (input.action === 'send')
            selectionChanged.current({
              conversationId: reply.conversation.id,
              projectId: reply.conversation.projectId
            })
        }
      })
      .catch((cause: unknown) => {
        setError(
          cause instanceof Error
            ? cause.message
            : 'Conversation controls are unavailable. Open this application in Electron.'
        )
        if (input.action === 'send') throw cause
      })
  }, [])

  useEffect(() => {
    const reset = setTimeout(() => {
      setConversation((current) => (current?.id === conversationId ? current : null))
    }, 0)
    const unsubscribe = window.api.conversations.onEvent(({ conversation: next }) => {
      if (next.id === conversationId || (next.projectId === projectId && creatingRef.current))
        setConversation(next)
    })
    const initial = setTimeout(() => {
      if (conversationId && currentConversation.current?.id !== conversationId)
        void request({ action: 'read', conversationId })
    }, 0)
    return () => {
      clearTimeout(reset)
      clearTimeout(initial)
      unsubscribe()
    }
  }, [conversationId, projectId, request])

  const respondToPermission = useCallback(
    (activityId: string, decision: PermissionDecision): Promise<void> =>
      conversation
        ? request({
            action: 'respondToPermission',
            conversationId: conversation.id,
            activityId,
            decision
          })
        : Promise.resolve(),
    [conversation, request]
  )

  return {
    active: isConversationTurnActive(conversation?.turns.at(-1)),
    conversation,
    error,
    target: conversation?.target ?? draftTarget,
    respondToPermission,
    selectTarget: (target) => {
      if (conversation)
        return request({ action: 'selectTarget', conversationId: conversation.id, target })
      setDraftTarget(target)
      return Promise.resolve()
    },
    send: (prompt, options) => {
      if (!projectId && !conversationId) return Promise.resolve()
      const selectedId = conversationId ?? conversation?.id
      creatingRef.current = !selectedId
      return request(
        selectedId
          ? { action: 'send', conversationId: selectedId, prompt, ...options }
          : {
              action: 'send',
              projectId: projectId!,
              prompt,
              target: draftTarget ?? undefined,
              ...options
            }
      ).finally(() => {
        creatingRef.current = false
      })
    },
    restartMethod: () =>
      conversation
        ? request({ action: 'restartMethod', conversationId: conversation.id })
        : Promise.resolve(),
    stop: () =>
      conversation
        ? request({ action: 'stop', conversationId: conversation.id })
        : Promise.resolve()
  }
}
