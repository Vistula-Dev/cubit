import {
  closeTab,
  focusTab,
  pruneWorkbench,
  updateLayout,
  workbenchGroups,
  type TabLayout,
  type WorkbenchSession,
  type WorkbenchTab
} from '../../models/workbenchTabs.ts'
import { workbenchRegions } from './tabLayout.ts'
import { closeEverything, type CloseOutcome } from './closeDrafts.ts'
import type { SplitSide } from '../../models/workbenchTabs.ts'

export type WorkbenchPreset = 'single' | 'columns' | 'rows' | 'threeColumns' | 'grid'
export type TabCloseScope = 'tab' | 'others' | 'right' | 'all' | 'group'

export function adjacentGroup(session: WorkbenchSession, side: SplitSide): string | undefined {
  const groups = workbenchRegions(session.layout).filter(({ node }) => node.kind === 'group')
  const active = groups.find(({ node }) => node.id === session.activeGroupId)
  if (!active) return undefined
  const center = (bounds: typeof active.bounds): [number, number] => [
    bounds.left + bounds.width / 2,
    bounds.top + bounds.height / 2
  ]
  const [x, y] = center(active.bounds)
  const horizontal = side === 'left' || side === 'right'
  const candidates = groups
    .map(({ node, bounds }) => {
      const [nextX, nextY] = center(bounds)
      const dx = nextX - x
      const dy = nextY - y
      const halfWidth = (active.bounds.width + bounds.width) / 2
      const halfHeight = (active.bounds.height + bounds.height) / 2
      const gap = horizontal
        ? (side === 'left' ? -dx : dx) - halfWidth
        : (side === 'top' ? -dy : dy) - halfHeight
      const overlap = horizontal ? halfHeight - Math.abs(dy) : halfWidth - Math.abs(dx)
      return { id: node.id, gap, overlap, distance: dx ** 2 + dy ** 2 }
    })
    // Only groups sharing an edge are neighbors. Allow for fractional split positions.
    .filter(({ gap, overlap }) => Math.abs(gap) < 1e-8 && overlap > 1e-8)
  return candidates.sort((first, second) => first.distance - second.distance)[0]?.id
}

export function closeCandidates(
  session: WorkbenchSession,
  id: string,
  scope: TabCloseScope
): WorkbenchTab[] {
  const tab = session.tabs.find((tab) => tab.id === id)
  if (!tab) return []
  const siblings = session.tabs.filter((item) => item.groupId === tab.groupId)
  const index = siblings.findIndex((item) => item.id === id)
  return session.tabs.filter((item) =>
    scope === 'tab'
      ? item.id === id
      : !item.pinned &&
        (scope === 'all' ||
          (item.groupId === tab.groupId &&
            (scope === 'group' ||
              (scope === 'others' && item.id !== id) ||
              (scope === 'right' && siblings.indexOf(item) > index))))
  )
}

export function closeWorkbenchTabs(
  session: WorkbenchSession,
  ids: string[],
  { open, kept }: CloseOutcome = closeEverything
): WorkbenchSession {
  const closing = ids.filter((id) => !open.has(id))
  const removed = session.tabs
    .filter((tab) => closing.includes(tab.id))
    // The drafts of a kept view are stored elsewhere, so reopening must not repeat them.
    .map((tab) => (kept.has(tab.id) ? { ...tab, values: {}, innerView: undefined } : tab))
  const next = closing.reduce(closeTab, session)
  return { ...next, closedTabs: [...(session.closedTabs ?? []), ...removed].slice(-20) }
}

export function reopenTab(session: WorkbenchSession): WorkbenchSession {
  const history = session.closedTabs ?? []
  const tab = history.at(-1)
  if (!tab) return session
  const existing = session.tabs.find(
    (item) =>
      item.id === tab.id ||
      (tab.content.kind === 'supporting' &&
        item.content.kind === 'supporting' &&
        item.content.entityId === tab.content.entityId)
  )
  if (existing) return { ...focusTab(session, existing.id), closedTabs: history.slice(0, -1) }
  const groupId = workbenchGroups(session.layout).some(({ id }) => id === tab.groupId)
    ? tab.groupId
    : session.activeGroupId
  const next = focusTab(
    { ...session, tabs: [...session.tabs, { ...tab, groupId, temporary: false }] },
    tab.id
  )
  return {
    ...next,
    closedTabs: history.slice(0, -1)
  }
}

/** Puts back tabs that left the session, in their old group if it is still there. */
export function returnTabs(session: WorkbenchSession, tabs: WorkbenchTab[]): WorkbenchSession {
  const groupIds = workbenchGroups(session.layout).map(({ id }) => id)
  const returned = tabs.map((tab) =>
    groupIds.includes(tab.groupId) ? tab : { ...tab, groupId: session.activeGroupId }
  )
  return pruneWorkbench({ ...session, tabs: [...session.tabs, ...returned] })
}

export function pinTab(session: WorkbenchSession, id: string): WorkbenchSession {
  const tab = session.tabs.find((tab) => tab.id === id)
  if (!tab) return session
  const tabs = session.tabs.map((item) =>
    item.id === id ? { ...item, pinned: !item.pinned, temporary: false } : item
  )
  return {
    ...session,
    tabs: [...tabs.filter((item) => item.pinned), ...tabs.filter((item) => !item.pinned)]
  }
}

export function selectTab(
  session: WorkbenchSession,
  id: string,
  mode: 'single' | 'toggle' | 'range'
): WorkbenchSession {
  const tab = session.tabs.find((tab) => tab.id === id)
  if (!tab) return session
  const selected = session.selectedIds ?? [
    workbenchGroups(session.layout).find((group) => group.id === tab.groupId)?.activeId ?? id
  ]
  const siblings = session.tabs.filter((item) => item.groupId === tab.groupId)
  let selectedIds = [id]
  if (mode === 'toggle')
    selectedIds = selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id]
  if (mode === 'range') {
    const anchor = siblings.findIndex((item) => item.id === selected[0])
    const end = siblings.findIndex((item) => item.id === id)
    selectedIds = siblings
      .slice(Math.min(anchor < 0 ? end : anchor, end), Math.max(anchor, end) + 1)
      .map((item) => item.id)
  }
  return {
    ...focusTab(session, id),
    selectedIds: selectedIds.filter((id) => siblings.some((item) => item.id === id))
  }
}

export function applyPreset(session: WorkbenchSession, preset: WorkbenchPreset): WorkbenchSession {
  const count = preset === 'single' ? 1 : preset === 'threeColumns' ? 3 : preset === 'grid' ? 4 : 2
  const oldGroups = workbenchGroups(session.layout)
  const groups = Array.from({ length: count }, (_, index) => ({
    kind: 'group' as const,
    id: oldGroups[index]?.id ?? crypto.randomUUID(),
    activeId: oldGroups[index]?.activeId ?? null,
    keepEmpty: true,
    ...(oldGroups[index]?.locked ? { locked: true } : {})
  }))
  const split = (
    first: TabLayout,
    second: TabLayout,
    direction: 'horizontal' | 'vertical',
    ratio = 0.5
  ): TabLayout => ({
    kind: 'split',
    id: crypto.randomUUID(),
    first,
    second,
    direction,
    ratio
  })
  const layout =
    count === 1
      ? groups[0]
      : preset === 'grid'
        ? split(
            split(groups[0], groups[1], 'horizontal'),
            split(groups[2], groups[3], 'horizontal'),
            'vertical'
          )
        : count === 3
          ? split(groups[0], split(groups[1], groups[2], 'horizontal'), 'horizontal', 1 / 3)
          : split(groups[0], groups[1], preset === 'rows' ? 'vertical' : 'horizontal')
  const tabs = session.tabs.map((tab) => ({
    ...tab,
    temporary: groups.some((group) => group.id === tab.groupId) ? tab.temporary : false,
    groupId: groups.some((group) => group.id === tab.groupId) ? tab.groupId : groups[0].id
  }))
  return pruneWorkbench({
    ...session,
    tabs,
    layout,
    activeGroupId: groups.some((group) => group.id === session.activeGroupId)
      ? session.activeGroupId
      : groups[0].id,
    maximizedGroupId: undefined
  })
}

export function toggleGroupLock(session: WorkbenchSession, id: string): WorkbenchSession {
  return {
    ...session,
    layout: updateLayout(session.layout, id, (node) =>
      node.kind === 'group' ? { ...node, locked: !node.locked } : node
    )
  }
}

/** Exchange layout positions without changing either group's tabs or selection. */
export function moveGroup(session: WorkbenchSession, side: SplitSide): WorkbenchSession {
  const target = adjacentGroup(session, side)
  if (!target) return session
  const groups = workbenchGroups(session.layout)
  const source = groups.find((group) => group.id === session.activeGroupId)
  const destination = groups.find((group) => group.id === target)
  if (!source || !destination) return session
  const swap = (node: TabLayout): TabLayout => {
    if (node.kind === 'split')
      return { ...node, first: swap(node.first), second: swap(node.second) }
    if (node.id === source.id) return destination
    return node.id === destination.id ? source : node
  }
  return { ...session, layout: swap(session.layout) }
}
