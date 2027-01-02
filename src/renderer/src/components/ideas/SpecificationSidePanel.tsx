import { Group, Text } from '@mantine/core'
import { useRef, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { IconButton } from '../IconButton'
import type { SidePanelControls } from './useSidePanel'

/** A column beside the document that stays in view while the document scrolls. */
export function SpecificationSidePanel({
  side,
  label,
  title,
  icon,
  closeIcon,
  panel: { open, over, setOpen },
  region,
  opener,
  children
}: {
  side: 'left' | 'right'
  /** Names the region for screen readers. */
  label: string
  title: string
  icon: ReactNode
  closeIcon: ReactNode
  panel: SidePanelControls
  /** The region, for moving the focus into it. */
  region?: RefObject<HTMLDivElement | null>
  /** The control outside that moved the focus here. Escape leads back to it. */
  opener?: RefObject<HTMLElement | null>
  children: ReactNode
}): React.JSX.Element {
  const ownRegion = useRef<HTMLDivElement>(null)
  const root = region ?? ownRegion
  const covering = open && over
  const leave = (event: KeyboardEvent): void => {
    const target = opener?.current?.isConnected ? opener.current : null
    if (event.key !== 'Escape' || (!covering && !target)) return
    event.stopPropagation()
    if (covering) setOpen(false)
    ;(target ?? root.current?.querySelector('button'))?.focus()
  }
  return (
    <div
      className={`shrink-0 ${open && !over ? (side === 'left' ? 'w-56' : 'w-60') : 'w-7'}`}
      onKeyDown={leave}
    >
      <div
        ref={root}
        role={side === 'left' ? 'navigation' : 'complementary'}
        aria-label={label}
        tabIndex={-1}
        className={`outline-none focus-visible:ring-1 focus-visible:ring-foreground sticky top-0 flex max-h-[100cqh] flex-col gap-2 ${covering ? `z-10 w-60 max-w-[calc(50cqw-0.25rem)] rounded border border-foreground-secondary/40 bg-background p-2 shadow-lg ${side === 'right' ? 'float-right' : ''}` : ''}`}
      >
        <Group gap="xs" wrap="nowrap" className="shrink-0">
          <IconButton
            label={`${open ? 'Collapse' : 'Expand'} ${title.toLowerCase()}`}
            icon={open ? closeIcon : icon}
            onClick={() => setOpen(!open)}
          />
          {open && (
            <Text size="sm" fw={600} className="truncate">
              {title}
            </Text>
          )}
        </Group>
        {open && (
          <div data-panel-scroll className="min-h-0 overflow-y-auto pb-2">
            {children}
          </div>
        )}
      </div>
    </div>
  )
}
