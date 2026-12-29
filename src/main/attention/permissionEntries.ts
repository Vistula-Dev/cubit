import { attentionReasonMax, type AttentionEntry } from '../../shared/attention.ts'
import type { PendingPermission } from '../conversations/RuntimeConversation.ts'
import type { AttentionSourceReader } from './AttentionRegistry.ts'

function permissionReason({ detail, title }: Pick<PendingPermission, 'detail' | 'title'>): string {
  const text = detail.trim() || title.trim() || 'Permission requested'
  return text.length > attentionReasonMax ? `${text.slice(0, attentionReasonMax - 1)}…` : text
}

/** Derives one attention entry for each live permission request waiting in this process. */
export function permissionEntries(source: {
  pendingPermissions: () => PendingPermission[]
}): AttentionSourceReader {
  return (): AttentionEntry[] =>
    source.pendingPermissions().map((permission) => ({
      id: `permission:${permission.activityId}`,
      kind: 'permission',
      group: 'needsAttention',
      title: permission.conversationTitle,
      reason: permissionReason(permission),
      note: null,
      actionLabel: 'Open Conversation',
      projectId: permission.projectId,
      since: permission.createdAt,
      source: {
        conversationId: permission.conversationId,
        turnId: permission.turnId,
        activityId: permission.activityId,
        ...(permission.workItemId ? { workItemId: permission.workItemId } : {}),
        ...(permission.ideaId ? { ideaId: permission.ideaId } : {})
      }
    }))
}
