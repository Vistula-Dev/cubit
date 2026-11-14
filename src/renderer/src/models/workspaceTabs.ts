export type TabContent =
  | { kind: 'idea'; entityId: string }
  | { kind: 'ideas'; entityId: string }
  | { kind: 'project'; entityId: string }
  | { kind: 'projectEditor'; entityId: string }
  | { kind: 'workItem'; entityId: string }
  | { kind: 'conversation'; entityId: string | null; projectId: string | null }
  | { kind: 'inbox' }
  | { kind: 'supporting'; entityId: string }

export interface WorkspaceTab {
  id: string
  groupId: string
  content: TabContent
  temporary: boolean
  pinned?: boolean
  innerView?: { direction: 'horizontal' | 'vertical'; values: Record<string, unknown> }
  values: Record<string, unknown>
}

export interface WorkspaceSession {
  tabs: WorkspaceTab[]
  layout: WorkspaceLayout
  activeGroupId: string
  selectedIds?: string[]
  closedTabs?: WorkspaceTab[]
  maximizedGroupId?: string
  innerFocusedId?: string
}

export interface WorkspaceGroup {
  kind: 'group'
  id: string
  activeId: string | null
  locked?: boolean
  keepEmpty?: boolean
}

export interface WorkspaceSplit {
  kind: 'split'
  id: string
  direction: 'horizontal' | 'vertical'
  ratio: number
  first: WorkspaceLayout
  second: WorkspaceLayout
}

export type WorkspaceLayout = WorkspaceGroup | WorkspaceSplit
export type SplitSide = 'left' | 'right' | 'top' | 'bottom'

export const emptyWorkspace: WorkspaceSession = {
  tabs: [],
  layout: { kind: 'group', id: 'main', activeId: null },
  activeGroupId: 'main'
}

export function workspaceGroups(layout: WorkspaceLayout): WorkspaceGroup[] {
  return layout.kind === 'group'
    ? [layout]
    : [...workspaceGroups(layout.first), ...workspaceGroups(layout.second)]
}

export function activeTabId(session: WorkspaceSession): string | null {
  return (
    workspaceGroups(session.layout).find(({ id }) => id === session.activeGroupId)?.activeId ?? null
  )
}

export function updateLayout(
  layout: WorkspaceLayout,
  id: string,
  update: (node: WorkspaceLayout) => WorkspaceLayout
): WorkspaceLayout {
  if (layout.id === id) return update(layout)
  return layout.kind === 'group'
    ? layout
    : {
        ...layout,
        first: updateLayout(layout.first, id, update),
        second: updateLayout(layout.second, id, update)
      }
}

export function focusTab(session: WorkspaceSession, id: string): WorkspaceSession {
  const tab = session.tabs.find((tab) => tab.id === id)
  if (!tab) return session
  return {
    ...session,
    activeGroupId: tab.groupId,
    ...(session.maximizedGroupId && session.maximizedGroupId !== tab.groupId
      ? { maximizedGroupId: tab.groupId }
      : {}),
    layout: updateLayout(session.layout, tab.groupId, (node) => ({ ...node, activeId: id }))
  }
}

export function pruneWorkspace(session: WorkspaceSession): WorkspaceSession {
  const prune = (node: WorkspaceLayout): WorkspaceLayout | null => {
    if (node.kind === 'group') {
      const tabs = session.tabs.filter(({ groupId }) => groupId === node.id)
      return tabs.length || node.keepEmpty
        ? {
            ...node,
            activeId: tabs.some(({ id }) => id === node.activeId)
              ? node.activeId
              : (tabs[0]?.id ?? null)
          }
        : null
    }
    const first = prune(node.first)
    const second = prune(node.second)
    return first && second ? { ...node, first, second } : (first ?? second)
  }
  const layout = prune(session.layout) ?? emptyWorkspace.layout
  const groups = workspaceGroups(layout)
  return {
    ...session,
    layout,
    ...(session.maximizedGroupId && !groups.some(({ id }) => id === session.maximizedGroupId)
      ? { maximizedGroupId: undefined }
      : {}),
    activeGroupId: groups.some(({ id }) => id === session.activeGroupId)
      ? session.activeGroupId
      : groups[0].id
  }
}

export function contentKey(content: TabContent): string {
  return content.kind === 'inbox'
    ? 'inbox'
    : content.kind === 'conversation'
      ? `conversation:${content.entityId ?? `new:${content.projectId}`}`
      : `${content.kind}:${content.entityId}`
}

export function openTab(
  session: WorkspaceSession,
  content: TabContent,
  permanent: boolean,
  id: string,
  sourceId?: string,
  groupId = session.activeGroupId
): WorkspaceSession {
  if (!workspaceGroups(session.layout).some(({ id }) => id === groupId)) return session
  const groups = workspaceGroups(session.layout)
  if (groups.find(({ id }) => id === groupId)?.locked) {
    const unlocked = groups.find((group) => !group.locked)
    if (unlocked) groupId = unlocked.id
    else {
      groupId = `${id}-group`
      session = {
        ...session,
        layout: {
          kind: 'split',
          id: `${id}-split`,
          direction: 'horizontal',
          ratio: 0.5,
          first: session.layout,
          second: { kind: 'group', id: groupId, activeId: null }
        }
      }
    }
  }
  if (sourceId)
    session = {
      ...session,
      tabs: session.tabs.map((tab) => (tab.id === sourceId ? { ...tab, temporary: false } : tab))
    }
  const existing =
    session.tabs.find(
      (tab) => tab.groupId === groupId && contentKey(tab.content) === contentKey(content)
    ) ?? session.tabs.find((tab) => contentKey(tab.content) === contentKey(content))
  if (existing)
    return focusTab(
      {
        ...session,
        tabs: session.tabs.map((tab) =>
          tab.id === existing.id && permanent ? { ...tab, temporary: false } : tab
        )
      },
      existing.id
    )
  const tab: WorkspaceTab = { id, groupId, content, temporary: !permanent, values: {} }
  const temporary = session.tabs.findIndex((tab) => tab.temporary && tab.groupId === groupId)
  const tabs = [...session.tabs]
  if (!permanent && temporary >= 0) tabs.splice(temporary, 1, tab)
  else tabs.push(tab)
  return pruneWorkspace(focusTab({ ...session, tabs }, id))
}

export function closeTab(session: WorkspaceSession, id: string): WorkspaceSession {
  const tab = session.tabs.find((tab) => tab.id === id)
  if (!tab) return session
  const siblings = session.tabs.filter(({ groupId }) => groupId === tab.groupId)
  const index = siblings.findIndex((tab) => tab.id === id)
  const tabs = session.tabs.filter((tab) => tab.id !== id)
  const remaining = siblings.filter((tab) => tab.id !== id)
  return pruneWorkspace({
    ...session,
    tabs,
    ...(session.selectedIds
      ? { selectedIds: session.selectedIds.filter((selected) => selected !== id) }
      : {}),
    layout: updateLayout(session.layout, tab.groupId, (node) =>
      node.kind === 'group' && node.activeId === id
        ? { ...node, activeId: remaining[Math.min(index, remaining.length - 1)]?.id ?? null }
        : node
    )
  })
}

export function selectAdjacentTab(session: WorkspaceSession, direction: number): WorkspaceSession {
  const tabs = session.tabs.filter(({ groupId }) => groupId === session.activeGroupId)
  if (!tabs.length) return session
  const index = tabs.findIndex((tab) => tab.id === activeTabId(session))
  return focusTab(session, tabs[(index + direction + tabs.length) % tabs.length].id)
}

export function moveTab(
  session: WorkspaceSession,
  id: string,
  groupId: string,
  beforeId?: string,
  side?: SplitSide,
  newGroupId = crypto.randomUUID()
): WorkspaceSession {
  const tab = session.tabs.find((tab) => tab.id === id)
  if (!tab || !workspaceGroups(session.layout).some(({ id }) => id === groupId) || beforeId === id)
    return session
  if (
    side &&
    tab.groupId === groupId &&
    session.tabs.filter((tab) => tab.groupId === groupId).length === 1
  )
    return session
  let layout = session.layout
  const siblings = session.tabs.filter(({ groupId }) => groupId === tab.groupId)
  const sourceIndex = siblings.findIndex((item) => item.id === id)
  const remaining = siblings.filter((item) => item.id !== id)
  layout = updateLayout(layout, tab.groupId, (node) =>
    node.kind === 'group' && node.activeId === id
      ? { ...node, activeId: remaining[Math.min(sourceIndex, remaining.length - 1)]?.id ?? null }
      : node
  )
  if (side) {
    const group: WorkspaceGroup = { kind: 'group', id: newGroupId, activeId: id }
    layout = updateLayout(layout, groupId, (node) => ({
      kind: 'split',
      id: `${newGroupId}-split`,
      direction: side === 'left' || side === 'right' ? 'horizontal' : 'vertical',
      ratio: 0.5,
      first: side === 'left' || side === 'top' ? group : node,
      second: side === 'left' || side === 'top' ? node : group
    }))
    groupId = newGroupId
  }
  const tabs = session.tabs.filter((tab) => tab.id !== id)
  const index = beforeId
    ? tabs.findIndex((tab) => tab.id === beforeId && tab.groupId === groupId)
    : -1
  tabs.splice(index < 0 ? tabs.length : index, 0, { ...tab, groupId, temporary: false })
  tabs.sort((first, second) => Number(!!second.pinned) - Number(!!first.pinned))
  return pruneWorkspace(focusTab({ ...session, tabs, layout }, id))
}

export function restoreWorkspace(value: unknown): WorkspaceSession {
  if (!value || typeof value !== 'object' || !('tabs' in value) || !Array.isArray(value.tabs))
    return emptyWorkspace
  const ids = new Set<string>()
  const temporaryGroups = new Set<string>()
  const tabs: WorkspaceTab[] = []
  const layoutIds = new Set<string>()
  const restoreLayout = (value: unknown, depth = 0): WorkspaceLayout | null => {
    if (
      !value ||
      typeof value !== 'object' ||
      depth > 20 ||
      !('kind' in value) ||
      !('id' in value) ||
      typeof value.id !== 'string' ||
      layoutIds.has(value.id)
    )
      return null
    layoutIds.add(value.id)
    if (value.kind === 'group')
      return {
        kind: 'group',
        id: value.id,
        activeId: 'activeId' in value && typeof value.activeId === 'string' ? value.activeId : null,
        ...('locked' in value && value.locked === true ? { locked: true } : {}),
        ...('keepEmpty' in value && value.keepEmpty === true ? { keepEmpty: true } : {})
      }
    if (
      value.kind !== 'split' ||
      !('first' in value) ||
      !('second' in value) ||
      !('direction' in value) ||
      !['horizontal', 'vertical'].includes(String(value.direction))
    )
      return null
    const first = restoreLayout(value.first, depth + 1)
    const second = restoreLayout(value.second, depth + 1)
    if (!first || !second) return null
    return {
      kind: 'split',
      id: value.id,
      direction: value.direction as WorkspaceSplit['direction'],
      ratio:
        'ratio' in value && typeof value.ratio === 'number' && Number.isFinite(value.ratio)
          ? Math.max(0.1, Math.min(0.9, value.ratio))
          : 0.5,
      first,
      second
    }
  }
  const restoredLayout = 'layout' in value ? restoreLayout(value.layout) : null
  const layout = restoredLayout ?? emptyWorkspace.layout
  const groupIds = new Set(workspaceGroups(layout).map(({ id }) => id))
  for (const tab of value.tabs) {
    if (
      !tab ||
      typeof tab !== 'object' ||
      typeof tab.id !== 'string' ||
      !tab.content ||
      typeof tab.content !== 'object'
    )
      continue
    const content = tab.content
    if (!(
      content.kind === 'inbox' ||
      ((content.kind === 'idea' ||
        content.kind === 'ideas' ||
        content.kind === 'project' ||
        content.kind === 'projectEditor' ||
        content.kind === 'workItem' ||
        content.kind === 'supporting') &&
        typeof content.entityId === 'string') ||
      (content.kind === 'conversation' &&
        (content.projectId === null || typeof content.projectId === 'string') &&
        (content.entityId === null || typeof content.entityId === 'string'))
    ))
      continue
    if (ids.has(tab.id)) continue
    ids.add(tab.id)
    const groupId =
      typeof tab.groupId === 'string' && groupIds.has(tab.groupId)
        ? tab.groupId
        : workspaceGroups(layout)[0].id
    const isTemporary = tab.temporary === true && !tab.pinned && !temporaryGroups.has(groupId)
    if (isTemporary) temporaryGroups.add(groupId)
    tabs.push({
      id: tab.id,
      groupId,
      content,
      temporary: isTemporary,
      ...(tab.pinned === true ? { pinned: true } : {}),
      ...(tab.innerView &&
      typeof tab.innerView === 'object' &&
      ['horizontal', 'vertical'].includes(tab.innerView.direction) &&
      tab.innerView.values &&
      typeof tab.innerView.values === 'object' &&
      !Array.isArray(tab.innerView.values)
        ? { innerView: { direction: tab.innerView.direction, values: tab.innerView.values } }
        : {}),
      values:
        tab.values && typeof tab.values === 'object' && !Array.isArray(tab.values) ? tab.values : {}
    })
  }
  const legacyActiveId =
    'activeId' in value && typeof value.activeId === 'string' && ids.has(value.activeId)
      ? value.activeId
      : (tabs[0]?.id ?? null)
  let session = pruneWorkspace({
    tabs,
    layout,
    activeGroupId:
      'activeGroupId' in value && typeof value.activeGroupId === 'string'
        ? value.activeGroupId
        : workspaceGroups(layout)[0].id
  })
  if (!restoredLayout && legacyActiveId) session = focusTab(session, legacyActiveId)
  if ('closedTabs' in value && Array.isArray(value.closedTabs))
    session.closedTabs = restoreWorkspace({ tabs: value.closedTabs.slice(-20) }).tabs
  if (
    'maximizedGroupId' in value &&
    typeof value.maximizedGroupId === 'string' &&
    groupIds.has(value.maximizedGroupId)
  )
    session.maximizedGroupId = value.maximizedGroupId
  return session
}
