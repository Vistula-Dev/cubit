import { isMac } from '../utils/platform'
import { ActionIcon, Menu, Popover, UnstyledButton } from '@mantine/core'
import { CheckIcon, ListIcon } from '@phosphor-icons/react'
import { useMediaQuery } from '@mantine/hooks'
import { useRef, useState } from 'react'
import { workbenchCommands } from '../components/workbench/WorkbenchCommands'
import {
  commandDefinitions,
  menuNames,
  type WorkbenchCommandDefinition,
  type WorkbenchMenuName
} from '../components/workbench/workbenchCommandDefinitions'
import { DismissibleErrorNotice } from '../components/GlobalNoticeStack'
import { useWorkbenchEditing } from '../components/workbench/useWorkbenchEditing'
import { useWorkbenchCommand } from '../components/workbench/useWorkbenchCommands'

const dropdownClass = '!border-foreground-secondary/20 !bg-background-secondary !text-foreground'
const itemClass =
  '!text-foreground hover:!bg-background data-[hovered]:!bg-background disabled:!text-foreground-secondary'

function CommandItem({
  definition
}: {
  definition: WorkbenchCommandDefinition
}): React.JSX.Element {
  const command = useWorkbenchCommand(definition.id)
  const keys =
    command?.shortcut ?? (isMac ? definition.macShortcut : undefined) ?? definition.shortcut
  const shortcut =
    isMac && !command?.shortcut && definition.macShortcut
      ? definition.macShortcut
      : isMac
        ? keys?.replace('Ctrl', '⌘').replace('Alt', '⌥')
        : keys
  return (
    <Menu.Item
      className={itemClass}
      disabled={!command || command.enabled === false}
      leftSection={
        command?.checked === undefined ? undefined : command.checked ? (
          <CheckIcon aria-hidden size={14} />
        ) : (
          <span className="w-3.5" />
        )
      }
      rightSection={
        shortcut ? (
          <span aria-hidden className="ml-5 text-xs text-foreground-secondary">
            {shortcut}
          </span>
        ) : undefined
      }
      onClick={() => workbenchCommands.execute(definition.id)}
    >
      {command?.label ?? definition.label}
    </Menu.Item>
  )
}

function MenuBranch({
  name,
  children
}: {
  name: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <Menu.Sub>
      <Menu.Sub.Target>
        <Menu.Sub.Item className={itemClass}>{name}</Menu.Sub.Item>
      </Menu.Sub.Target>
      <Menu.Sub.Dropdown className={dropdownClass} data-application-menu>
        {children}
      </Menu.Sub.Dropdown>
    </Menu.Sub>
  )
}

function MenuContents({ name }: { name: WorkbenchMenuName }): React.JSX.Element {
  const definitions: readonly WorkbenchCommandDefinition[] = commandDefinitions
  const sections = Map.groupBy(
    definitions.filter((entry) => entry.menu === name),
    (entry) => entry.section ?? ''
  )
  return (
    <>
      {[...sections].map(([section, entries], index) =>
        section === 'Editor Layout' ? (
          <MenuBranch key={section} name={section}>
            {entries.map((definition) => (
              <CommandItem key={definition.id} definition={definition} />
            ))}
          </MenuBranch>
        ) : (
          <div key={section}>
            {index > 0 && <Menu.Divider className="!border-foreground-secondary/20" />}
            {entries.map((definition) => (
              <CommandItem key={definition.id} definition={definition} />
            ))}
          </div>
        )
      )}
    </>
  )
}

function CompactMenus(): React.JSX.Element {
  return (
    <Menu position="bottom-start" transitionProps={{ duration: 0 }} returnFocus={false}>
      <Menu.Target>
        <ActionIcon
          aria-label="Application menu"
          className="!bg-background-secondary !text-foreground hover:!bg-background"
          variant="subtle"
        >
          <ListIcon aria-hidden size={18} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown className={dropdownClass} data-application-menu>
        {menuNames.map((name) => (
          <MenuBranch key={name} name={name}>
            <MenuContents name={name} />
          </MenuBranch>
        ))}
      </Menu.Dropdown>
    </Menu>
  )
}

interface DesktopMenuProps {
  name: WorkbenchMenuName
  opened: WorkbenchMenuName | null
  setOpened: React.Dispatch<React.SetStateAction<WorkbenchMenuName | null>>
  buttons: React.RefObject<Map<WorkbenchMenuName, HTMLButtonElement>>
  move: (name: WorkbenchMenuName, step: number) => void
}

function DesktopMenuTrigger({
  name,
  opened,
  setOpened,
  buttons,
  move
}: DesktopMenuProps): React.JSX.Element {
  const switched = useRef(false)
  // Use the positioning target without Menu.Target's second click toggle after hover switching.
  return (
    <Popover.Target popupType="menu">
      <UnstyledButton
        ref={(button) => {
          if (button) buttons.current.set(name, button)
        }}
        className="flex items-center whitespace-nowrap rounded !px-2 !py-1 !text-xs !text-foreground-secondary hover:!bg-background hover:!text-foreground focus-visible:!bg-background focus-visible:!text-foreground"
        onMouseEnter={() => {
          if (opened && opened !== name) switched.current = true
          if (opened) setOpened(name)
        }}
        onClick={(event) => {
          event.preventDefault()
          const keepOpened = switched.current
          switched.current = false
          setOpened((current) => (keepOpened ? name : current === name ? null : name))
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault()
            move(name, event.key === 'ArrowRight' ? 1 : -1)
          }
        }}
      >
        {name}
      </UnstyledButton>
    </Popover.Target>
  )
}

function DesktopMenuDropdown({ name, buttons, move }: DesktopMenuProps): React.JSX.Element {
  return (
    <Menu.Dropdown
      className={dropdownClass}
      data-application-menu
      onKeyDown={(event) => {
        const target = event.target as Element
        if (target.closest('[role="menu"]') !== event.currentTarget) return
        if (event.key === 'ArrowRight' && target.closest('[aria-haspopup="menu"]')) return
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault()
          move(name, event.key === 'ArrowRight' ? 1 : -1)
        }
        if (event.key === 'Escape') buttons.current.get(name)?.focus()
      }}
    >
      <MenuContents name={name} />
    </Menu.Dropdown>
  )
}

function DesktopMenu(props: DesktopMenuProps): React.JSX.Element {
  const { name, opened, setOpened } = props
  return (
    <Menu
      opened={opened === name}
      onChange={(next) => setOpened((current) => (next ? name : current === name ? null : current))}
      position="bottom-start"
      transitionProps={{ duration: 0 }}
      returnFocus={false}
    >
      <DesktopMenuTrigger {...props} />
      <DesktopMenuDropdown {...props} />
    </Menu>
  )
}

function DesktopMenus(): React.JSX.Element {
  const [opened, setOpened] = useState<WorkbenchMenuName | null>(null)
  const buttons = useRef(new Map<WorkbenchMenuName, HTMLButtonElement>())
  const move = (name: WorkbenchMenuName, step: number): void => {
    const next = menuNames[(menuNames.indexOf(name) + step + menuNames.length) % menuNames.length]
    buttons.current.get(next)?.focus()
    if (opened) setOpened(next)
  }
  return (
    <>
      {menuNames.map((name) => (
        <DesktopMenu
          key={name}
          name={name}
          opened={opened}
          setOpened={setOpened}
          buttons={buttons}
          move={move}
        />
      ))}
    </>
  )
}

export function TopMenus(): React.JSX.Element {
  const wide = useMediaQuery('(min-width: 1200px)')
  const editingError = useWorkbenchEditing()
  return (
    <nav
      aria-label="Application menus"
      data-application-menu
      className="flex items-center [app-region:no-drag]"
    >
      {wide ? <DesktopMenus /> : <CompactMenus />}
      <DismissibleErrorNotice message={editingError} />
    </nav>
  )
}
