import { useCallback, useMemo, useState } from 'react'
import {
  isConversationTurnActive,
  type Conversation,
  type GoBackPreview,
  type GoBackTarget
} from '../../../../shared/conversations'
import {
  getSavedVersions,
  getUnfinishedGoBack,
  type SavedVersion
} from '../../../../shared/workItems/savedVersions'
import type { WorkItem } from '../../models/WorkItem'
import { useVisibleQuery } from '../../utils/useVisibleQuery'
import { useTabActive } from '../workbench/tabContext'
import type { ReportError } from './useConversation'
import { useConversationAction } from './useConversationAction'

/** The saved versions of a Conversation and how to go back to one. */
export interface GoBackControls {
  versionsByTurn: ReadonlyMap<string, readonly SavedVersion[]>
  /** Why going back is not possible now. */
  blocked: string | null
  /** Whether the effects of going back are being read. */
  opening: boolean
  open: (target: GoBackTarget) => void
}

export interface OpenGoBack {
  target: GoBackTarget
  preview: GoBackPreview
}

function useBlockedReason(conversation: Conversation | null, enabled: boolean): string | null {
  const id = conversation?.id ?? ''
  const active = isConversationTurnActive(conversation?.turns.at(-1))
  const tabActive = useTabActive()
  const reply = useVisibleQuery(
    JSON.stringify([id, active, conversation?.updatedAt]),
    () =>
      window.api.conversations
        .request({ action: 'goBackStatus', conversationId: id })
        .catch(() => ({ ok: false as const, error: 'Saved versions are unavailable.' })),
    enabled && tabActive && !active,
    3000
  )
  if (active) return 'Wait for the agent to finish.'
  if (!reply) return null
  return reply.ok ? reply.blocked : reply.error
}

/** Reads both effects of going back before the user is asked to confirm them. */
export function useGoBack(
  conversation: Conversation | null,
  workItem: WorkItem | null,
  onError: ReportError
): {
  controls: GoBackControls
  opened: OpenGoBack | null
  close: () => void
  /** The restored version whose messages still have to move. */
  unfinished: SavedVersion | undefined
} {
  const [opened, setOpened] = useState<OpenGoBack | null>(null)
  const { busy: opening, run } = useConversationAction(onError)
  const conversationId = conversation?.id
  const timeline = workItem?.timeline
  const versionsByTurn = useMemo(() => {
    const byTurn = new Map<string, SavedVersion[]>()
    for (const version of getSavedVersions(timeline ?? []))
      if (version.conversationId === conversationId)
        byTurn.set(version.turnId, [...(byTurn.get(version.turnId) ?? []), version])
    return byTurn
  }, [timeline, conversationId])
  const blocked = useBlockedReason(conversation, versionsByTurn.size > 0)
  const open = useCallback(
    async (target: GoBackTarget): Promise<void> => {
      if (!conversationId) return
      const reply = await run({ action: 'previewGoBack', conversationId, target })
      if (reply) setOpened({ target, preview: reply.preview })
    },
    [conversationId, run]
  )
  const controls = useMemo<GoBackControls>(
    () => ({ versionsByTurn, blocked, opening, open: (target) => void open(target) }),
    [versionsByTurn, blocked, opening, open]
  )
  return {
    controls,
    opened,
    close: () => setOpened(null),
    unfinished: conversation && timeline ? getUnfinishedGoBack(conversation, timeline) : undefined
  }
}
