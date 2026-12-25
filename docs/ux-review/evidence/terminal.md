# Interaction evidence · terminal

[Review guide](../README.md) · [File map](files.md)

Line links target the development snapshot. Each entry identifies a control, event binding, visual state or data request. Follow the line for surrounding conditions and full callbacks. Shared controls and their callers can both appear.

## TerminalCommandsMenu.tsx

[Open source](../../../src/renderer/src/components/terminal/TerminalCommandsMenu.tsx)

- [L29](../../../src/renderer/src/components/terminal/TerminalCommandsMenu.tsx#L29) `onClick`
- [L37](../../../src/renderer/src/components/terminal/TerminalCommandsMenu.tsx#L37) `Menu.Item` `disabled {disabled}` `onClick {onClick}` `hover:!bg-background-secondary`
- [L55](../../../src/renderer/src/components/terminal/TerminalCommandsMenu.tsx#L55) `TerminalMenuItem {label.charAt(0) + label.slice(1).toLowerCase()}` `disabled {!useWorkbenchCommand(id)?.enabled}` `onClick {() => workbenchCommands.execute(id)}`
- [L67](../../../src/renderer/src/components/terminal/TerminalCommandsMenu.tsx#L67) `Menu.Target`
- [L68](../../../src/renderer/src/components/terminal/TerminalCommandsMenu.tsx#L68) `ActionIcon "Terminal commands and keyboard shortcuts"` `hover:!bg-background-secondary`
- [L82](../../../src/renderer/src/components/terminal/TerminalCommandsMenu.tsx#L82) `TerminalMenuItem {label}` `disabled {!active}` `onClick {() => { if (!active) return run(active) active.terminal.focus() }}`

## TerminalInstance.ts

[Open source](../../../src/renderer/src/components/terminal/TerminalInstance.ts)

- [L49](../../../src/renderer/src/components/terminal/TerminalInstance.ts#L49) ``hover: (_event, url) => this.onLinkHint?.(`${linkHint} ${url}`),``
- [L54](../../../src/renderer/src/components/terminal/TerminalInstance.ts#L54) `new WebLinksAddon(openLink, { hover: () => this.onLinkHint?.(linkHint), leave })`
- [L56](../../../src/renderer/src/components/terminal/TerminalInstance.ts#L56) `window.api.terminal.onEvent`
- [L68](../../../src/renderer/src/components/terminal/TerminalInstance.ts#L68) `window.api.terminal.request action: 'resize'`
- [L107](../../../src/renderer/src/components/terminal/TerminalInstance.ts#L107) `window.api.terminal.request action: 'open'`
- [L116](../../../src/renderer/src/components/terminal/TerminalInstance.ts#L116) `window.api.terminal.request action: 'close'`
- [L127](../../../src/renderer/src/components/terminal/TerminalInstance.ts#L127) `window.api.terminal.request action: 'resize'`
- [L140](../../../src/renderer/src/components/terminal/TerminalInstance.ts#L140) `window.api.terminal.request action: 'attach'`
- [L205](../../../src/renderer/src/components/terminal/TerminalInstance.ts#L205) `window.api.terminal.request action: 'clear'`
- [L246](../../../src/renderer/src/components/terminal/TerminalInstance.ts#L246) `window.api.terminal.request action: 'close'`
- [L252](../../../src/renderer/src/components/terminal/TerminalInstance.ts#L252) `window.api.terminal.request action: 'input'`

## TerminalPanel.tsx

[Open source](../../../src/renderer/src/components/terminal/TerminalPanel.tsx)

- [L31](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L31) `props: Pick<ComponentProps<typeof IconButton>, 'label' | 'icon' | 'onClick' | 'disabled'>`
- [L34](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L34) `IconButton` `hover:!bg-background-secondary`
- [L46](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L46) `onFocus`
- [L66](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L66) `Tooltip.Floating {linkHint}` `disabled {!visible || !linkHint}`
- [L72](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L72) ``div {`${instance.shell.name} terminal`}`` `onFocusCapture {onFocus}`
- [L95](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L95) `Tooltip { <> <div>Starting directory: {instance.directory || 'Starting shell...'}</div> <div>Rich integration: {integrated ? 'Available' : 'Not detected'}</div> </> }`
- [L104](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L104) `span` `tabIndex {focusable ? 0 : undefined}`
- [L128](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L128) `TerminalAction { navigation ? 'Split terminal' : terminalControlLabel('Split terminal', 'terminal.split') }` `disabled {terminals.busy || !pane}` `onClick {() => void terminals.create(true, pane?.shell.id, pane)}`
- [L136](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L136) `TerminalAction { navigation ? 'Close terminal' : terminalControlLabel('Close active terminal', 'terminal.close') }` `disabled {!pane}` `onClick {() => { if (pane) terminals.close(pane) }}`
- [L162](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L162) `div` `hover:bg-foreground-secondary/20`
- [L165](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L165) `UnstyledButton` `onClick {() => { terminals.select(group.id) terminals.focus(pane) }}`
- [L175](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L175) `span` `group-hover:flex group-focus-within:flex`
- [L197](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L197) `span` `pointer-events-none`
- [L235](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L235) `Menu` `onChange {onShellMenuChange}`
- [L236](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L236) `Menu.Target`
- [L237](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L237) `ActionIcon "Select shell for new terminal"` `disabled {terminals.busy || !terminals.shells.length}` `hover:!bg-background-secondary`
- [L249](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L249) `Menu.Item` `onClick {() => { terminals.setShellId(shell.id) void terminals.create(false, shell.id) }}` `hover:!bg-background-secondary`
- [L271](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L271) `Group "New terminal"` `hover:bg-background-secondary focus-within:bg-background-secondary`
- [L278](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L278) `TerminalAction {terminalControlLabel('New terminal', 'terminal.new')}` `disabled {terminals.busy || !terminals.shellId}` `onClick {() => void terminals.create()}`
- [L300](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L300) ``TerminalAction {terminalControlLabel( `${maximized ? 'Restore' : 'Maximize'} panel`, 'terminal.maximize' )}`` `onClick {onMaximize}`
- [L308](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L308) `TerminalAction {terminalControlLabel('Hide terminal panel', 'view.terminal')}` `onClick {onClose}`
- [L342](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L342) `TerminalPanelActions` `onClose {onClose}` `onMaximize {onMaximize}`
- [L366](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L366) `TerminalPane` `onFocus {() => { if (instance.id !== group.activeId) terminals.focus(instance) }}`
- [L392](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L392) `onSelectShell: () => setShellMenuOpen(true)`
- [L402](../../../src/renderer/src/components/terminal/TerminalPanel.tsx#L402) `TerminalToolbar` `onShellMenuChange {setShellMenuOpen}` `onClose {props.onClose}` `onMaximize {props.onMaximize}`

## useTerminalKeyboard.ts

[Open source](../../../src/renderer/src/components/terminal/useTerminalKeyboard.ts)

- [L84](../../../src/renderer/src/components/terminal/useTerminalKeyboard.ts#L84) `window.addEventListener 'keydown'`

## useTerminalShells.ts

[Open source](../../../src/renderer/src/components/terminal/useTerminalShells.ts)

- [L18](../../../src/renderer/src/components/terminal/useTerminalShells.ts#L18) `window.api.terminal .request action: 'shells'`
