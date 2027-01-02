import { UnstyledButton } from '@mantine/core'
import { memo, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { formatRequirementLabel } from '../../../../shared/ideas/specificationIds'
import type { SpecificationNavigation, SpecificationPart } from './SpecificationNavigation'
import type { SpecificationSection } from './specificationSections'
import { useIsReading, useIsSelected } from './useSelectedRequirement'

interface OutlineRowProps {
  part: SpecificationPart
  label: string
  nested?: boolean
  navigation: SpecificationNavigation
  /** Only one row is a Tab stop. The arrow keys reach the others. */
  tabStop: boolean
  onFocus: (part: SpecificationPart) => void
  onGo: (part: SpecificationPart) => void
}

/** Scrolls only the outline, because `scrollIntoView` would also move the document. */
function keepInView(row: HTMLElement): void {
  const list = row.closest<HTMLElement>('[data-panel-scroll]')
  if (!list) return
  const { top, bottom } = row.getBoundingClientRect()
  const visible = list.getBoundingClientRect()
  if (top < visible.top) list.scrollTop -= visible.top - top
  else if (bottom > visible.bottom) list.scrollTop += bottom - visible.bottom
}

const OutlineRow = memo(function OutlineRow({
  part,
  label,
  nested = false,
  navigation,
  tabStop,
  onFocus,
  onGo
}: OutlineRowProps): React.JSX.Element {
  const reading = useIsReading(navigation, part)
  const selected = useIsSelected(navigation, part)
  const row = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (reading && row.current) keepInView(row.current)
  }, [reading])
  return (
    <UnstyledButton
      ref={row}
      aria-current={reading ? 'location' : undefined}
      aria-description={selected ? 'Shown in the details' : undefined}
      data-outline-row
      title={label}
      tabIndex={tabStop ? 0 : -1}
      className={`!block w-full !border-l-2 !border-solid !py-1 !pr-1 !text-sm focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-foreground ${nested ? '!pl-4' : '!pl-2 !font-semibold'} ${reading ? '!border-foreground !text-foreground' : '!border-transparent !text-foreground-secondary'} ${selected ? '!bg-foreground-secondary/20' : 'hover:!bg-foreground-secondary/10'}`}
      onFocus={() => onFocus(part)}
      onClick={() => onGo(part)}
    >
      <span className="line-clamp-2 break-words">{label}</span>
    </UnstyledButton>
  )
})

function moveFocus(event: KeyboardEvent<HTMLElement>): void {
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-outline-row]')]
  const index = rows.findIndex((row) => row === event.target)
  const targets: Record<string, number> = {
    ArrowDown: Math.min(index + 1, rows.length - 1),
    ArrowUp: Math.max(index - 1, 0),
    Home: 0,
    End: rows.length - 1
  }
  const target = targets[event.key]
  if (index < 0 || target === undefined) return
  event.preventDefault()
  rows[target].focus()
}

/** The sections and requirements of the document, as one list that the arrow keys walk. */
export function SpecificationOutline({
  sections,
  navigation,
  onGo
}: {
  sections: SpecificationSection[]
  navigation: SpecificationNavigation
  onGo: (part: SpecificationPart) => void
}): React.JSX.Element {
  const rows = sections.flatMap(({ part, title, requirements }) => [
    { part, label: title, nested: false },
    ...(requirements ?? []).map((requirement) => ({
      part: requirement.id,
      label: formatRequirementLabel(requirement),
      nested: true
    }))
  ])
  const [focused, setFocused] = useState<SpecificationPart | null>(null)
  const tabStop = rows.some(({ part }) => part === focused) ? focused : rows[0]?.part
  return (
    <div onKeyDown={moveFocus}>
      {rows.map((row) => (
        <OutlineRow
          key={row.part}
          {...row}
          navigation={navigation}
          tabStop={row.part === tabStop}
          onFocus={setFocused}
          onGo={onGo}
        />
      ))}
    </div>
  )
}
