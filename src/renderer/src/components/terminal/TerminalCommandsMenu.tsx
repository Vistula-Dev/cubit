import { ActionIcon, Menu, Text } from '@mantine/core'
import { DotsThreeIcon } from '@phosphor-icons/react'
import { workbenchCommands } from '../workbench/WorkbenchCommands'
import {
  getCommandDefinition,
  type WorkbenchCommandId
} from '../workbench/workbenchCommandDefinitions'
import { useWorkbenchCommand } from '../workbench/useWorkbenchCommands'
import type { TerminalInstance } from './TerminalInstance'
import { terminalScrollActions } from './terminalScrollActions'

const editingCommands: WorkbenchCommandId[] = [
  'terminal.copy',
  'terminal.paste',
  'terminal.selectAll',
  'terminal.clear'
]
const navigationCommands: WorkbenchCommandId[] = [
  'terminal.previous',
  'terminal.next',
  'terminal.previousPane',
  'terminal.nextPane'
]

function TerminalMenuItem({
  label,
  shortcut,
  disabled,
  onClick
}: {
  label: string
  shortcut?: string
  disabled: boolean
  onClick: () => void
}): React.JSX.Element {
  return (
    <Menu.Item
      className="!text-foreground hover:!bg-background-secondary"
      disabled={disabled}
      onClick={onClick}
      rightSection={
        <Text className="!text-foreground-secondary" size="xs">
          {shortcut}
        </Text>
      }
    >
      {label}
    </Menu.Item>
  )
}

function TerminalCommandItem({ id }: { id: WorkbenchCommandId }): React.JSX.Element {
  const { label, shortcut } = getCommandDefinition(id)
  return (
    <TerminalMenuItem
      label={label.charAt(0) + label.slice(1).toLowerCase()}
      shortcut={shortcut}
      disabled={!useWorkbenchCommand(id)?.enabled}
      onClick={() => workbenchCommands.execute(id)}
    />
  )
}

export function TerminalCommandsMenu({ active }: { active?: TerminalInstance }): React.JSX.Element {
  return (
    // Every item focuses a terminal, and returning focus to the button would take it away again.
    <Menu position="bottom-end" returnFocus={false}>
      <Menu.Target>
        <ActionIcon
          size="sm"
          aria-label="Terminal commands and keyboard shortcuts"
          className="!text-foreground hover:!bg-background-secondary"
          variant="subtle"
        >
          <DotsThreeIcon size={18} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown className="!border-foreground-secondary !bg-background !text-foreground">
        {editingCommands.map((id) => (
          <TerminalCommandItem key={id} id={id} />
        ))}
        {terminalScrollActions.map(({ label, shortcut, run }) => (
          <TerminalMenuItem
            key={label}
            label={label}
            shortcut={shortcut}
            disabled={!active}
            onClick={() => {
              if (!active) return
              run(active)
              active.terminal.focus()
            }}
          />
        ))}
        {navigationCommands.map((id) => (
          <TerminalCommandItem key={id} id={id} />
        ))}
      </Menu.Dropdown>
    </Menu>
  )
}
