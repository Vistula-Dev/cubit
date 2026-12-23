import type { TerminalScope } from '../../../shared/terminal'

export interface TerminalPane {
  id: string
  scope: TerminalScope
}

/** Terminals shown side by side. */
export interface TerminalGroup<Pane extends TerminalPane> {
  id: string
  panes: Pane[]
  activeId: string
}

export interface TerminalLayout<Pane extends TerminalPane> {
  groups: TerminalGroup<Pane>[]
  /** The selected group of each Project. */
  selected: Record<string, string>
}

export function selectGroup<Pane extends TerminalPane>(
  layout: TerminalLayout<Pane>,
  projectId: string,
  groupId: string
): TerminalLayout<Pane> {
  return { ...layout, selected: { ...layout.selected, [projectId]: groupId } }
}

/** Adds the pane to a group, or to a new one of its own, and selects it. */
export function addPane<Pane extends TerminalPane>(
  layout: TerminalLayout<Pane>,
  pane: Pane,
  groupId?: string
): TerminalLayout<Pane> {
  const group = layout.groups.find(({ id }) => id === groupId)
  const extended = {
    id: group?.id ?? pane.id,
    panes: [...(group?.panes ?? []), pane],
    activeId: pane.id
  }
  return selectGroup(
    {
      ...layout,
      groups: group
        ? layout.groups.map((item) => (item === group ? extended : item))
        : [...layout.groups, extended]
    },
    pane.scope.projectId,
    extended.id
  )
}

/** Removes the pane, and its group when that leaves it empty. */
export function removePane<Pane extends TerminalPane>(
  layout: TerminalLayout<Pane>,
  paneId: string
): TerminalLayout<Pane> {
  return {
    ...layout,
    groups: layout.groups.flatMap((group) => {
      const panes = group.panes.filter(({ id }) => id !== paneId)
      if (!panes.length) return []
      return [
        { ...group, panes, activeId: group.activeId === paneId ? panes[0].id : group.activeId }
      ]
    })
  }
}

export function focusPane<Pane extends TerminalPane>(
  layout: TerminalLayout<Pane>,
  paneId: string
): TerminalLayout<Pane> {
  return {
    ...layout,
    groups: layout.groups.map((group) =>
      group.panes.some(({ id }) => id === paneId) ? { ...group, activeId: paneId } : group
    )
  }
}

/** The item `step` places from the one with this id, going round at both ends. */
export function cycleFrom<Item extends { id: string }>(
  items: Item[],
  id: string | undefined,
  step: number
): Item | undefined {
  const index = items.findIndex((item) => item.id === id)
  return items[(index + step + items.length) % items.length]
}
