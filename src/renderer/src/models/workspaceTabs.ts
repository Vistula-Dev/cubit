export type TabContent =
  | { kind: 'project'; entityId: string }
  | { kind: 'workItem'; entityId: string }
  | { kind: 'conversation'; entityId: string | null; projectId: string }
  | { kind: 'inbox' }

export interface WorkspaceTab {
  id: string
  content: TabContent
  temporary: boolean
  values: Record<string, unknown>
}

export interface WorkspaceSession {
  tabs: WorkspaceTab[]
  activeId: string | null
}

export const emptyWorkspace: WorkspaceSession = { tabs: [], activeId: null }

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
  sourceId?: string
): WorkspaceSession {
  if (sourceId)
    session = {
      ...session,
      tabs: session.tabs.map((tab) => (tab.id === sourceId ? { ...tab, temporary: false } : tab))
    }
  const existing = session.tabs.find((tab) => contentKey(tab.content) === contentKey(content))
  if (existing)
    return {
      tabs: session.tabs.map((tab) =>
        tab.id === existing.id && permanent ? { ...tab, temporary: false } : tab
      ),
      activeId: existing.id
    }
  const tab: WorkspaceTab = { id, content, temporary: !permanent, values: {} }
  const temporary = session.tabs.findIndex((tab) => tab.temporary)
  const tabs = [...session.tabs]
  if (!permanent && temporary >= 0) tabs.splice(temporary, 1, tab)
  else tabs.push(tab)
  return { tabs, activeId: id }
}

export function closeTab(session: WorkspaceSession, id: string): WorkspaceSession {
  const index = session.tabs.findIndex((tab) => tab.id === id)
  const tabs = session.tabs.filter((tab) => tab.id !== id)
  return {
    tabs,
    activeId:
      session.activeId === id
        ? (tabs[Math.min(index, tabs.length - 1)]?.id ?? null)
        : session.activeId
  }
}

export function selectAdjacentTab(session: WorkspaceSession, direction: number): WorkspaceSession {
  if (!session.tabs.length) return session
  const index = session.tabs.findIndex((tab) => tab.id === session.activeId)
  return {
    ...session,
    activeId: session.tabs[(index + direction + session.tabs.length) % session.tabs.length].id
  }
}

export function restoreWorkspace(value: unknown): WorkspaceSession {
  if (!value || typeof value !== 'object' || !('tabs' in value) || !Array.isArray(value.tabs))
    return emptyWorkspace
  const keys = new Set<string>()
  const ids = new Set<string>()
  let temporary = false
  const tabs: WorkspaceTab[] = []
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
      ((content.kind === 'project' || content.kind === 'workItem') &&
        typeof content.entityId === 'string') ||
      (content.kind === 'conversation' &&
        typeof content.projectId === 'string' &&
        (content.entityId === null || typeof content.entityId === 'string'))
    ))
      continue
    const key = contentKey(content)
    if (keys.has(key) || ids.has(tab.id)) continue
    keys.add(key)
    ids.add(tab.id)
    const isTemporary = tab.temporary === true && !temporary
    temporary ||= isTemporary
    tabs.push({
      id: tab.id,
      content,
      temporary: isTemporary,
      values:
        tab.values && typeof tab.values === 'object' && !Array.isArray(tab.values) ? tab.values : {}
    })
  }
  const activeId =
    'activeId' in value && typeof value.activeId === 'string' && ids.has(value.activeId)
      ? value.activeId
      : (tabs[0]?.id ?? null)
  return { tabs, activeId }
}
