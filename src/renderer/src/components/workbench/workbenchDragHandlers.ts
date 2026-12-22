import type { WorkbenchTabs } from './useWorkbenchTabs'

export function detachOutsideWindow(
  event: React.DragEvent<HTMLElement>,
  tabs: Pick<WorkbenchTabs, 'detach'>,
  ids: string[]
): void {
  if (event.dataTransfer.dropEffect !== 'none') return
  if (
    event.clientX >= 0 &&
    event.clientY >= 0 &&
    event.clientX < window.innerWidth &&
    event.clientY < window.innerHeight
  )
    return
  tabs.detach(ids, event.ctrlKey, { x: event.screenX, y: event.screenY })
}
