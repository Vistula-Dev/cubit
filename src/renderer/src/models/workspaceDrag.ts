import {
  moveTab,
  focusTab,
  restoreWorkspace,
  workspaceGroups,
  type SplitSide,
  type TabContent,
  type WorkspaceSession
} from './workspaceTabs.ts'

export const workspaceDragType = 'application/x-ai-agile-tab'

export type WorkspaceDrag = { tabId: string } | { content: TabContent }

export function startWorkspaceDrag(transfer: DataTransfer, value: WorkspaceDrag): void {
  transfer.effectAllowed = 'tabId' in value ? 'copyMove' : 'copy'
  transfer.setData(workspaceDragType, JSON.stringify(value))
}

export function dropWorkspaceTab(
  session: WorkspaceSession,
  drag: WorkspaceDrag,
  groupId: string,
  beforeId?: string,
  side?: SplitSide,
  copy = false,
  id = crypto.randomUUID(),
  newGroupId = crypto.randomUUID()
): WorkspaceSession {
  if (!workspaceGroups(session.layout).some(({ id }) => id === groupId)) return session
  const source = 'tabId' in drag ? session.tabs.find(({ id }) => id === drag.tabId) : undefined
  if ('tabId' in drag && !source) return session
  if (source && !copy) return moveTab(session, source.id, groupId, beforeId, side, newGroupId)
  const content = 'content' in drag ? drag.content : source!.content
  const opened: WorkspaceSession = {
    ...session,
    tabs: [...session.tabs, { id, groupId, content, temporary: false, values: {} }]
  }
  return moveTab(focusTab(opened, id), id, groupId, beforeId, side, newGroupId)
}

export function readWorkspaceDrag(transfer: DataTransfer): WorkspaceDrag | null {
  try {
    const value: unknown = JSON.parse(transfer.getData(workspaceDragType))
    if (!value || typeof value !== 'object') return null
    if ('tabId' in value && typeof value.tabId === 'string') return { tabId: value.tabId }
    if ('content' in value) {
      const tab = restoreWorkspace({ tabs: [{ id: 'drag', content: value.content }] }).tabs[0]
      if (tab) return { content: tab.content }
    }
  } catch {
    return null
  }
  return null
}
