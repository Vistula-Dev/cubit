export interface WindowRect {
  x: number
  y: number
  width: number
  height: number
}

export const TITLE_BAR_HEIGHT = 36
export const MIN_VISIBLE_TITLE_BAR_WIDTH = 80
export const WINDOWS_CONTROLS_WIDTH = 140
export const MAC_CONTROLS_WIDTH = 80
const CONTROLS_EDGE_INSET = 8

function subtractRect(source: WindowRect, cut: WindowRect): WindowRect[] {
  const left = Math.max(source.x, cut.x)
  const right = Math.min(source.x + source.width, cut.x + cut.width)
  const top = Math.max(source.y, cut.y)
  const bottom = Math.min(source.y + source.height, cut.y + cut.height)
  if (left >= right || top >= bottom) return [source]

  const parts: WindowRect[] = []
  if (top > source.y) {
    parts.push({ x: source.x, y: source.y, width: source.width, height: top - source.y })
  }
  if (bottom < source.y + source.height) {
    parts.push({
      x: source.x,
      y: bottom,
      width: source.width,
      height: source.y + source.height - bottom
    })
  }
  if (left > source.x) {
    parts.push({ x: source.x, y: top, width: left - source.x, height: bottom - top })
  }
  if (right < source.x + source.width) {
    parts.push({
      x: right,
      y: top,
      width: source.x + source.width - right,
      height: bottom - top
    })
  }
  return parts
}

function subtractRects(sources: readonly WindowRect[], cuts: readonly WindowRect[]): WindowRect[] {
  let remaining = [...sources]
  for (const cut of cuts) {
    if (!remaining.length) break
    remaining = remaining.flatMap((part) => subtractRect(part, cut))
  }
  return remaining
}

function isRectCovered(rect: WindowRect, workAreas: readonly WindowRect[]): boolean {
  return rect.width > 0 && rect.height > 0 && subtractRects([rect], workAreas).length === 0
}

/** Width of the horizontal span of `rect` whose full height is covered by `workAreas`. */
function coveredHorizontalSpan(rect: WindowRect, workAreas: readonly WindowRect[]): number {
  if (rect.width <= 0 || rect.height <= 0) return 0
  const uncovered = subtractRects([rect], workAreas)
  if (!uncovered.length) return rect.width

  const intervals = uncovered
    .map((part) => [part.x, part.x + part.width] as const)
    .sort((first, second) => first[0] - second[0])
  let uncoveredWidth = 0
  let [start, end] = intervals[0]
  for (let index = 1; index < intervals.length; index++) {
    const [nextStart, nextEnd] = intervals[index]
    if (nextStart <= end) {
      end = Math.max(end, nextEnd)
    } else {
      uncoveredWidth += end - start
      start = nextStart
      end = nextEnd
    }
  }
  uncoveredWidth += end - start
  return Math.max(0, rect.width - uncoveredWidth)
}

function controlsRect(bounds: WindowRect, platform: NodeJS.Platform): WindowRect {
  const height = Math.min(TITLE_BAR_HEIGHT, Math.max(1, bounds.height))
  const inset = Math.min(CONTROLS_EDGE_INSET, Math.floor(bounds.width / 4))
  if (platform === 'darwin') {
    const span = Math.min(MAC_CONTROLS_WIDTH, bounds.width)
    return { x: bounds.x + inset, y: bounds.y, width: Math.max(1, span - inset), height }
  }
  const span = Math.min(WINDOWS_CONTROLS_WIDTH, bounds.width)
  return {
    x: bounds.x + bounds.width - span,
    y: bounds.y,
    width: Math.max(1, span - inset),
    height
  }
}

function draggableTitleBarRect(bounds: WindowRect, platform: NodeJS.Platform): WindowRect {
  const height = Math.min(TITLE_BAR_HEIGHT, Math.max(1, bounds.height))
  const controlsWidth = Math.min(
    platform === 'darwin' ? MAC_CONTROLS_WIDTH : WINDOWS_CONTROLS_WIDTH,
    bounds.width
  )
  const width = Math.max(0, bounds.width - controlsWidth)
  return {
    x: platform === 'darwin' ? bounds.x + controlsWidth : bounds.x,
    y: bounds.y,
    width,
    height
  }
}

export function isWindowReachable(
  bounds: WindowRect,
  workAreas: readonly WindowRect[],
  platform: NodeJS.Platform = process.platform
): boolean {
  if (!workAreas.length || bounds.width <= 0 || bounds.height <= 0) return false
  if (!isRectCovered(controlsRect(bounds, platform), workAreas)) return false
  const drag = draggableTitleBarRect(bounds, platform)
  const requiredDrag = Math.min(MIN_VISIBLE_TITLE_BAR_WIDTH, drag.width)
  return requiredDrag <= 0 || coveredHorizontalSpan(drag, workAreas) >= requiredDrag
}

function intersectionArea(first: WindowRect, second: WindowRect): number {
  const width =
    Math.min(first.x + first.width, second.x + second.width) - Math.max(first.x, second.x)
  const height =
    Math.min(first.y + first.height, second.y + second.height) - Math.max(first.y, second.y)
  return width > 0 && height > 0 ? width * height : 0
}

function squaredDistanceToRect(x: number, y: number, rect: WindowRect): number {
  const clampedX = Math.min(Math.max(x, rect.x), rect.x + rect.width)
  const clampedY = Math.min(Math.max(y, rect.y), rect.y + rect.height)
  const dx = x - clampedX
  const dy = y - clampedY
  return dx * dx + dy * dy
}

export function nearestWorkArea(
  bounds: WindowRect,
  workAreas: readonly WindowRect[]
): WindowRect | undefined {
  if (!workAreas.length) return undefined
  let best = workAreas[0]
  let bestOverlap = intersectionArea(bounds, best)
  const centerX = bounds.x + bounds.width / 2
  const centerY = bounds.y + bounds.height / 2
  let bestDistance = squaredDistanceToRect(centerX, centerY, best)
  for (let index = 1; index < workAreas.length; index++) {
    const candidate = workAreas[index]
    const overlap = intersectionArea(bounds, candidate)
    const distance = squaredDistanceToRect(centerX, centerY, candidate)
    if (overlap > bestOverlap || (overlap === bestOverlap && distance < bestDistance)) {
      best = candidate
      bestOverlap = overlap
      bestDistance = distance
    }
  }
  return best
}

export function fitBoundsToWorkArea(bounds: WindowRect, workArea: WindowRect): WindowRect {
  const width = Math.min(bounds.width, workArea.width)
  const height = Math.min(bounds.height, workArea.height)
  const maxX = workArea.x + workArea.width - width
  const maxY = workArea.y + workArea.height - height
  const x = Math.min(Math.max(bounds.x, workArea.x), maxX)
  const y = Math.min(Math.max(bounds.y, workArea.y), maxY)
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height)
  }
}

export function sameWindowRect(first: WindowRect, second: WindowRect): boolean {
  return (
    first.x === second.x &&
    first.y === second.y &&
    first.width === second.width &&
    first.height === second.height
  )
}

/**
 * Returns `bounds` unchanged when the window's title bar and controls can be reached, or moves and
 * shrinks it onto `preferredWorkArea` (or the nearest screen) when it cannot.
 */
export function ensureReachableBounds(
  bounds: WindowRect,
  workAreas: readonly WindowRect[],
  options?: {
    preferredWorkArea?: WindowRect
    platform?: NodeJS.Platform
  }
): WindowRect | undefined {
  if (!workAreas.length) return undefined
  const platform = options?.platform ?? process.platform
  if (isWindowReachable(bounds, workAreas, platform)) return bounds
  const target = options?.preferredWorkArea ?? nearestWorkArea(bounds, workAreas)
  return target ? fitBoundsToWorkArea(bounds, target) : undefined
}
