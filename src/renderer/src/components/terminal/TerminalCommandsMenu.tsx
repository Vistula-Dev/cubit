import { ActionIcon, Menu, Text } from '@mantine/core'
import { DotsThreeIcon } from '@phosphor-icons/react'
import { workbenchCommands } from '../workbench/WorkbenchCommands'
import {
  getCommandDefinition,
  type WorkbenchCommandId
} from '../workbench/workbenchCommandDefinitions'
import { useCommandShortcut, useWorkbenchCommand } from '../workbench/useWorkbenchCommands'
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

function TerminalCommandItem({ id }: { id: WorkbenchCommandId }): React.JSX.Element {
  const { label } = getCommandDefinition(id)
  const shortcut = useCommandShortcut(id)
  const command = useWorkbenchCommand(id)
  return (
    <Menu.Item
      className="!text-foreground hover:!bg-background-secondary"
      disabled={!command?.enabled}
      onClick={() => workbenchCommands.execute(id)}
      rightSection={
        shortcut ? (
          <Text className="!text-foreground-secondary" size="xs">
            {shortcut}
          </Text>
        ) : undefined
      }
    >
      {label.charAt(0) + label.slice(1).toLowerCase()}
    </Menu.Item>
  )
}

export function TerminalCommandsMenu(): React.JSX.Element {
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
        {terminalScrollActions.map(({ id }) => (
          <TerminalCommandItem key={id} id={id} />
        ))}
        {navigationCommands.map((id) => (
          <TerminalCommandItem key={id} id={id} />
        ))}
      </Menu.Dropdown>
    </Menu>
  )
}
