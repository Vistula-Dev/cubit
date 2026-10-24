import { Tooltip } from '@mantine/core'
import type { TabContent } from '../models/workspaceTabs'
import { startWorkspaceDrag } from '../models/workspaceDrag'

interface NavigationRowProps {
  children?: React.ReactNode
  content?: TabContent
  depth?: number
  end?: React.ReactNode
  expanded?: boolean
  label: string
  onClick: (permanent?: boolean) => void
  onToggle?: (open: boolean) => void
  selected?: boolean
  trailing?: React.ReactNode
  description?: string
}

function navigationEvents({
  content,
  onClick,
  onToggle
}: NavigationRowProps): React.ButtonHTMLAttributes<HTMLButtonElement> {
  return {
    onDragStart: (event) => {
      if (content) startWorkspaceDrag(event.dataTransfer, { content })
    },
    onClick: () => onClick(false),
    onDoubleClick: () => onClick(true),
    onKeyDown: (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        event.stopPropagation()
        if (!event.repeat) onClick(event.key === 'Enter')
        return
      }
      if (!onToggle || (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft')) return
      event.preventDefault()
      event.stopPropagation()
      onToggle(event.key === 'ArrowRight')
    }
  }
}

export default function NavigationRow({
  children,
  content,
  depth = 0,
  description,
  end,
  expanded,
  label,
  onClick,
  onToggle,
  selected = false,
  trailing
}: NavigationRowProps): React.JSX.Element {
  return (
    <div className="group flex min-w-0 items-center rounded-sm">
      <button
        aria-current={selected ? 'page' : undefined}
        aria-label={description ? label : undefined}
        aria-description={description}
        aria-expanded={expanded}
        className={`sidebar-button flex min-w-0 flex-1 items-center gap-1.5 rounded-sm py-1 pr-1 text-left text-xs ${selected ? 'ring-1 ring-inset ring-foreground-secondary' : ''}`}
        data-sidebar-row
        draggable={!!content}
        {...navigationEvents({ content, onClick, onToggle, label })}
        style={{ paddingLeft: 8 + depth * 14 }}
        type="button"
      >
        {children}
        <span className="min-w-0 flex-1">
          <Tooltip label={label} openDelay={500}>
            <span className="block truncate">{label}</span>
          </Tooltip>
          {description && (
            <span aria-hidden className="block truncate text-[10px] text-foreground-secondary">
              {description}
            </span>
          )}
        </span>
        {end && <span className="ml-auto flex shrink-0 items-center gap-1">{end}</span>}
      </button>
      {trailing}
    </div>
  )
}
