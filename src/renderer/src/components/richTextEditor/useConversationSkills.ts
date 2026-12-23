import type { ConversationModelTarget } from '../../../../shared/modelTargets'
import { useEffect, useState } from 'react'
import type { ConversationSkill } from '../../../../shared/conversations'

export interface SkillContext {
  projectId?: string
  conversationId?: string
  target: ConversationModelTarget | null
  disabled: boolean
}

interface SkillCatalog {
  skills: ConversationSkill[]
  loading: boolean
  error: string | null
}

export function useConversationSkills({
  projectId,
  conversationId,
  target
}: SkillContext): SkillCatalog & {
  retry: () => void
} {
  const [catalog, setCatalog] = useState<SkillCatalog>({ skills: [], loading: true, error: null })
  const [attempt, setAttempt] = useState(0)
  const providerId = target?.providerId
  const modelId = target?.modelId
  const effort = target?.effort
  useEffect(() => {
    let cancelled = false
    let refreshed = false
    const selected =
      providerId && modelId ? { providerId, modelId, effort: effort ?? null } : undefined
    const unsubscribe = window.api.conversations.onSkills((event) => {
      if (
        event.scopeId === (conversationId ?? projectId) &&
        event.target?.providerId === providerId &&
        event.target?.modelId === modelId &&
        event.target?.effort === effort
      ) {
        refreshed = true
        setCatalog({ skills: event.skills, loading: false, error: null })
      }
    })
    void window.api.conversations
      .request(
        conversationId
          ? { action: 'listSkills', conversationId }
          : { action: 'listSkills', projectId: projectId!, target: selected }
      )
      .then((reply) => {
        if (!cancelled && !refreshed)
          setCatalog(
            reply.ok
              ? { skills: reply.skills, loading: false, error: null }
              : { skills: [], loading: false, error: reply.error }
          )
      })
      .catch(() => {
        if (!cancelled && !refreshed)
          setCatalog({ skills: [], loading: false, error: 'Skills could not be loaded.' })
      })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [projectId, conversationId, providerId, modelId, effort, attempt])
  return {
    ...catalog,
    retry: () => {
      setCatalog({ skills: [], loading: true, error: null })
      setAttempt((current) => current + 1)
    }
  }
}
