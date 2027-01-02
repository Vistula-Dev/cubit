import { useCallback } from 'react'
import {
  conversationPermissionSchema,
  isConversationTurnActive,
  type Conversation,
  type ConversationPermission,
  type ConversationTurn
} from '../../../../../shared/conversations'
import { useTabValue } from '../../workbench/tabContext'
import type { ConversationStage } from '../ConversationHeader'

const savedPermissionSchema = conversationPermissionSchema.nullable()

export const planningReadOnlyTooltip =
  'Planning never changes files. Implementation starts after you accept a plan.'

export interface ConversationAccess {
  /** The permission level that the next Turn will use. */
  permission: ConversationPermission
  /** The level shown in the selector: the running Turn's level while active, otherwise `permission`. */
  displayedPermission: ConversationPermission
  /** Whether this Conversation is always read-only and hides the selector. */
  readOnly: boolean
  writable: boolean
  /** Explanation shown on hover and keyboard focus for a Planning Read-only label. */
  readOnlyTooltip?: string
  /** Whether Restricted may be chosen in the selector. */
  allowRestricted: boolean
  select: (permission: ConversationPermission) => void
}

/** Selected and displayed access for one Conversation, shared via main once it has an identity. */
export function useConversationPermission({
  advisory,
  stage,
  conversation,
  conversationId,
  turns,
  onSelect
}: {
  advisory: boolean
  stage: ConversationStage
  conversation: Conversation | null
  conversationId: string | null
  turns: ConversationTurn[]
  onSelect: (permission: ConversationPermission) => Promise<void>
}): ConversationAccess {
  const planning = !advisory && Boolean(conversation?.workItemId && stage === 'planning')
  const readOnly = advisory || planning
  const allowRestricted = !readOnly && stage === 'planning'
  const defaultPermission: ConversationPermission = stage === 'planning' ? 'restricted' : 'allowAll'
  const [draft, setDraft] = useTabValue('message-permission', savedPermissionSchema, null)
  const hasIdentity = Boolean(conversation?.id ?? conversationId)
  const rawSelected = conversation ? conversation.permission : hasIdentity ? null : draft
  const allowed = !allowRestricted && rawSelected === 'restricted' ? null : rawSelected
  const permission: ConversationPermission = readOnly
    ? 'restricted'
    : (allowed ?? defaultPermission)
  const latestTurn = turns.at(-1)
  const activePermission = isConversationTurnActive(latestTurn) ? latestTurn?.permission : undefined
  const displayedPermission: ConversationPermission = readOnly
    ? 'restricted'
    : (activePermission ?? permission)

  const select = useCallback(
    (next: ConversationPermission) => {
      if (readOnly || (!allowRestricted && next === 'restricted')) return
      if (conversation) void onSelect(next)
      else if (!conversationId) setDraft(next)
    },
    [readOnly, allowRestricted, conversation, conversationId, onSelect, setDraft]
  )

  return {
    permission,
    displayedPermission,
    writable: !readOnly && permission !== 'restricted',
    readOnly,
    readOnlyTooltip: planning ? planningReadOnlyTooltip : undefined,
    allowRestricted,
    select
  }
}
