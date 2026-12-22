import { z } from 'zod'

const tabContentSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('inbox') }),
  z.object({
    kind: z.enum(['idea', 'ideas', 'project', 'projectEditor', 'workItem', 'supporting']),
    entityId: z.string()
  }),
  z.object({
    kind: z.literal('conversation'),
    entityId: z.string().nullable(),
    projectId: z.string().nullable()
  })
])
export type TabContent = z.infer<typeof tabContentSchema>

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
  newGroupId: string = crypto.randomUUID()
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

const valuesSchema = z.record(z.string(), z.unknown())
const savedTabSchema = z.object({
  id: z.string(),
  groupId: z.string().catch(''),
  content: tabContentSchema,
  temporary: z.boolean().catch(false),
  pinned: z.literal(true).optional().catch(undefined),
  innerView: z
    .object({ direction: z.enum(['horizontal', 'vertical']), values: valuesSchema })
    .optional()
    .catch(undefined),
  values: valuesSchema.catch({})
})
const savedLayoutSchema: z.ZodType<WorkspaceLayout> = z.lazy(() =>
  z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('group'),
      id: z.string(),
      activeId: z.string().nullable().catch(null),
      locked: z.boolean().optional(),
      keepEmpty: z.boolean().optional()
    }),
    z.object({
      kind: z.literal('split'),
      id: z.string(),
      direction: z.enum(['horizontal', 'vertical']),
      ratio: z
        .number()
        .catch(0.5)
        .transform((ratio) => Math.max(0.1, Math.min(0.9, ratio))),
      first: savedLayoutSchema,
      second: savedLayoutSchema
    })
  ])
)
const savedSessionSchema = z.object({
  tabs: z.array(z.unknown()),
  layout: savedLayoutSchema
    .refine((layout) => {
      const ids = layoutIds(layout)
      return new Set(ids).size === ids.length
    })
    .nullable()
    .catch(null),
  activeGroupId: z.string().optional().catch(undefined),
  closedTabs: z.array(z.unknown()).optional().catch(undefined),
  maximizedGroupId: z.string().optional().catch(undefined)
})

function layoutIds(layout: WorkspaceLayout): string[] {
  return layout.kind === 'group'
    ? [layout.id]
    : [layout.id, ...layoutIds(layout.first), ...layoutIds(layout.second)]
}

/** Keeps each valid tab once, in a known group, with at most one preview per group. */
function restoreTabs(saved: unknown[], layout: WorkspaceLayout): WorkspaceTab[] {
  const groupIds = workspaceGroups(layout).map(({ id }) => id)
  const ids = new Set<string>()
  const previewGroups = new Set<string>()
  return saved.flatMap((value) => {
    const { success, data } = savedTabSchema.safeParse(value)
    if (!success || ids.has(data.id)) return []
    ids.add(data.id)
    const groupId = groupIds.includes(data.groupId) ? data.groupId : groupIds[0]
    const temporary = data.temporary && !data.pinned && !previewGroups.has(groupId)
    if (temporary) previewGroups.add(groupId)
    return [{ ...data, groupId, temporary }]
  })
}

/** Rebuilds a saved session, dropping only the parts that are damaged. */
export function restoreWorkspace(value: unknown): WorkspaceSession {
  const { success, data } = savedSessionSchema.safeParse(value)
  if (!success) return emptyWorkspace
  const layout = data.layout ?? emptyWorkspace.layout
  const groups = workspaceGroups(layout)
  const tabs = restoreTabs(data.tabs, layout)
  let session = pruneWorkspace({
    tabs,
    layout,
    activeGroupId: data.activeGroupId ?? groups[0].id
  })
  if (!data.layout && tabs.length) session = focusTab(session, tabs[0].id)
  if (data.closedTabs)
    session.closedTabs = restoreTabs(data.closedTabs.slice(-20), emptyWorkspace.layout)
  if (groups.some(({ id }) => id === data.maximizedGroupId))
    session.maximizedGroupId = data.maximizedGroupId
  return session
}
