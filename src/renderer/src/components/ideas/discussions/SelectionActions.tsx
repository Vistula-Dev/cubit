import { Group, Popover, Text } from '@mantine/core'
import { CopyIcon, MarkdownLogoIcon } from '@phosphor-icons/react'
import {
  useContext,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject
} from 'react'
import { IconButton } from '../../IconButton'
import { CopyMessageLink, RecordActions } from './IdeaMessageActions'
import { IdeaMessageContext } from './ideaMessageContext'
import {
  readSelectedMessages,
  selectedMarkdown,
  selectedText,
  type SelectedMessage
} from './messageSelection'

interface ShownSelection {
  messages: SelectedMessage[]
  /** Where the selection is drawn, relative to the area. */
  box: { left: number; top: number; width: number; height: number }
}

const toolbarAttribute = 'data-selection-actions'

/** The selected messages and the visible part of the selection, or null if nothing is visible. */
function readSelection(area: HTMLElement): ShownSelection | null {
  const messages = readSelectedMessages(area)
  if (!messages.length) return null
  const outer = area.getBoundingClientRect()
  const visible = (messages[0].element.closest('[role=region]') ?? area).getBoundingClientRect()
  const boxes = messages.map(({ range }) => range.getBoundingClientRect())
  const top = Math.max(visible.top, Math.min(...boxes.map((box) => box.top)))
  const bottom = Math.min(visible.bottom, Math.max(...boxes.map((box) => box.bottom)))
  const left = Math.min(...boxes.map((box) => box.left))
  const right = Math.max(...boxes.map((box) => box.right))
  if (bottom <= top) return null
  // The app can be zoomed, which scales drawn sizes but not the offsets in styles.
  const zoom = outer.width / area.offsetWidth || 1
  return {
    messages,
    box: {
      left: (left - outer.left) / zoom,
      top: (top - outer.top) / zoom,
      width: (right - left) / zoom,
      height: (bottom - top) / zoom
    }
  }
}

/** Follows the selection in an area, except while the pointer is still changing it. */
function useShownSelection(area: RefObject<HTMLElement | null>): ShownSelection | null {
  const [shown, setShown] = useState<ShownSelection | null>(null)
  useEffect(() => {
    let dragging = false
    const read = (): void => {
      if (!dragging) setShown(area.current && readSelection(area.current))
    }
    const press = (event: PointerEvent): void => {
      dragging = !(event.target as Element).closest(`[${toolbarAttribute}]`)
    }
    const release = (): void => {
      dragging = false
      read()
    }
    document.addEventListener('selectionchange', read)
    document.addEventListener('scroll', read, true)
    window.addEventListener('resize', read)
    window.addEventListener('pointerdown', press, true)
    window.addEventListener('pointerup', release, true)
    window.addEventListener('pointercancel', release, true)
    return () => {
      document.removeEventListener('selectionchange', read)
      document.removeEventListener('scroll', read, true)
      window.removeEventListener('resize', read)
      window.removeEventListener('pointerdown', press, true)
      window.removeEventListener('pointerup', release, true)
      window.removeEventListener('pointercancel', release, true)
    }
  }, [area])
  return shown
}

async function copyMarkdown(messages: SelectedMessage[]): Promise<void> {
  const parts = await Promise.all(messages.map(selectedMarkdown))
  await navigator.clipboard.writeText(parts.join('\n\n'))
}

/** Why some of the actions cannot be used on a selection, or null if all can. */
function selectionObstacle(messages: SelectedMessage[], canRecord: boolean): string | null {
  if (messages.length > 1)
    return `Select text in one message to ${canRecord ? 'record it or ' : ''}copy its link.`
  return canRecord && !messages[0].message.recordable
    ? 'Only messages of a completed Turn can be recorded.'
    : null
}

function SelectionButtons({
  messages,
  readCurrent
}: {
  messages: SelectedMessage[]
  /** Reads what is selected now, because the browser reports a changed selection with a delay. */
  readCurrent: () => SelectedMessage[]
}): React.JSX.Element {
  const record = useContext(IdeaMessageContext)?.record
  const [first] = messages
  const single = messages.length === 1
  const obstacle = selectionObstacle(messages, !!record)
  return (
    <>
      <Group gap={4} wrap="nowrap">
        {record && (
          <RecordActions
            disabled={!!obstacle}
            onRecord={(kind) => {
              const [selected, ...others] = readCurrent()
              if (!selected?.message.recordable || others.length) return
              const passage = selectedText(selected)
              // The dialog returns the focus to the message, because these buttons are gone by then.
              selected.element.focus({ preventScroll: true })
              record(kind, { source: selected.message.source, passage })
            }}
          />
        )}
        <IconButton
          label="Copy"
          icon={<CopyIcon aria-hidden />}
          onClick={() =>
            void navigator.clipboard.writeText(readCurrent().map(selectedText).join('\n\n'))
          }
        />
        <IconButton
          label="Copy as Markdown"
          icon={<MarkdownLogoIcon aria-hidden />}
          onClick={() => void copyMarkdown(readCurrent())}
        />
        <CopyMessageLink source={single ? first.message.source : undefined} />
      </Group>
      {obstacle && (
        <Text size="xs" className="!text-foreground-secondary" mt={4}>
          {obstacle}
        </Text>
      )}
    </>
  )
}

function SelectionToolbar({
  area
}: {
  area: RefObject<HTMLElement | null>
}): React.JSX.Element | null {
  const shown = useShownSelection(area)
  if (!shown) return null
  return (
    <Popover opened position="top" shadow="md" withinPortal={false} withRoles={false}>
      <Popover.Target>
        <span aria-hidden className="pointer-events-none absolute" style={shown.box} />
      </Popover.Target>
      <Popover.Dropdown
        {...{ [toolbarAttribute]: '' }}
        role="group"
        aria-label="Selected text actions"
        className="!border-foreground-secondary/20 !bg-background-secondary !p-1.5 !text-foreground"
        // Pressing a button must not clear the selection that it acts on.
        onMouseDown={(event) => event.preventDefault()}
      >
        <SelectionButtons
          messages={shown.messages}
          readCurrent={() => (area.current ? readSelectedMessages(area.current) : [])}
        />
      </Popover.Dropdown>
    </Popover>
  )
}

/** Shows what can be done with the text selected in the messages of an Idea discussion. */
export function SelectionActions({ children }: { children: ReactNode }): React.JSX.Element {
  const area = useRef<HTMLDivElement>(null)
  // Runs before the keyboard hint of a message, which would keep Escape for itself.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const toolbar = area.current?.querySelector<HTMLElement>(`[${toolbarAttribute}]`)
    if (!toolbar) return
    const inToolbar = toolbar.contains(event.target as Node)
    const selected = readSelectedMessages(area.current!)
    const focused = selected.find(({ element }) => element.contains(event.target as Node))
    if (!inToolbar && !focused) return
    if (event.key === 'Escape') {
      event.preventDefault()
      window.getSelection()?.removeAllRanges()
      ;(focused ?? selected.at(0))?.element.focus({ preventScroll: true })
    } else if (event.key === 'Tab' && !event.shiftKey && !inToolbar) {
      event.preventDefault()
      toolbar.querySelector<HTMLElement>('button:not(:disabled)')?.focus()
    }
  }
  return (
    <div ref={area} className="relative h-full" onKeyDownCapture={onKeyDown}>
      {children}
      <SelectionToolbar area={area} />
    </div>
  )
}
