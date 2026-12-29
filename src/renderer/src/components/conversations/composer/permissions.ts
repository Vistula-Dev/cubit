import {
  LockSimpleIcon,
  LockSimpleOpenIcon,
  QuestionIcon,
  ShieldCheckIcon
} from '@phosphor-icons/react'
import type { ConversationPermission } from '../../../../../shared/conversations'

export const permissions = {
  restricted: { label: 'Restricted', icon: LockSimpleIcon },
  alwaysAsk: { label: 'Always ask', icon: QuestionIcon },
  allowSafe: { label: 'Allow safe', icon: ShieldCheckIcon },
  allowAll: { label: 'Allow all', icon: LockSimpleOpenIcon }
} satisfies Record<ConversationPermission, unknown>
