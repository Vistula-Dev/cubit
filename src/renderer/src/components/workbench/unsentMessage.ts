import { hasText } from '../../utils/hasText.ts'
import {
  contentKey,
  updateLayout,
  type WorkbenchSession,
  type WorkbenchTab
} from '../../models/workbenchTabs.ts'
import type { KeptView } from './KeptViews.ts'
import { attachmentValueKey, messageValueKey } from './workbenchStorage.ts'

/** Whether the stored values of a view hold a message that was not sent. */
export function holdsMessage(values: Record<string, unknown>): boolean {
  const html = values[messageValueKey]
  const files = values[attachmentValueKey]
  return (typeof html === 'string' && hasText(html)) || (Array.isArray(files) && files.length > 0)
}

export function tabHoldsMessage({ values, innerView }: WorkbenchTab): boolean {
  return holdsMessage(values) || holdsMessage(innerView?.values ?? {})
}

/**
 * Whether closing the view would lose something. A Conversation without a message has nothing to
 * keep, and neither has one whose message is also in a view that stays open, as after splitting.
 */
export function needsKeeping(
  closed: WorkbenchTab,
  tabs: WorkbenchTab[],
  closing: ReadonlySet<string>
): boolean {
  const { content, values, innerView } = closed
  if (content.kind !== 'conversation') return true
  if (!tabHoldsMessage(closed)) return false
  // Views of a new Conversation also keep their own model and permission.
  if (innerView || !content.entityId) return true
  const message = (view: Record<string, unknown>): string =>
    JSON.stringify([view[messageValueKey] ?? '', view[attachmentValueKey] ?? []])
  return !tabs.some(
    (tab) =>
      !closing.has(tab.id) &&
      contentKey(tab.content) === contentKey(content) &&
      message(tab.values) === message(values)
  )
}

/** Shows a kept view in a tab that is already open. Its new ID mounts the editors again. */
export function showInOpenTab(
  session: WorkbenchSession,
  id: string,
  newId: string,
  view: KeptView
): WorkbenchSession {
  const tab = session.tabs.find((tab) => tab.id === id)
  if (!tab) return session
  return {
    ...session,
    tabs: session.tabs.map((item) =>
      item === tab ? { ...tab, ...view, id: newId, temporary: false } : item
    ),
    layout: updateLayout(session.layout, tab.groupId, (node) =>
      node.kind === 'group' && node.activeId === id ? { ...node, activeId: newId } : node
    ),
    ...(session.selectedIds && {
      selectedIds: session.selectedIds.map((selected) => (selected === id ? newId : selected))
    }),
    ...(session.innerFocusedId === id && { innerFocusedId: undefined })
  }
}
