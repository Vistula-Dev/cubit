# Interaction evidence · workbench

[Review guide](../README.md) · [File map](files.md)

Line links target the development snapshot. Each entry identifies a control, event binding, visual state or data request. Follow the line for surrounding conditions and full callbacks. Shared controls and their callers can both appear.

## SettleTimer.ts

[Open source](../../../src/renderer/src/components/workbench/SettleTimer.ts)

- [L20](../../../src/renderer/src/components/workbench/SettleTimer.ts#L20) `setTimeout`
- [L21](../../../src/renderer/src/components/workbench/SettleTimer.ts#L21) `setTimeout`

## TabStripOverflow.tsx

[Open source](../../../src/renderer/src/components/workbench/TabStripOverflow.tsx)

- [L23](../../../src/renderer/src/components/workbench/TabStripOverflow.tsx#L23) `ActionIcon "Scroll tabs left"` `disabled {!edges.left}` `onClick {() => scroll(-1)}`
- [L33](../../../src/renderer/src/components/workbench/TabStripOverflow.tsx#L33) `ActionIcon "Scroll tabs right"` `disabled {!edges.right}` `onClick {() => scroll(1)}`

## UnsavedTabModal.tsx

[Open source](../../../src/renderer/src/components/workbench/UnsavedTabModal.tsx)

- [L17](../../../src/renderer/src/components/workbench/UnsavedTabModal.tsx#L17) `Button Cancel` `disabled {busy}` `onClick {tabs.resolve}`
- [L24](../../../src/renderer/src/components/workbench/UnsavedTabModal.tsx#L24) `Button Discard` `disabled {busy}` `onClick {() => { tabs.pending?.guards.forEach((guard) => guard.discard()) tabs.pending?.proceed() tabs.resolve() }}`
- [L36](../../../src/renderer/src/components/workbench/UnsavedTabModal.tsx#L36) `Button` `loading {busy}` `onClick {onSave}`
- [L83](../../../src/renderer/src/components/workbench/UnsavedTabModal.tsx#L83) `Modal "Opening floating window"` `onClose {() => undefined}` `closeOnClickOutside {false}` `closeOnEscape {false}`
- [L103](../../../src/renderer/src/components/workbench/UnsavedTabModal.tsx#L103) `FloatingWindowModal`
- [L104](../../../src/renderer/src/components/workbench/UnsavedTabModal.tsx#L104) `Modal {upload ? 'Unuploaded tracker changes' : 'Unsaved changes'}` `closeOnClickOutside {!busy}` `closeOnEscape {!busy}` `onClose {() => { if (!busy) tabs.resolve() }}`
- [L124](../../../src/renderer/src/components/workbench/UnsavedTabModal.tsx#L124) `UnsavedTabActions` `onSave {() => void save()}`

## WorkbenchEditors.tsx

[Open source](../../../src/renderer/src/components/workbench/WorkbenchEditors.tsx)

- [L79](../../../src/renderer/src/components/workbench/WorkbenchEditors.tsx#L79) `onDoubleClick: () => resize(0.5)`
- [L80](../../../src/renderer/src/components/workbench/WorkbenchEditors.tsx#L80) `onKeyDown: (event) => { const keys = horizontal ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'] if (!keys.includes(event.key))`
- [L86](../../../src/renderer/src/components/workbench/WorkbenchEditors.tsx#L86) `onPointerDown: (event) => { event.currentTarget.setPointerCapture(event.pointerId) event.preventDefault() }`
- [L90](../../../src/renderer/src/components/workbench/WorkbenchEditors.tsx#L90) `onPointerMove: (event) => { if (!event.currentTarget.hasPointerCapture(event.pointerId)) return const box = container.current?.getBoundi`
- [L109](../../../src/renderer/src/components/workbench/WorkbenchEditors.tsx#L109) `onPointerUp: (event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) commit(split.id) }`
- [L112](../../../src/renderer/src/components/workbench/WorkbenchEditors.tsx#L112) `onPointerCancel: cancel`
- [L119](../../../src/renderer/src/components/workbench/WorkbenchEditors.tsx#L119) `div "Resize editor groups"` `tabIndex {0}` `{...splitHandlers(props)}` `hover:bg-foreground-secondary/40 focus-visible:bg-foreground-secondary/40 cursor-col-resize cursor-row-resize`
- [L147](../../../src/renderer/src/components/workbench/WorkbenchEditors.tsx#L147) `div` `pointer-events-none`
- [L175](../../../src/renderer/src/components/workbench/WorkbenchEditors.tsx#L175) `window.addEventListener 'dragend'`
- [L176](../../../src/renderer/src/components/workbench/WorkbenchEditors.tsx#L176) `window.addEventListener 'drop'`
- [L202](../../../src/renderer/src/components/workbench/WorkbenchEditors.tsx#L202) `onDragOverCapture: (event) => { if (!event.dataTransfer.types.includes(workbenchDragType)) return if (isTabStrip(event)) {`
- [L214](../../../src/renderer/src/components/workbench/WorkbenchEditors.tsx#L214) `onDragLeave: (event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPlacement(null) }`
- [L217](../../../src/renderer/src/components/workbench/WorkbenchEditors.tsx#L217) `onDropCapture: (event) => { if (isTabStrip(event)) return const drag = readWorkbenchDrag(event.dataTransfer) const destinat`
- [L255](../../../src/renderer/src/components/workbench/WorkbenchEditors.tsx#L255) `ActionIcon "Drag editor group"` `draggable draggable` `onDragStart {(event) => startWorkbenchDrag(event.dataTransfer, { groupId: group.id })}` `onDragEnd {(event) => detachOutsideWindow( event, tabs, tabs.session.tabs.filter((tab) => tab.groupId === group.id).map(({ id }) => id) …`
- [L291](../../../src/renderer/src/components/workbench/WorkbenchEditors.tsx#L291) `section "Editor group"` `onPointerDown {() => tabs.setSession((current) => ({ ...current, activeGroupId: group.id }))}`
- [L400](../../../src/renderer/src/components/workbench/WorkbenchEditors.tsx#L400) `div "Workspace editors"` `{...handlers}`

## WorkbenchGroupControls.tsx

[Open source](../../../src/renderer/src/components/workbench/WorkbenchGroupControls.tsx)

- [L20](../../../src/renderer/src/components/workbench/WorkbenchGroupControls.tsx#L20) `ArrangeItem Move tab left` `disabled {index <= 0}` `onClick {() => move(siblings[index - 1]?.id)}`
- [L23](../../../src/renderer/src/components/workbench/WorkbenchGroupControls.tsx#L23) `ArrangeItem Move tab right` `disabled {index < 0 || index === siblings.length - 1}` `onClick {() => move(siblings[index + 2]?.id)}`
- [L42](../../../src/renderer/src/components/workbench/WorkbenchGroupControls.tsx#L42) `ArrangeItem` `onClick {() => tabs.lock(group.id)}`
- [L45](../../../src/renderer/src/components/workbench/WorkbenchGroupControls.tsx#L45) `ArrangeItem` `onClick {() => tabs.maximize(group.id)}`
- [L58](../../../src/renderer/src/components/workbench/WorkbenchGroupControls.tsx#L58) `ArrangeItem` `onClick {() => tabs.preset(preset)}`
- [L75](../../../src/renderer/src/components/workbench/WorkbenchGroupControls.tsx#L75) `ArrangeItem Move Group into New Window` `disabled {!ids.length}` `onClick {() => tabs.detach(ids)}`
- [L78](../../../src/renderer/src/components/workbench/WorkbenchGroupControls.tsx#L78) `ArrangeItem Copy Group into New Window` `disabled {!ids.length}` `onClick {() => tabs.detach(ids, true)}`
- [L112](../../../src/renderer/src/components/workbench/WorkbenchGroupControls.tsx#L112) `ArrangeItem Move to group` `onClick {() => move(undefined, undefined, target.id)}`
- [L132](../../../src/renderer/src/components/workbench/WorkbenchGroupControls.tsx#L132) `Menu.Target`
- [L133](../../../src/renderer/src/components/workbench/WorkbenchGroupControls.tsx#L133) `ActionIcon "Arrange tabs"` `hover:!bg-background`

## WorkbenchTabMenu.tsx

[Open source](../../../src/renderer/src/components/workbench/WorkbenchTabMenu.tsx)

- [L8](../../../src/renderer/src/components/workbench/WorkbenchTabMenu.tsx#L8) `onClick,`
- [L16](../../../src/renderer/src/components/workbench/WorkbenchTabMenu.tsx#L16) `Menu.Item` `onClick {onClick}` `disabled {disabled}` `hover:!bg-background`
- [L46](../../../src/renderer/src/components/workbench/WorkbenchTabMenu.tsx#L46) `WorkbenchMenuItem Split` `disabled {!tabId}` `onClick {() => tabId && tabs.drop({ tabId }, { groupId, side, copy: true })}`
- [L79](../../../src/renderer/src/components/workbench/WorkbenchTabMenu.tsx#L79) `WorkbenchMenuItem` `onClick {() => tabs.close(tab.id, scope)}`
- [L83](../../../src/renderer/src/components/workbench/WorkbenchTabMenu.tsx#L83) `WorkbenchMenuItem Reopen Closed Tab` `disabled {!tabs.session.closedTabs?.length}` `onClick {tabs.reopen}`
- [L100](../../../src/renderer/src/components/workbench/WorkbenchTabMenu.tsx#L100) `WorkbenchMenuItem` `onClick {() => tabs.splitInside(tab.id)}`
- [L104](../../../src/renderer/src/components/workbench/WorkbenchTabMenu.tsx#L104) `WorkbenchMenuItem Toggle Split Orientation` `onClick {() => tabs.splitInside( tab.id, tab.innerView?.direction === 'horizontal' ? 'vertical' : 'horizontal' ) }`
- [L115](../../../src/renderer/src/components/workbench/WorkbenchTabMenu.tsx#L115) `WorkbenchMenuItem` `onClick {() => tabs.maximize(tab.groupId)}`
- [L140](../../../src/renderer/src/components/workbench/WorkbenchTabMenu.tsx#L140) `Menu` `onChange {(next) => { if (!next) onChange(false) }}`
- [L150](../../../src/renderer/src/components/workbench/WorkbenchTabMenu.tsx#L150) `Menu.Target`
- [L152](../../../src/renderer/src/components/workbench/WorkbenchTabMenu.tsx#L152) `WorkbenchMenuItem` `onClick {() => tabs.pin(tab.id)}`
- [L156](../../../src/renderer/src/components/workbench/WorkbenchTabMenu.tsx#L156) `WorkbenchMenuItem Keep Open` `onClick {() => tabs.promote(tab.id)}`
- [L166](../../../src/renderer/src/components/workbench/WorkbenchTabMenu.tsx#L166) `WorkbenchMenuItem Move into New Window` `onClick {() => workspace.detach([tab.id])}`
- [L171](../../../src/renderer/src/components/workbench/WorkbenchTabMenu.tsx#L171) `WorkbenchMenuItem Copy into New Window` `onClick {() => workspace.detach([tab.id], true)}`

## WorkbenchTabPane.tsx

[Open source](../../../src/renderer/src/components/workbench/WorkbenchTabPane.tsx)

- [L130](../../../src/renderer/src/components/workbench/WorkbenchTabPane.tsx#L130) `div` `onFocusCapture {() => { if (!focused) tabs.focusView(tab.id, inner) }}` `onPointerDownCapture {() => { takeControl() if (!focused) tabs.focusView(tab.id, inner) }}` `onWheelCapture {takeControl}` `onTouchMoveCapture {takeControl}` `onKeyDownCapture {takeControl}` `onKeyUpCapture {(event) => { // Tab pressed outside the pane may have scrolled it to the field it focused. if (event.key !== 'Tab') return takeControl() …` `tabIndex {0}` `onScroll {(event) => { if (active && userControlled.current && event.target === event.currentTarget) controls.queueValue('scrollTop', event.currentTarget.scro…`

## WorkbenchTabStrip.tsx

[Open source](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx)

- [L32](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx#L32) ``ActionIcon {label ?? `Close ${title}`}`` `onClick {onClose}` `focus-visible:!opacity-100 hover:!bg-background-secondary`
- [L90](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx#L90) `onDrop`
- [L100](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx#L100) `window.addEventListener 'dragend'`
- [L101](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx#L101) `window.addEventListener 'drop'`
- [L109](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx#L109) `onDragStart: (event) => { clearHover() const tabIds = tabs.session.selectedIds?.includes(tab.id) ? tabs.session.tabs`
- [L122](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx#L122) `onDragOver: (event) => { if ( !event.dataTransfer.types.includes(dragType) || !workspace || active || hover`
- [L130](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx#L130) `setTimeout`
- [L135](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx#L135) `onDragLeave: clearHover`
- [L136](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx#L136) `onDragEnd: (event) => { clearHover() if (workspace) detachOutsideWindow(event, workspace, draggedIds.current) }`
- [L140](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx#L140) `onDrop: (event) => { clearHover() const siblings = tabs.session.tabs.filter(({ groupId }) => groupId === group.id) const index =`
- [L171](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx#L171) `}: Omit<WorkbenchTabButtonProps, 'onDrop'>): React.JSX.Element {`
- [L174](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx#L174) `button {title}` `onClick {(event) => tabs.focus( tab.id, event.shiftKey ? 'range' : event.ctrlKey || event.metaKey ? 'toggle' : 'single' ) }` `onDoubleClick {() => tabs.promote(tab.id)}` `tabIndex {active ? 0 : -1}`
- [L204](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx#L204) `WorkbenchTabMenu` `onChange {setMenuOpened}`
- [L211](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx#L211) `div` `draggable draggable` `{...dragHandlers}` `onContextMenu {(event) => { event.preventDefault() setMenuOpened(true) }}` `onAuxClick {(event) => { if (event.button === 1) { event.preventDefault() tabs.close(tab.id) } }}` `onMouseDown {(event) => { if (event.button === 1) event.preventDefault() }}` `hover:bg-foreground-secondary/10`
- [L247](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx#L247) `TabCloseButton {title}` `onClose {() => tabs.close(tab.id)}`
- [L270](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx#L270) `div` `pointer-events-none`
- [L303](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx#L303) `window.addEventListener 'dragend'`
- [L304](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx#L304) `window.addEventListener 'drop'`
- [L326](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx#L326) `onDragOver: (event) => { if (!event.dataTransfer.types.includes(dragType)) return event.preventDefault() event.stopPropagation()`
- [L353](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx#L353) `onDragLeave: (event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPreview(null) }`
- [L356](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx#L356) `onDrop: drop`
- [L357](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx#L357) `onKeyDown: (event) => { if (event.altKey && ['ArrowLeft', 'ArrowRight'].includes(event.key)) { const siblings = tabs.session.tabs.filt`
- [L415](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx#L415) `div {supporting ? 'Right sidebar tabs' : 'Workspace tabs'}` `{...handlers}`
- [L425](../../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx#L425) `WorkbenchTabButton {title(tab)}` `onDrop {drop}`

## useEditingRequest.ts

[Open source](../../../src/renderer/src/components/workbench/useEditingRequest.ts)

- [L12](../../../src/renderer/src/components/workbench/useEditingRequest.ts#L12) `window.api.editing .execute`

## useSettings.ts

[Open source](../../../src/renderer/src/components/workbench/useSettings.ts)

- [L24](../../../src/renderer/src/components/workbench/useSettings.ts#L24) `window.api.settings .request`
- [L37](../../../src/renderer/src/components/workbench/useSettings.ts#L37) `window.api.settings.onChanged`
- [L40](../../../src/renderer/src/components/workbench/useSettings.ts#L40) `window.api.settings .request action: 'state'`

## useTabDetach.ts

[Open source](../../../src/renderer/src/components/workbench/useTabDetach.ts)

- [L48](../../../src/renderer/src/components/workbench/useTabDetach.ts#L48) `window.api.workspace.open`

## useTabGuards.ts

[Open source](../../../src/renderer/src/components/workbench/useTabGuards.ts)

- [L67](../../../src/renderer/src/components/workbench/useTabGuards.ts#L67) `setTimeout`

## useTabStripOverflow.ts

[Open source](../../../src/renderer/src/components/workbench/useTabStripOverflow.ts)

- [L35](../../../src/renderer/src/components/workbench/useTabStripOverflow.ts#L35) `element.addEventListener 'scroll'`
- [L36](../../../src/renderer/src/components/workbench/useTabStripOverflow.ts#L36) `element.addEventListener 'wheel'`

## useWindowClose.ts

[Open source](../../../src/renderer/src/components/workbench/useWindowClose.ts)

- [L23](../../../src/renderer/src/components/workbench/useWindowClose.ts#L23) `window.api.workspace.onCloseRequested`
- [L32](../../../src/renderer/src/components/workbench/useWindowClose.ts#L32) `window.api.workspace.close`

## useWorkbenchCommands.ts

[Open source](../../../src/renderer/src/components/workbench/useWorkbenchCommands.ts)

- [L33](../../../src/renderer/src/components/workbench/useWorkbenchCommands.ts#L33) `workbenchCommands.subscribe`

## useWorkbenchEditing.ts

[Open source](../../../src/renderer/src/components/workbench/useWorkbenchEditing.ts)

- [L87](../../../src/renderer/src/components/workbench/useWorkbenchEditing.ts#L87) `document.addEventListener 'focusin'`
- [L88](../../../src/renderer/src/components/workbench/useWorkbenchEditing.ts#L88) `document.addEventListener 'selectionchange'`

## useWorkbenchSession.ts

[Open source](../../../src/renderer/src/components/workbench/useWorkbenchSession.ts)

- [L98](../../../src/renderer/src/components/workbench/useWorkbenchSession.ts#L98) `window.addEventListener 'pagehide'`

## useWorkbenchTabKeyboard.ts

[Open source](../../../src/renderer/src/components/workbench/useWorkbenchTabKeyboard.ts)

- [L125](../../../src/renderer/src/components/workbench/useWorkbenchTabKeyboard.ts#L125) `window.addEventListener 'keydown'`

## useWorkbenchTabs.ts

[Open source](../../../src/renderer/src/components/workbench/useWorkbenchTabs.ts)

- [L77](../../../src/renderer/src/components/workbench/useWorkbenchTabs.ts#L77) `onError: setActionError`
- [L79](../../../src/renderer/src/components/workbench/useWorkbenchTabs.ts#L79) `onError: setActionError`
