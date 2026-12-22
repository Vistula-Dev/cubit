import {
  moveTab,
  focusTab,
  restoreWorkbench,
  workbenchGroups,
  type SplitSide,
  type TabContent,
  type WorkbenchSession
} from './workbenchTabs.ts'

export const workbenchDragType = 'application/x-cubit-tab'

export type WorkbenchDrag =
  { tabId: string; tabIds?: string[] } | { groupId: string } | { content: TabContent }

export function startWorkbenchDrag(
  transfer: DataTransfer,
  value: WorkbenchDrag,
  type = workbenchDragType
): void {
  transfer.effectAllowed = 'content' in value ? 'copy' : 'copyMove'
  transfer.setData(type, JSON.stringify(value))
}

export interface DropDestination {
  groupId: string
  /** The tab before which the dropped one is placed, instead of last. */
  beforeId?: string
  /** Splits the group and drops into the new half. */
  side?: SplitSide
  copy?: boolean
}

export function dropWorkbenchTab(
  session: WorkbenchSession,
  drag: WorkbenchDrag,
  destination: DropDestination,
  id: string = crypto.randomUUID(),
  newGroupId: string = crypto.randomUUID()
): WorkbenchSession {
  const { groupId, beforeId, side, copy } = destination
  if (!workbenchGroups(session.layout).some(({ id }) => id === groupId)) return session
  if ('groupId' in drag || ('tabId' in drag && drag.tabIds && drag.tabIds.length > 1)) {
    const ids =
      'groupId' in drag
        ? session.tabs.filter((tab) => tab.groupId === drag.groupId).map(({ id }) => id)
        : drag.tabIds!
    if (!copy && !side && 'groupId' in drag && drag.groupId === groupId) return session
    if (!copy && beforeId && ids.includes(beforeId)) return session
    let current = session
    let targetId = groupId
    ids.forEach((tabId, index) => {
      const next = dropWorkbenchTab(
        current,
        { tabId },
        { ...destination, groupId: targetId, side: index === 0 ? side : undefined },
        crypto.randomUUID(),
        newGroupId
      )
      if (next !== current && index === 0 && side) targetId = newGroupId
      current = next
    })
    return current
  }
  const source = 'tabId' in drag ? session.tabs.find(({ id }) => id === drag.tabId) : undefined
  if ('tabId' in drag && !source) return session
  if (source && !copy) return moveTab(session, source.id, groupId, beforeId, side, newGroupId)
  const content = 'content' in drag ? drag.content : source!.content
  const opened: WorkbenchSession = {
    ...session,
    tabs: [...session.tabs, { id, groupId, content, temporary: false, values: {} }]
  }
  return moveTab(focusTab(opened, id), id, groupId, beforeId, side, newGroupId)
}

export function readWorkbenchDrag(
  transfer: DataTransfer,
  type = workbenchDragType
): WorkbenchDrag | null {
  try {
    const value: unknown = JSON.parse(transfer.getData(type))
    if (!value || typeof value !== 'object') return null
    if ('groupId' in value && typeof value.groupId === 'string') return { groupId: value.groupId }
    if ('tabId' in value && typeof value.tabId === 'string')
      return {
        tabId: value.tabId,
        ...('tabIds' in value &&
        Array.isArray(value.tabIds) &&
        value.tabIds.length <= 100 &&
        value.tabIds.every((id) => typeof id === 'string')
          ? { tabIds: [...new Set(value.tabIds)] as string[] }
          : {})
      }
    if ('content' in value) {
      const tab = restoreWorkbench({ tabs: [{ id: 'drag', content: value.content }] }).tabs[0]
      if (tab) return { content: tab.content }
    }
  } catch {
    return null
  }
  return null
}
