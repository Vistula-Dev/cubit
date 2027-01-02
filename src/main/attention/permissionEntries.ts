import type { AttentionEntry } from '../../shared/attention.ts'
import { providerNames } from '../../shared/providers.ts'
import type { PendingPermission } from '../conversations/RuntimeConversation.ts'
import { attentionReason } from './attentionReason.ts'
import type { AttentionSourceReader } from './AttentionRegistry.ts'

function permissionReason({
  operation,
  detail,
  title
}: Pick<PendingPermission, 'operation' | 'detail' | 'title'>): string {
  const text =
    operation?.command?.trim() ||
    (operation?.paths?.length ? operation.paths.map(({ path }) => path).join(', ') : undefined) ||
    operation?.toolName?.trim() ||
    operation?.explanation?.trim() ||
    detail.trim() ||
    title.trim() ||
    'Permission requested'
  return attentionReason(text)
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
      note: permission.providerId ? `Asked by ${providerNames[permission.providerId]}` : null,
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
