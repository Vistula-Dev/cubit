import { ActionIcon, Stack } from '@mantine/core'
import { ArrowDownIcon } from '@phosphor-icons/react'
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { savedFlag } from '../../utils/savedValues'
import { TabContext, useTabActive, useTabValue } from '../workbench/tabContext'

const savedScrollSchema = z.number().nullable()

/** Follows new messages until the user scrolls away from them. */
export function ConversationScrollArea({
  children,
  followKey
}: {
  children: React.ReactNode
  followKey?: string
}): React.JSX.Element {
  const scroll = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const active = useTabActive()
  const tab = useContext(TabContext)
  const savedScroll = savedScrollSchema.safeParse(tab?.getLatestValue('conversation-scroll'))
  const scrollPosition = useRef(savedScroll.success ? savedScroll.data : null)
  const [awayFromBottom, setAwayFromBottom] = useTabValue(
    'conversation-away-from-bottom',
    savedFlag,
    false
  )
  const restored = useRef(false)
  useLayoutEffect(() => {
    if (
      !active ||
      !scroll.current ||
      restored.current ||
      scrollPosition.current === null ||
      !followKey
    )
      return
    scroll.current.scrollTop = scrollPosition.current
    restored.current = true
  }, [active, followKey])
  useLayoutEffect(() => {
    if (active && scroll.current && !awayFromBottom)
      scroll.current.scrollTop = scroll.current.scrollHeight
  }, [active, awayFromBottom, followKey])
  const [measured, setMeasured] = useState(false)
  const loaded = !!followKey
  // Off-screen turns may skip rendering only once the browser has remembered their real heights.
  useEffect(() => {
    if (!active || !loaded) return
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setMeasured(true))
    })
    return () => cancelAnimationFrame(frame)
  }, [active, loaded])
  useEffect(() => {
    if (!active || !scroll.current || !content.current) return
    const viewport = scroll.current
    const observer = new ResizeObserver(() => {
      if (!awayFromBottom) viewport.scrollTop = viewport.scrollHeight
    })
    observer.observe(viewport)
    observer.observe(content.current)
    return () => observer.disconnect()
  }, [active, awayFromBottom])
  return (
    <div className="relative min-h-0 flex-1">
      <Stack
        aria-label="Conversation messages"
        className="h-full overflow-y-auto pr-1.5"
        onScroll={(event) => {
          const node = event.currentTarget
          if (!active) return
          scrollPosition.current = node.scrollTop
          tab?.queueValue('conversation-scroll', node.scrollTop)
          setAwayFromBottom(node.scrollHeight - node.scrollTop - node.clientHeight > 48)
        }}
        ref={scroll}
        role="region"
      >
        <Stack className={`shrink-0 ${measured ? 'measured-turns' : ''}`} ref={content}>
          {children}
        </Stack>
      </Stack>
      {awayFromBottom && (
        <ActionIcon
          aria-label="Scroll to latest message"
          className="absolute bottom-8 left-1/2 -translate-x-1/2 !bg-background-secondary !text-foreground-secondary hover:!bg-background-secondary/80"
          onClick={() =>
            scroll.current?.scrollTo({ top: scroll.current.scrollHeight, behavior: 'smooth' })
          }
          radius="xl"
          size="lg"
          variant="subtle"
        >
          <ArrowDownIcon aria-hidden size={18} />
        </ActionIcon>
      )}
    </div>
  )
}
