import type {
  SplitSide,
  WorkbenchGroup,
  TabLayout,
  WorkbenchSplit
} from '../../models/workbenchTabs'

export interface WorkbenchBounds {
  left: number
  top: number
  width: number
  height: number
}

export interface WorkbenchRegion {
  node: WorkbenchGroup | WorkbenchSplit
  bounds: WorkbenchBounds
}

export function workbenchRegions(
  layout: TabLayout,
  bounds: WorkbenchBounds = { left: 0, top: 0, width: 100, height: 100 }
): WorkbenchRegion[] {
  if (layout.kind === 'group') return [{ node: layout, bounds }]
  const horizontal = layout.direction === 'horizontal'
  const first = {
    ...bounds,
    width: horizontal ? bounds.width * layout.ratio : bounds.width,
    height: horizontal ? bounds.height : bounds.height * layout.ratio
  }
  const second = {
    left: horizontal ? bounds.left + first.width : bounds.left,
    top: horizontal ? bounds.top : bounds.top + first.height,
    width: horizontal ? bounds.width - first.width : bounds.width,
    height: horizontal ? bounds.height : bounds.height - first.height
  }
  return [
    { node: layout, bounds },
    ...workbenchRegions(layout.first, first),
    ...workbenchRegions(layout.second, second)
  ]
}

export function splitSide(x: number, y: number): SplitSide | undefined {
  if (x > 0.1 && x < 0.9 && y > 0.1 && y < 0.9) return undefined
  if (x < 1 / 3) return 'left'
  if (x > 2 / 3) return 'right'
  return y < 0.5 ? 'top' : 'bottom'
}
