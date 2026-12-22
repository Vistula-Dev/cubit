import { Menu } from '@mantine/core'
import { useEffect, useRef, useState } from 'react'
import { DismissibleErrorNotice } from './GlobalNoticeStack'
import { useEditingRequest } from './workbench/useEditingRequest'
import type { TextContextMenu as ContextMenuData } from '../../../shared/editing'

interface ContextMenuState {
  data: ContextMenuData
  x: number
  y: number
}

function useTextContextMenu(): {
  menu: ContextMenuState | null
  error: string | null
  close: () => void
  execute: (index: number) => void
} {
  const [menu, setMenu] = useState<ContextMenuState | null>(null)
  const editing = useEditingRequest()
  const restoreFocus = useRef<() => boolean>(() => false)
  useEffect(
    () =>
      window.api.editing.onContextMenu((data) => {
        if (!data) {
          setMenu(null)
          return
        }
        const target = document.activeElement instanceof HTMLElement ? document.activeElement : null
        const selection = window.getSelection()
        const range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null
        const input =
          target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
            ? target
            : null
        const start = input?.selectionStart ?? null
        const end = input?.selectionEnd ?? null
        const content = input?.value ?? (target?.isContentEditable ? target.textContent : null)
        restoreFocus.current = () => {
          if (!target?.isConnected) return false
          if (
            (input && input.value !== content) ||
            (target.isContentEditable && target.textContent !== content)
          )
            return false
          target.focus({ preventScroll: true })
          if (input && start !== null && end !== null) input.setSelectionRange(start, end)
          else if (range && target.tagName !== 'WEBVIEW') {
            selection?.removeAllRanges()
            selection?.addRange(range)
          }
          return true
        }
        const zoom = Number(getComputedStyle(document.body).zoom) || 1
        setMenu({
          data,
          x: data.x / zoom,
          y: data.y / zoom
        })
      }),
    []
  )
  const execute = (index?: number): void => {
    if (!menu) return
    const restored = restoreFocus.current()
    setMenu(null)
    editing.execute({
      action: 'menu',
      menuId: menu.data.id,
      index: restored ? index : undefined
    })
  }
  return { menu, error: editing.error, close: () => execute(), execute }
}

function ContextMenuItems({
  items,
  execute
}: {
  items: ContextMenuData['items']
  execute: (index: number) => void
}): React.JSX.Element {
  return (
    <>
      {items.map((item, index) =>
        item.type === 'separator' ? (
          <Menu.Divider key={index} className="!border-foreground-secondary/20" />
        ) : (
          <Menu.Item
            key={index}
            className="!text-foreground hover:!bg-background data-[hovered]:!bg-background disabled:!text-foreground-secondary"
            disabled={!item.enabled}
            onClick={() => execute(index)}
          >
            {item.label}
          </Menu.Item>
        )
      )}
    </>
  )
}

export function TextContextMenu(): React.JSX.Element {
  const { menu, error, close, execute } = useTextContextMenu()
  if (!menu) return <DismissibleErrorNotice message={error} />
  return (
    <Menu
      opened
      closeOnItemClick={false}
      onClose={close}
      returnFocus={false}
      position="bottom-start"
      offset={0}
      transitionProps={{ duration: 0 }}
      zIndex={1000}
    >
      <Menu.Target>
        <span
          aria-hidden
          className="pointer-events-none fixed size-px"
          style={{ left: menu.x, top: menu.y }}
        />
      </Menu.Target>
      <Menu.Dropdown
        aria-label="Text editing"
        data-application-menu
        className="!border-foreground-secondary/20 !bg-background-secondary !text-foreground"
        onMouseDown={(event) => event.preventDefault()}
      >
        <ContextMenuItems items={menu.data.items} execute={execute} />
      </Menu.Dropdown>
    </Menu>
  )
}
