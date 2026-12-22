import { useState, type DragEvent, type DragEventHandler } from 'react'

export interface FileDrop {
  dragging: boolean
  handlers: Record<
    'onDragEnterCapture' | 'onDragLeaveCapture' | 'onDragOverCapture' | 'onDropCapture',
    DragEventHandler
  >
}

/** Accepts files dropped anywhere on an element, including on its children. */
export function useFileDrop({
  locked,
  available,
  onFiles
}: {
  locked: boolean
  available: boolean
  onFiles: (files: FileList) => void
}): FileDrop {
  // Moving between children leaves one element after entering another, so entries are counted.
  const [depth, setDepth] = useState(0)
  const forFiles =
    (handle: (event: DragEvent) => void): DragEventHandler =>
    (event) => {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      event.stopPropagation()
      handle(event)
    }
  return {
    dragging: depth > 0 && !locked,
    handlers: {
      onDragEnterCapture: forFiles(() => setDepth((current) => current + 1)),
      onDragLeaveCapture: forFiles(() => setDepth((current) => Math.max(0, current - 1))),
      onDragOverCapture: forFiles((event) => {
        event.dataTransfer.dropEffect = locked || !available ? 'none' : 'copy'
      }),
      onDropCapture: forFiles((event) => {
        setDepth(0)
        onFiles(event.dataTransfer.files)
      })
    }
  }
}
