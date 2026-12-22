import {
  moveTab,
  focusTab,
  restoreWorkspace,
  workspaceGroups,
  type SplitSide,
  type TabContent,
  type WorkspaceSession
} from './workspaceTabs.ts'

export const workspaceDragType = 'application/x-cubit-tab'

export type WorkspaceDrag =
  { tabId: string; tabIds?: string[] } | { groupId: string } | { content: TabContent }

export function startWorkspaceDrag(
  transfer: DataTransfer,
  value: WorkspaceDrag,
  type = workspaceDragType
): void {
  transfer.effectAllowed = 'content' in value ? 'copy' : 'copyMove'
  transfer.setData(type, JSON.stringify(value))
}

export function dropWorkspaceTab(
  session: WorkspaceSession,
  drag: WorkspaceDrag,
  groupId: string,
  beforeId?: string,
  side?: SplitSide,
  copy = false,
  id: string = crypto.randomUUID(),
  newGroupId: string = crypto.randomUUID()
): WorkspaceSession {
  if (!workspaceGroups(session.layout).some(({ id }) => id === groupId)) return session
  if ('groupId' in drag || ('tabId' in drag && drag.tabIds && drag.tabIds.length > 1)) {
    const ids =
      'groupId' in drag
        ? session.tabs.filter((tab) => tab.groupId === drag.groupId).map(({ id }) => id)
        : drag.tabIds!
    if (!copy && !side && 'groupId' in drag && drag.groupId === groupId) return session
    if (!copy && beforeId && ids.includes(beforeId)) return session
    let current = session
    let destination = groupId
    ids.forEach((tabId, index) => {
      const next = dropWorkspaceTab(
        current,
        { tabId },
        destination,
        beforeId,
        index === 0 ? side : undefined,
        copy,
        crypto.randomUUID(),
        newGroupId
      )
      if (next !== current && index === 0 && side) destination = newGroupId
      current = next
    })
    return current
  }
  const source = 'tabId' in drag ? session.tabs.find(({ id }) => id === drag.tabId) : undefined
  if ('groupId' in drag) return session
  if ('tabId' in drag && !source) return session
  if (source && !copy) return moveTab(session, source.id, groupId, beforeId, side, newGroupId)
  const content = 'content' in drag ? drag.content : source!.content
  const opened: WorkspaceSession = {
    ...session,
    tabs: [...session.tabs, { id, groupId, content, temporary: false, values: {} }]
  }
  return moveTab(focusTab(opened, id), id, groupId, beforeId, side, newGroupId)
}

export function readWorkspaceDrag(
  transfer: DataTransfer,
  type = workspaceDragType
): WorkspaceDrag | null {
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
      const tab = restoreWorkspace({ tabs: [{ id: 'drag', content: value.content }] }).tabs[0]
      if (tab) return { content: tab.content }
    }
  } catch {
    return null
  }
  return null
}
