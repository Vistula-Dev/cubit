import { useRef, useState, type ReactNode, type RefObject } from 'react'

interface ResizeHandleProps {
  label: string
  value: number
  container: RefObject<HTMLDivElement | null>
  onDrag: (value: number | null) => void
  onChange: (value: number) => void
}

function clampSplit(value: number): number {
  return Math.max(15, Math.min(85, value))
}

function ResizeHandle({
  label,
  value,
  container,
  onDrag,
  onChange
}: ResizeHandleProps): React.JSX.Element {
  return (
    <div
      aria-label={label}
      aria-orientation="horizontal"
      aria-valuemin={15}
      aria-valuemax={85}
      aria-valuenow={value}
      className="touch-none cursor-row-resize border-t border-foreground-secondary/20 hover:bg-foreground-secondary/20"
      onKeyDown={(event) => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
        event.preventDefault()
        onChange(clampSplit(value + (event.key === 'ArrowDown' ? 5 : -5)))
      }}
      onPointerDown={(event) => {
        onDrag(value)
        event.currentTarget.setPointerCapture(event.pointerId)
        event.preventDefault()
      }}
      onPointerMove={(event) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId) || !container.current) return
        const box = container.current.getBoundingClientRect()
        onDrag(clampSplit(Math.round(((event.clientY - box.top) / box.height) * 100)))
      }}
      onPointerUp={(event) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
        onChange(value)
        onDrag(null)
        event.currentTarget.releasePointerCapture(event.pointerId)
      }}
      onLostPointerCapture={() => onDrag(null)}
      onPointerCancel={() => onDrag(null)}
      role="separator"
      tabIndex={0}
    />
  )
}

interface SidebarSplitProps {
  label: string
  value: number
  onChange: (value: number) => void
  children: [ReactNode, ReactNode]
  className?: string
}

export default function SidebarSplit({
  label,
  value,
  onChange,
  children,
  className = ''
}: SidebarSplitProps): React.JSX.Element {
  const container = useRef<HTMLDivElement>(null)
  const [dragValue, setDragValue] = useState<number | null>(null)
  const split = dragValue ?? value
  return (
    <div
      className={`grid min-h-0 min-w-0 flex-1 grid-cols-1 ${className}`}
      ref={container}
      style={{ gridTemplateRows: `minmax(0, ${split}fr) 6px minmax(0, ${100 - split}fr)` }}
    >
      {children[0]}
      <ResizeHandle
        label={label}
        value={split}
        container={container}
        onDrag={setDragValue}
        onChange={onChange}
      />
      {children[1]}
    </div>
  )
}
