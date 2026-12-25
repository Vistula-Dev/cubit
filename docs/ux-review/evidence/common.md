# Interaction evidence · common

[Review guide](../README.md) · [File map](files.md)

Line links target the development snapshot. Each entry identifies a control, event binding, visual state or data request. Follow the line for surrounding conditions and full callbacks. Shared controls and their callers can both appear.

## AssistantMarkdown.tsx

[Open source](../../../src/renderer/src/components/AssistantMarkdown.tsx)

- [L46](../../../src/renderer/src/components/AssistantMarkdown.tsx#L46) `setTimeout`
- [L57](../../../src/renderer/src/components/AssistantMarkdown.tsx#L57) `IconButton "Copy code"` `onClick {() => { // Markdown rendering ends every block with a newline that is not part of the code. const text = code.current?.textContent?.replace(/\n$/, '') ?? …`
- [L94](../../../src/renderer/src/components/AssistantMarkdown.tsx#L94) `SearchCitation {String(children)}` `href {href}`
- [L96](../../../src/renderer/src/components/AssistantMarkdown.tsx#L96) `a` `href {href}`

## CollapsibleCard.tsx

[Open source](../../../src/renderer/src/components/CollapsibleCard.tsx)

- [L21](../../../src/renderer/src/components/CollapsibleCard.tsx#L21) `details`
- [L22](../../../src/renderer/src/components/CollapsibleCard.tsx#L22) `summary` `cursor-pointer`

## ConfirmationModal.tsx

[Open source](../../../src/renderer/src/components/ConfirmationModal.tsx)

- [L23](../../../src/renderer/src/components/ConfirmationModal.tsx#L23) `Button` `onClick {onConfirm}` `hover:!bg-danger`
- [L30](../../../src/renderer/src/components/ConfirmationModal.tsx#L30) `Button Cancel` `onClick {onCancel}`
- [L49](../../../src/renderer/src/components/ConfirmationModal.tsx#L49) `Modal {title}` `onClose {content.onCancel}`

## DeleteConfirmationControl.tsx

[Open source](../../../src/renderer/src/components/DeleteConfirmationControl.tsx)

- [L25](../../../src/renderer/src/components/DeleteConfirmationControl.tsx#L25) `onConfirm: onDelete`
- [L26](../../../src/renderer/src/components/DeleteConfirmationControl.tsx#L26) `onCancel: () => setConfirming(false)`
- [L31](../../../src/renderer/src/components/DeleteConfirmationControl.tsx#L31) `Button` `onClick {() => setConfirming(true)}` `hover:!bg-danger`
- [L38](../../../src/renderer/src/components/DeleteConfirmationControl.tsx#L38) `ConfirmationModal {label}`

## FieldHeader.tsx

[Open source](../../../src/renderer/src/components/FieldHeader.tsx)

- [L10](../../../src/renderer/src/components/FieldHeader.tsx#L10) `}: Pick<ComponentProps<typeof IconButton>, 'label' | 'disabled' | 'onClick'> & {`
- [L14](../../../src/renderer/src/components/FieldHeader.tsx#L14) `IconButton` `hover:!bg-background-secondary hover:!text-foreground`
- [L56](../../../src/renderer/src/components/FieldHeader.tsx#L56) ``FieldAction {resetLabel ?? `Reset ${label} to default`}`` `disabled {resetDisabled}` `onClick {onReset}`

## FileViewerRow.tsx

[Open source](../../../src/renderer/src/components/FileViewerRow.tsx)

- [L60](../../../src/renderer/src/components/FileViewerRow.tsx#L60) `onClick,`
- [L66](../../../src/renderer/src/components/FileViewerRow.tsx#L66) `UnstyledButton {name}` `onClick {onClick}` `hover:!bg-foreground-secondary/20 focus-visible:outline-2 focus-visible:outline-foreground`

## GitDiff.tsx

[Open source](../../../src/renderer/src/components/GitDiff.tsx)

- [L57](../../../src/renderer/src/components/GitDiff.tsx#L57) `button` `onClick {() => setExpanded((current) => { const next = new Set(current) if (next.has(index)) next.delete(index) …` `cursor-pointer hover:text-foreground`
- [L103](../../../src/renderer/src/components/GitDiff.tsx#L103) ``details {`Git diff for ${fileName}`}`` `onToggle {(event) => setExpanded(event.currentTarget.open)}`
- [L109](../../../src/renderer/src/components/GitDiff.tsx#L109) `summary` `cursor-pointer`

## GlobalNoticeStack.tsx

[Open source](../../../src/renderer/src/components/GlobalNoticeStack.tsx)

- [L30](../../../src/renderer/src/components/GlobalNoticeStack.tsx#L30) `Group` `pointer-events-auto`
- [L47](../../../src/renderer/src/components/GlobalNoticeStack.tsx#L47) `FieldAction {dismissLabel}` `disabled {dismissDisabled}` `onClick {onDismiss}`
- [L75](../../../src/renderer/src/components/GlobalNoticeStack.tsx#L75) `GlobalNotice` `onDismiss {() => setDismissed(message)}`
- [L90](../../../src/renderer/src/components/GlobalNoticeStack.tsx#L90) `div` `pointer-events-none`

## IconButton.tsx

[Open source](../../../src/renderer/src/components/IconButton.tsx)

- [L26](../../../src/renderer/src/components/IconButton.tsx#L26) `Tooltip {label}`
- [L28](../../../src/renderer/src/components/IconButton.tsx#L28) `span` `tabIndex {props.disabled ? 0 : undefined}`
- [L30](../../../src/renderer/src/components/IconButton.tsx#L30) `ActionIcon` `href {href}`

## SearchCitation.tsx

[Open source](../../../src/renderer/src/components/SearchCitation.tsx)

- [L15](../../../src/renderer/src/components/SearchCitation.tsx#L15) `Tooltip {title}`
- [L22](../../../src/renderer/src/components/SearchCitation.tsx#L22) `a {title}` `href {href}` `hover:bg-foreground-secondary/20`
- [L32](../../../src/renderer/src/components/SearchCitation.tsx#L32) `img` `onError {() => setFailed(true)}`

## SettingSwitch.tsx

[Open source](../../../src/renderer/src/components/SettingSwitch.tsx)

- [L20](../../../src/renderer/src/components/SettingSwitch.tsx#L20) `Switch {label}` `disabled {disabled}` `onChange {(event) => onChange(event.currentTarget.checked)}`

## TextContextMenu.tsx

[Open source](../../../src/renderer/src/components/TextContextMenu.tsx)

- [L24](../../../src/renderer/src/components/TextContextMenu.tsx#L24) `window.api.editing.onContextMenu`
- [L89](../../../src/renderer/src/components/TextContextMenu.tsx#L89) `Menu.Item` `disabled {!item.enabled}` `onClick {() => execute(index)}` `hover:!bg-background`
- [L107](../../../src/renderer/src/components/TextContextMenu.tsx#L107) `Menu` `closeOnItemClick {false}` `onClose {close}`
- [L117](../../../src/renderer/src/components/TextContextMenu.tsx#L117) `Menu.Target`
- [L118](../../../src/renderer/src/components/TextContextMenu.tsx#L118) `span` `pointer-events-none`
- [L124](../../../src/renderer/src/components/TextContextMenu.tsx#L124) `Menu.Dropdown "Text editing"` `onMouseDown {(event) => event.preventDefault()}`

## controlClasses.ts

[Open source](../../../src/renderer/src/components/controlClasses.ts)

- [L4](../../../src/renderer/src/components/controlClasses.ts#L4) `'!bg-background-secondary !text-foreground hover:!bg-background disabled:!opacity-50'`

## WorkItemCreationMenu.tsx

[Open source](../../../src/renderer/src/integrations/WorkItemCreationMenu.tsx)

- [L28](../../../src/renderer/src/integrations/WorkItemCreationMenu.tsx#L28) `Menu.Target`
- [L29](../../../src/renderer/src/integrations/WorkItemCreationMenu.tsx#L29) `Tooltip "Work Item options"`
- [L43](../../../src/renderer/src/integrations/WorkItemCreationMenu.tsx#L43) `{actions.map(({ label, icon: Icon, onClick }) => (`
- [L44](../../../src/renderer/src/integrations/WorkItemCreationMenu.tsx#L44) `Menu.Item` `onClick {onClick}` `hover:!bg-foreground-secondary/20`
- [L71](../../../src/renderer/src/integrations/WorkItemCreationMenu.tsx#L71) `ClickUpImportModal` `onClose {onClose}`
- [L78](../../../src/renderer/src/integrations/WorkItemCreationMenu.tsx#L78) `IssueBrowserModal` `onClose {onClose}`
- [L95](../../../src/renderer/src/integrations/WorkItemCreationMenu.tsx#L95) `onClick: onCreate`
- [L97](../../../src/renderer/src/integrations/WorkItemCreationMenu.tsx#L97) `onClick: () => setSource('clickup')`
- [L100](../../../src/renderer/src/integrations/WorkItemCreationMenu.tsx#L100) `onClick: () => setSource('github')`
- [L106](../../../src/renderer/src/integrations/WorkItemCreationMenu.tsx#L106) `Button New Work Item` `onClick {onCreate}`
- [L111](../../../src/renderer/src/integrations/WorkItemCreationMenu.tsx#L111) `WorkItemImportModals` `onClose {() => setSource(null)}`
