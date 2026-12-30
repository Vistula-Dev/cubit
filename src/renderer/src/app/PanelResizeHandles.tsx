import { useEffect, useRef, useState } from 'react'
import {
  minimumNavigationWidth,
  minimumSupportWidth,
  minimumTerminalHeight,
  sidebarSpace,
  type WorkbenchPanel,
  type WorkbenchPanels
} from './useWorkbenchPanels'

interface PanelDrag {
  element: HTMLDivElement
  id: number
}

function usePanelDrag(onCancel: () => void): {
  drag: PanelDrag | null
  setDrag: (drag: PanelDrag) => void
  latestRef: React.RefObject<{ x: number; y: number } | null>
  cancel: () => void
} {
  const [drag, setDrag] = useState<PanelDrag | null>(null)
  const latestRef = useRef<{ x: number; y: number } | null>(null)
  const cancel = (): void => {
    latestRef.current = null
    if (drag?.element.hasPointerCapture(drag.id)) drag.element.releasePointerCapture(drag.id)
    setDrag(null)
    onCancel()
  }
  useEffect(() => {
    if (!drag) return
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      cancel()
    }
    window.addEventListener('keydown', escape, true)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('blur', cancel)
    }
  })
  return { drag, setDrag, latestRef, cancel }
}

function ResizeHandle({
  label,
  side,
  onReset,
  onResize,
  onPreview,
  onCancel,
  onStep,
  vertical,
  value,
  style
}: {
  side: PanelResizeHandleProps['side']
  onReset: () => void
  label: string
  onResize: (x: number, y: number) => void
  onPreview: (x: number, y: number) => void
  onCancel: () => void
  onStep: (step: number) => void
  vertical: boolean
  value: number
  style: React.CSSProperties
}): React.JSX.Element {
  const { drag, setDrag, latestRef, cancel } = usePanelDrag(onCancel)
  return (
    <div
      aria-label={label}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuenow={value}
      className={`absolute z-10 touch-none hover:bg-foreground-secondary/40 focus-visible:bg-foreground-secondary/60 ${vertical ? 'w-2 cursor-col-resize' : 'h-2 cursor-row-resize'}`}
      onKeyDown={(event) => {
        const step = vertical
          ? event.key === 'ArrowRight'
            ? 16
            : event.key === 'ArrowLeft'
              ? -16
              : 0
          : event.key === 'ArrowDown'
            ? 16
            : event.key === 'ArrowUp'
              ? -16
              : 0
        if (!step) return
        event.preventDefault()
        onStep(step)
      }}
      onDoubleClick={onReset}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) return
        setDrag({ element: event.currentTarget, id: event.pointerId })
        event.currentTarget.setPointerCapture(event.pointerId)
        event.preventDefault()
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          latestRef.current = { x: event.clientX, y: event.clientY }
          onPreview(event.clientX, event.clientY)
        }
      }}
      onPointerUp={(event) => {
        if (drag?.id !== event.pointerId) return
        if (latestRef.current) onResize(latestRef.current.x, latestRef.current.y)
        cancel()
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={() => {
        if (drag) cancel()
      }}
      role="separator"
      style={style}
      tabIndex={0}
    >
      {drag && !value && (
        <span
          className="pointer-events-none absolute whitespace-nowrap rounded bg-foreground px-2 py-1 text-sm text-background"
          style={vertical ? { [side]: 12, top: '50%' } : { bottom: 12, left: '50%' }}
        >
          Release to hide
        </span>
      )}
    </div>
  )
}

interface PanelResizeHandleProps {
  side: 'left' | 'right' | 'bottom'
  panel: Pick<WorkbenchPanel, 'defaultSize' | 'open' | 'setOpen' | 'size' | 'setSize'>
  minimumSize: number
  otherWidth: number
  layout: React.RefObject<HTMLDivElement | null>
  style: React.CSSProperties
  onPreview: (side: 'left' | 'right' | 'bottom', open: boolean, size: number) => void
  onCancel: () => void
}

function PanelResizeHandle({
  side,
  panel: { defaultSize, open, setOpen, size, setSize },
  minimumSize,
  otherWidth,
  layout,
  style,
  onPreview,
  onCancel
}: PanelResizeHandleProps): React.JSX.Element {
  const dimensions = (value: number): { open: boolean; size: number } => {
    const available =
      side === 'bottom'
        ? (layout.current?.clientHeight ?? 800) - 12
        : sidebarSpace(layout.current?.clientWidth ?? 1200, otherWidth ? 2 : 1) - otherWidth
    return {
      open: value >= minimumSize / 2,
      size: Math.min(Math.max(value, minimumSize), Math.max(minimumSize, available))
    }
  }
  const distance = (x: number, y: number): number => {
    const bounds = layout.current?.getBoundingClientRect()
    return (
      (side === 'bottom'
        ? (bounds?.bottom ?? 0) - y
        : side === 'left'
          ? x - (bounds?.left ?? 0)
          : (bounds?.right ?? 0) - x) - 4
    )
  }
  const resize = (value: number): void => {
    const next = dimensions(value)
    setOpen(next.open)
    if (next.open) setSize(next.size)
  }
  return (
    <ResizeHandle
      side={side}
      onReset={() => {
        setOpen(true)
        setSize(defaultSize)
      }}
      label={side === 'bottom' ? 'Resize terminal panel' : `Resize ${side} side bar`}
      onResize={(x, y) => resize(distance(x, y))}
      onPreview={(x, y) => {
        const next = dimensions(distance(x, y))
        onPreview(side, next.open, next.size)
      }}
      onCancel={onCancel}
      onStep={(step) => {
        const change = side === 'left' ? step : -step
        if (open) resize(size + change)
        else if (change > 0) setOpen(true)
      }}
      style={{ ...style, [side]: open ? size + 2 : 2 }}
      value={open ? size : 0}
      vertical={side !== 'bottom'}
    />
  )
}

interface PanelResizeHandlesProps {
  panels: WorkbenchPanels
  layout: React.RefObject<HTMLDivElement | null>
  onPreview: PanelResizeHandleProps['onPreview']
  onCancel: () => void
}

function TerminalResizeHandle({
  panels: { navigation, support, terminal },
  layout,
  onPreview,
  onCancel
}: PanelResizeHandlesProps): React.JSX.Element {
  const setHeight = (height: number): void => {
    const maximized = height >= (layout.current?.clientHeight ?? 800) - 40
    terminal.setMaximized(maximized)
    if (!maximized) terminal.setSize(height)
  }
  return (
    <PanelResizeHandle
      layout={layout}
      onPreview={onPreview}
      onCancel={onCancel}
      minimumSize={minimumTerminalHeight}
      otherWidth={0}
      panel={{
        ...terminal,
        setSize: setHeight
      }}
      side="bottom"
      style={{
        visibility: terminal.available ? undefined : 'hidden',
        left: navigation.open ? navigation.size + 4 : 4,
        right: support.open ? support.size + 4 : 4
      }}
    />
  )
}

export function PanelResizeHandles({
  panels,
  layout,
  onPreview,
  onCancel
}: PanelResizeHandlesProps): React.JSX.Element {
  const { navigation, support } = panels
  return (
    <>
      <PanelResizeHandle
        layout={layout}
        onPreview={onPreview}
        onCancel={onCancel}
        minimumSize={minimumNavigationWidth}
        otherWidth={support.open ? support.size : 0}
        panel={navigation}
        side="left"
        style={{ top: 4, bottom: 4 }}
      />
      <PanelResizeHandle
        layout={layout}
        onPreview={onPreview}
        onCancel={onCancel}
        minimumSize={minimumSupportWidth}
        otherWidth={navigation.open ? navigation.size : 0}
        panel={support}
        side="right"
        style={{ top: 4, bottom: 4 }}
      />
      <TerminalResizeHandle
        panels={panels}
        layout={layout}
        onPreview={onPreview}
        onCancel={onCancel}
      />
    </>
  )
}
