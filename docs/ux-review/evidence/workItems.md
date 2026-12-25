# Interaction evidence · workItems

[Review guide](../README.md) · [File map](files.md)

Line links target the development snapshot. Each entry identifies a control, event binding, visual state or data request. Follow the line for surrounding conditions and full callbacks. Shared controls and their callers can both appear.

## CreateWorkItemModal.tsx

[Open source](../../../src/renderer/src/components/workItems/CreateWorkItemModal.tsx)

- [L32](../../../src/renderer/src/components/workItems/CreateWorkItemModal.tsx#L32) `Select "Project"` `onChange {(id) => { if (id) onChange(id) }}` `hover:!bg-background-secondary`
- [L158](../../../src/renderer/src/components/workItems/CreateWorkItemModal.tsx#L158) `WorkItemFormFields` `onAssistanceModeChange {(enabled) => { creator.setAssistanceMode(enabled) if (enabled) creator.setStatus('draft') }}` `onDescriptionChange {creator.setDescription}` `onNameChange {(name) => { creator.setName(name) creator.setNameError(undefined) }}`
- [L168](../../../src/renderer/src/components/workItems/CreateWorkItemModal.tsx#L168) `WorkItemStatusPicker` `disabled {creator.assistanceMode}` `onChange {creator.setStatus}`
- [L187](../../../src/renderer/src/components/workItems/CreateWorkItemModal.tsx#L187) `Modal "New Work Item"` `onClose {creator.close}` `hover:!bg-foreground-secondary/20`
- [L205](../../../src/renderer/src/components/workItems/CreateWorkItemModal.tsx#L205) `form` `onSubmit {creator.createWorkItem}`
- [L207](../../../src/renderer/src/components/workItems/CreateWorkItemModal.tsx#L207) `ProjectPicker` `onChange {creator.setSelectedProjectId}`
- [L213](../../../src/renderer/src/components/workItems/CreateWorkItemModal.tsx#L213) `Button Create Work Item` `disabled { !creator.name.trim() || !props.projects.some(({ id }) => id === creator.selectedProjectId) }` `hover:!bg-foreground-secondary`

## KanbanBoard.tsx

[Open source](../../../src/renderer/src/components/workItems/KanbanBoard.tsx)

- [L108](../../../src/renderer/src/components/workItems/KanbanBoard.tsx#L108) `Card` `{...listeners}` `onClick {() => { if (!pointerDownAt.current || Date.now() - pointerDownAt.current < 300) { onOpenWorkItem(workItem) } pointerDownAt.current = undef…` `onDoubleClick {() => onOpenWorkItem(workItem, true)}` `onKeyDown {(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault() if (!event.repeat) onOpenWorkItem(workItem, event.key === '…` `onPointerDown {(event) => { pointerDownAt.current = Date.now() listeners?.onPointerDown?.(event) }}` `cursor-grabbing cursor-pointer`
- [L182](../../../src/renderer/src/components/workItems/KanbanBoard.tsx#L182) ``ActionIcon {`Collapse ${column.name} column`}`` `onClick {onToggle}` `group-hover:opacity-100 focus-visible:opacity-100`
- [L211](../../../src/renderer/src/components/workItems/KanbanBoard.tsx#L211) ``UnstyledButton {`Expand ${column.name} column`}`` `onClick {onToggle}`
- [L224](../../../src/renderer/src/components/workItems/KanbanBoard.tsx#L224) `ColumnHeader` `onToggle {onToggle}`
- [L232](../../../src/renderer/src/components/workItems/KanbanBoard.tsx#L232) `KanbanCard` `onOpenWorkItem {onOpenWorkItem}`
- [L336](../../../src/renderer/src/components/workItems/KanbanBoard.tsx#L336) `window.setTimeout`
- [L375](../../../src/renderer/src/components/workItems/KanbanBoard.tsx#L375) `KanbanColumn` `onToggle {() => setCollapsed((current) => current.includes(column.id) ? current.filter((id) => id !== column.id) : […` `onOpenWorkItem {onOpenWorkItem}`
- [L403](../../../src/renderer/src/components/workItems/KanbanBoard.tsx#L403) `DndContext` `onDragCancel {drag.resetDrag}` `onDragEnd {drag.handleDragEnd}` `onDragOver {drag.handleDragOver}` `onDragStart {drag.handleDragStart}`
- [L411](../../../src/renderer/src/components/workItems/KanbanBoard.tsx#L411) `KanbanColumns` `onOpenWorkItem {(workItem, permanent) => { if (drag.draggedWorkItemIdRef.current !== workItem.id) onOpenWorkItem(workItem, permanent) }}`
- [L419](../../../src/renderer/src/components/workItems/KanbanBoard.tsx#L419) `Card` `cursor-grabbing`

## WorkItemAssistanceToggle.tsx

[Open source](../../../src/renderer/src/components/workItems/WorkItemAssistanceToggle.tsx)

- [L15](../../../src/renderer/src/components/workItems/WorkItemAssistanceToggle.tsx#L15) `Switch "Assistance mode"` `disabled {disabled}` `onChange {(event) => onChange(event.currentTarget.checked)}`

## WorkItemContentFields.tsx

[Open source](../../../src/renderer/src/components/workItems/WorkItemContentFields.tsx)

- [L38](../../../src/renderer/src/components/workItems/WorkItemContentFields.tsx#L38) `a {ideaName}` `href "#"` `onClick {(event) => { event.preventDefault() onOpenIdea(workItem.sourceSpecification!.ideaId) }}` `hover:underline`
- [L64](../../../src/renderer/src/components/workItems/WorkItemContentFields.tsx#L64) `div` `onBlur {(event) => { if (!event.currentTarget.contains(event.relatedTarget)) onSave?.() }}`
- [L69](../../../src/renderer/src/components/workItems/WorkItemContentFields.tsx#L69) `RichTextEditor` `onDescriptionChange {editor.setDescription}`
- [L99](../../../src/renderer/src/components/workItems/WorkItemContentFields.tsx#L99) `WorkItemNameInput` `onChange {editor.setName}` `onBlur {onSave}`
- [L100](../../../src/renderer/src/components/workItems/WorkItemContentFields.tsx#L100) `WorkItemStatus` `onOpenIdea {onOpenIdea}`
- [L102](../../../src/renderer/src/components/workItems/WorkItemContentFields.tsx#L102) `WorkItemDescriptionField` `onSave {onSave}`

## WorkItemConversations.tsx

[Open source](../../../src/renderer/src/components/workItems/WorkItemConversations.tsx)

- [L32](../../../src/renderer/src/components/workItems/WorkItemConversations.tsx#L32) ``Button {`Open ${label.toLowerCase()} conversation`}`` `onClick {() => onOpenConversation(id)}` `hover:!bg-background-secondary`

## WorkItemFormFields.tsx

[Open source](../../../src/renderer/src/components/workItems/WorkItemFormFields.tsx)

- [L32](../../../src/renderer/src/components/workItems/WorkItemFormFields.tsx#L32) `WorkItemNameInput` `onChange {onNameChange}`
- [L34](../../../src/renderer/src/components/workItems/WorkItemFormFields.tsx#L34) `RichTextEditor "Describe the work item"` `onDescriptionChange {onDescriptionChange}`
- [L42](../../../src/renderer/src/components/workItems/WorkItemFormFields.tsx#L42) `WorkItemAssistanceToggle` `disabled {assistanceModeDisabled}` `onChange {onAssistanceModeChange}`

## WorkItemNameInput.tsx

[Open source](../../../src/renderer/src/components/workItems/WorkItemNameInput.tsx)

- [L18](../../../src/renderer/src/components/workItems/WorkItemNameInput.tsx#L18) `Textarea "Name"` `onChange {(event) => onChange(event.currentTarget.value)}`

## WorkItemStage.tsx

[Open source](../../../src/renderer/src/components/workItems/WorkItemStage.tsx)

- [L9](../../../src/renderer/src/components/workItems/WorkItemStage.tsx#L9) `Tooltip {lifecycle}`

## WorkItemStatusPicker.tsx

[Open source](../../../src/renderer/src/components/workItems/WorkItemStatusPicker.tsx)

- [L34](../../../src/renderer/src/components/workItems/WorkItemStatusPicker.tsx#L34) `Menu.Target`
- [L35](../../../src/renderer/src/components/workItems/WorkItemStatusPicker.tsx#L35) `UnstyledButton "Starting status"` `disabled {disabled}`
- [L47](../../../src/renderer/src/components/workItems/WorkItemStatusPicker.tsx#L47) `Menu.Item` `onClick {() => onChange(status)}` `hover:!bg-background-secondary`

## WorkItemTimeline.tsx

[Open source](../../../src/renderer/src/components/workItems/WorkItemTimeline.tsx)

- [L29](../../../src/renderer/src/components/workItems/WorkItemTimeline.tsx#L29) `details`
- [L30](../../../src/renderer/src/components/workItems/WorkItemTimeline.tsx#L30) ``summary {`Event details for ${type.label}`}`` `cursor-pointer`
- [L74](../../../src/renderer/src/components/workItems/WorkItemTimeline.tsx#L74) `Select "Minimum event level"` `onChange {(value) => { if (value) onChange(value as TimelineEntryLevel) }}`
- [L105](../../../src/renderer/src/components/workItems/WorkItemTimeline.tsx#L105) `TimelineLevelSelect` `onChange {setMinimumLevel}`
