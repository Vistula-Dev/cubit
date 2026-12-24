import { useEffect, useRef, useState } from 'react'
import {
  minimumNavigationWidth,
  type WorkbenchPanel,
  type WorkbenchPanels
} from './useWorkbenchPanels'

const minimumSupportWidth = 160
const minimumTerminalHeight = 120

function ResizeHandle({
  label,
  onResize,
  onPreview,
  onCancel,
  onStep,
  vertical,
  value,
  style
}: {
  label: string
  onResize: (x: number, y: number) => void
  onPreview: (x: number, y: number) => void
  onCancel: () => void
  onStep: (step: number) => void
  vertical: boolean
  value: number
  style: React.CSSProperties
}): React.JSX.Element {
  const latest = useRef<{ x: number; y: number } | null>(null)
  return (
    <div
      aria-label={label}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuenow={value}
      className={`absolute z-10 touch-none hover:bg-foreground-secondary/40 ${vertical ? 'w-2 cursor-col-resize' : 'h-2 cursor-row-resize'}`}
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
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        event.preventDefault()
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          latest.current = { x: event.clientX, y: event.clientY }
          onPreview(event.clientX, event.clientY)
        }
      }}
      onPointerUp={() => {
        if (latest.current) onResize(latest.current.x, latest.current.y)
        latest.current = null
        onCancel()
      }}
      onPointerCancel={() => {
        latest.current = null
        onCancel()
      }}
      role="separator"
      style={style}
      tabIndex={0}
    />
  )
}

interface PanelResizeHandleProps {
  side: 'left' | 'right' | 'bottom'
  panel: Pick<WorkbenchPanel, 'open' | 'setOpen' | 'size' | 'setSize'>
  minimumSize: number
  otherWidth: number
  layout: React.RefObject<HTMLDivElement | null>
  style: React.CSSProperties
  onPreview: (side: 'left' | 'right' | 'bottom', open: boolean, size: number) => void
  onCancel: () => void
}

function PanelResizeHandle({
  side,
  panel: { open, setOpen, size, setSize },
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
        ? (layout.current?.clientHeight ?? 800) - 8
        : (layout.current?.clientWidth ?? 1200) - otherWidth - 320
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
      label={side === 'bottom' ? 'Resize terminal panel' : `Resize ${side} side bar`}
      onResize={(x, y) => resize(distance(x, y))}
      onPreview={(x, y) => {
        const next = dimensions(distance(x, y))
        onPreview(side, next.open, next.size)
      }}
      onCancel={onCancel}
      onStep={(step) => {
        const change = side === 'left' ? step : -step
        resize(open ? size + change : change > 0 ? minimumSize : 0)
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
  const [layoutHeight, setLayoutHeight] = useState(800)
  useEffect(() => {
    const element = layout.current
    if (!element) return
    const observer = new ResizeObserver(() => setLayoutHeight(element.clientHeight))
    observer.observe(element)
    return () => observer.disconnect()
  }, [layout])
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
        open: terminal.open,
        setOpen: terminal.setOpen,
        size: terminal.open && terminal.maximized ? layoutHeight - 8 : terminal.size,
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
