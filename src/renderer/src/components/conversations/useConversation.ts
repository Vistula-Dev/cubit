import {
  type ConversationModelTarget,
  conversationModelTargetSchema
} from '../../../../shared/modelTargets'
import { unavailableMessage } from '../../utils/useTrackedRequest'
import { useCallback, useEffect, useRef, useState } from 'react'
import { replyError } from '../../../../shared/actionReply'
import {
  isConversationTurnActive,
  type Conversation,
  type ConversationAttachment,
  type ConversationPermission,
  type ConversationRequest,
  type PermissionDecision
} from '../../../../shared/conversations'
import { useTabValue } from '../workbench/tabContext'

type OpenConversationRequest = Extract<
  ConversationRequest,
  { action: 'read' | 'send' | 'stop' | 'selectTarget' | 'respondToPermission' | 'restartMethod' }
>

const savedTargetSchema = conversationModelTargetSchema.nullable()

export interface ConversationSelection {
  conversationId: string | null
  projectId: string | null
}

/** Resolves with why the message was not sent, or with null. */
export type SendMessage = (
  prompt: string,
  options: {
    permission: ConversationPermission
    branch?: string
    confirmUnownedBranch?: boolean
    attachments: ConversationAttachment[]
  }
) => Promise<string | null>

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
  const [openId, setOpenId] = useState(conversationId)
  if (openId !== conversationId) {
    setOpenId(conversationId)
    if (conversation?.id !== conversationId) setConversation(null)
  }
  const currentConversation = useRef(conversation)
  const selectionChanged = useRef(onConversationChange)
  useEffect(() => {
    currentConversation.current = conversation
    selectionChanged.current = onConversationChange
  }, [conversation, onConversationChange])
  const [error, setError] = useState<string | null>(null)
  const [draftTarget, setDraftTarget] = useTabValue('conversation-target', savedTargetSchema, null)
  const creatingRef = useRef(false)

  const request = useCallback(async (input: OpenConversationRequest): Promise<string | null> => {
    setError(null)
    try {
      const reply = await window.api.conversations.request(input)
      setError(replyError(reply))
      if (!reply.ok) return reply.error
      if (reply.conversation) {
        setConversation(reply.conversation)
        if (input.action === 'send')
          selectionChanged.current({
            conversationId: reply.conversation.id,
            projectId: reply.conversation.projectId
          })
      }
      return null
    } catch {
      const failure = unavailableMessage
      setError(failure)
      return failure
    }
  }, [])

  useEffect(() => {
    const unsubscribe = window.api.conversations.onEvent(({ conversation: next }) => {
      if (next.id === conversationId || (next.projectId === projectId && creatingRef.current))
        setConversation(next)
    })
    if (conversationId && currentConversation.current?.id !== conversationId)
      void request({ action: 'read', conversationId })
    return unsubscribe
  }, [conversationId, projectId, request])

  const respondToPermission = useCallback(
    async (activityId: string, decision: PermissionDecision): Promise<void> => {
      if (conversation)
        await request({
          action: 'respondToPermission',
          conversationId: conversation.id,
          activityId,
          decision
        })
    },
    [conversation, request]
  )

  return {
    active: isConversationTurnActive(conversation?.turns.at(-1)),
    conversation,
    error,
    target: conversation?.target ?? draftTarget,
    respondToPermission,
    selectTarget: async (target) => {
      if (conversation)
        await request({ action: 'selectTarget', conversationId: conversation.id, target })
      else setDraftTarget(target)
    },
    send: (prompt, options) => {
      if (!projectId && !conversationId)
        return Promise.resolve('Select a Project before sending a message.')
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
    restartMethod: async () => {
      if (conversation) await request({ action: 'restartMethod', conversationId: conversation.id })
    },
    stop: async () => {
      if (conversation) await request({ action: 'stop', conversationId: conversation.id })
    }
  }
}
