import { ActionIcon, Group } from '@mantine/core'
import { CaretLeftIcon, CaretRightIcon } from '@phosphor-icons/react'
import type { RefObject } from 'react'
import type { TabScrollEdges } from './useTabStripOverflow'

export function TabStripScrollButtons({
  viewport,
  edges
}: {
  viewport: RefObject<HTMLDivElement | null>
  edges: TabScrollEdges
}): React.JSX.Element {
  if (!edges.left && !edges.right) return <></>
  const scroll = (direction: number): void => {
    const element = viewport.current
    element?.scrollBy({
      left: direction * Math.max(120, element.clientWidth * 0.75),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    })
  }
  return (
    <Group gap={0} wrap="nowrap" aria-label="Scroll panel tabs">
      <ActionIcon
        aria-label="Scroll tabs left"
        className="sidebar-button"
        variant="subtle"
        size="xs"
        disabled={!edges.left}
        onClick={() => scroll(-1)}
      >
        <CaretLeftIcon aria-hidden size={14} />
      </ActionIcon>
      <ActionIcon
        aria-label="Scroll tabs right"
        className="sidebar-button"
        variant="subtle"
        size="xs"
        disabled={!edges.right}
        onClick={() => scroll(1)}
      >
        <CaretRightIcon aria-hidden size={14} />
      </ActionIcon>
    </Group>
  )
}
