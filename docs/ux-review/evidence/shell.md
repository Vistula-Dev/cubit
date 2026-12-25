# Interaction evidence · shell

[Review guide](../README.md) · [File map](files.md)

Line links target the development snapshot. Each entry identifies a control, event binding, visual state or data request. Follow the line for surrounding conditions and full callbacks. Shared controls and their callers can both appear.

## App.tsx

[Open source](../../../src/renderer/src/App.tsx)

- [L58](../../../src/renderer/src/App.tsx#L58) `onOpenWorkItem: ({ id }) => tabs.open({ kind: 'workItem', entityId: id }, true)`
- [L70](../../../src/renderer/src/App.tsx#L70) `WorkbenchNavigation` `onNewProject {onNewProject}`
- [L80](../../../src/renderer/src/App.tsx#L80) `WorkbenchTabContent` `onIdeaSections {registerIdeaSections}`
- [L135](../../../src/renderer/src/App.tsx#L135) `TabLayout` `onNewProject {openNewProject}`
- [L141](../../../src/renderer/src/App.tsx#L141) `NewProjectModal` `onClose {() => setNewProjectOpen(false)}` `onCreateProject {projects.createProject}`
- [L146](../../../src/renderer/src/App.tsx#L146) `UnsavedTabModal`

## PanelResizeHandles.tsx

[Open source](../../../src/renderer/src/app/PanelResizeHandles.tsx)

- [L32](../../../src/renderer/src/app/PanelResizeHandles.tsx#L32) `div {label}` `onKeyDown {(event) => { const step = vertical ? event.key === 'ArrowRight' ? 16 : event.key === 'ArrowLeft' ? -16 …` `onPointerDown {(event) => { event.currentTarget.setPointerCapture(event.pointerId) event.preventDefault() }}` `onPointerMove {(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) { latest.current = { x: event.clientX, y: event.clientY } onPreview(even…` `onPointerUp {() => { if (latest.current) onResize(latest.current.x, latest.current.y) latest.current = null onCancel() }}` `onPointerCancel {() => { latest.current = null onCancel() }}` `tabIndex {0}` `hover:bg-foreground-secondary/40 cursor-col-resize cursor-row-resize`
- [L126](../../../src/renderer/src/app/PanelResizeHandles.tsx#L126) ``ResizeHandle {side === 'bottom' ? 'Resize terminal panel' : `Resize ${side} side bar`}`` `onResize {(x, y) => resize(distance(x, y))}` `onPreview {(x, y) => { const next = dimensions(distance(x, y)) onPreview(side, next.open, next.size) }}` `onCancel {onCancel}` `onStep {(step) => { const change = side === 'left' ? step : -step resize(open ? size + change : change > 0 ? minimumSize : 0) }}`
- [L172](../../../src/renderer/src/app/PanelResizeHandles.tsx#L172) `PanelResizeHandle` `onPreview {onPreview}` `onCancel {onCancel}`
- [L203](../../../src/renderer/src/app/PanelResizeHandles.tsx#L203) `PanelResizeHandle` `onPreview {onPreview}` `onCancel {onCancel}`
- [L213](../../../src/renderer/src/app/PanelResizeHandles.tsx#L213) `PanelResizeHandle` `onPreview {onPreview}` `onCancel {onCancel}`
- [L223](../../../src/renderer/src/app/PanelResizeHandles.tsx#L223) `TerminalResizeHandle` `onPreview {onPreview}` `onCancel {onCancel}`

## SupportingPanelTabs.tsx

[Open source](../../../src/renderer/src/app/SupportingPanelTabs.tsx)

- [L26](../../../src/renderer/src/app/SupportingPanelTabs.tsx#L26) `Menu.Target`
- [L37](../../../src/renderer/src/app/SupportingPanelTabs.tsx#L37) `Menu.Item` `disabled {!!section.disabledReason}` `onClick {() => onAdd(section)}` `hover:!bg-background`
- [L78](../../../src/renderer/src/app/SupportingPanelTabs.tsx#L78) `AddPanelMenu` `onAdd {onAdd}`

## TitleBar.tsx

[Open source](../../../src/renderer/src/app/TitleBar.tsx)

- [L12](../../../src/renderer/src/app/TitleBar.tsx#L12) `}: Pick<ComponentProps<typeof IconButton>, 'label' | 'icon' | 'onClick' | 'disabled'> & {`
- [L16](../../../src/renderer/src/app/TitleBar.tsx#L16) `IconButton` `hover:!bg-background`
- [L31](../../../src/renderer/src/app/TitleBar.tsx#L31) ``PanelToggle {`${navigation.open ? 'Hide' : 'Show'} left side bar (${isMac ? '⌘B' : 'Ctrl+B'})`}`` `onClick {navigation.toggle}`
- [L37](../../../src/renderer/src/app/TitleBar.tsx#L37) ``PanelToggle {`${support.open ? 'Hide' : 'Show'} right side bar (${isMac ? '⌥⌘B' : 'Ctrl+Alt+B'})`}`` `onClick {support.toggle}`
- [L43](../../../src/renderer/src/app/TitleBar.tsx#L43) ``PanelToggle {`${terminal.open ? 'Hide' : 'Show'} terminal panel (Ctrl+\`)`}`` `disabled {!terminal.available}` `onClick {terminal.toggle}`
- [L71](../../../src/renderer/src/app/TitleBar.tsx#L71) ``div {`Workspace: ${context}`}`` `hover:text-foreground`

## TopMenus.tsx

[Open source](../../../src/renderer/src/app/TopMenus.tsx)

- [L19](../../../src/renderer/src/app/TopMenus.tsx#L19) `'!text-foreground hover:!bg-background data-[hovered]:!bg-background disabled:!text-foreground-secondary'`
- [L30](../../../src/renderer/src/app/TopMenus.tsx#L30) `Menu.Item` `disabled {!command || command.enabled === false}` `onClick {() => workbenchCommands.execute(definition.id)}`
- [L104](../../../src/renderer/src/app/TopMenus.tsx#L104) `Menu.Target`
- [L105](../../../src/renderer/src/app/TopMenus.tsx#L105) `ActionIcon "Application menu"` `hover:!bg-background`
- [L142](../../../src/renderer/src/app/TopMenus.tsx#L142) `Popover.Target`
- [L143](../../../src/renderer/src/app/TopMenus.tsx#L143) `UnstyledButton` `onMouseEnter {() => { if (opened && opened !== name) switched.current = true if (opened) setOpened(name) }}` `onClick {(event) => { event.preventDefault() const keepOpened = switched.current switched.current = false setOpened((current) => (keepOpened …` `onKeyDown {(event) => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault() move(name, event.key === 'ArrowRight' ? …` `hover:!bg-background hover:!text-foreground focus-visible:!bg-background focus-visible:!text-foreground`
- [L173](../../../src/renderer/src/app/TopMenus.tsx#L173) `Menu.Dropdown` `onKeyDown {(event) => { const target = event.target as Element if (target.closest('[role="menu"]') !== event.currentTarget) return if (event.key === 'ArrowRight…`
- [L195](../../../src/renderer/src/app/TopMenus.tsx#L195) `Menu` `onChange {(next) => setOpened((current) => (next ? name : current === name ? null : current))}`

## WorkbenchLayout.tsx

[Open source](../../../src/renderer/src/app/WorkbenchLayout.tsx)

- [L44](../../../src/renderer/src/app/WorkbenchLayout.tsx#L44) `window.addEventListener 'keydown'`
- [L104](../../../src/renderer/src/app/WorkbenchLayout.tsx#L104) `TerminalBootstrap` `onStart {start}`
- [L107](../../../src/renderer/src/app/WorkbenchLayout.tsx#L107) `TerminalPanel` `onClose {close}` `onOpen {() => setOpen(true)}` `onMaximize {() => setMaximized(!maximized)}`
- [L193](../../../src/renderer/src/app/WorkbenchLayout.tsx#L193) `PanelResizeHandles` `onPreview {(side, open, size) => setPreview({ side, open, size })}` `onCancel {() => setPreview(null)}`

## WorkbenchNavigation.tsx

[Open source](../../../src/renderer/src/app/WorkbenchNavigation.tsx)

- [L31](../../../src/renderer/src/app/WorkbenchNavigation.tsx#L31) `Sidebar` `onNewProject {onNewProject}` `onOpenIdeas {() => tabs.open({ kind: 'ideas', entityId: 'all' }, true)}` `onOpenIdea {({ id }, permanent) => tabs.open({ kind: 'idea', entityId: id }, permanent)}` `onOpenConversation {({ id, projectId }, permanent) => tabs.open({ kind: 'conversation', entityId: id, projectId }, permanent) }` `onOpenInbox {(permanent) => tabs.open({ kind: 'inbox' }, permanent)}` `onOpenProject {({ id }, permanent) => tabs.open({ kind: 'project', entityId: id }, permanent) }` `onOpenWorkItem {({ id }, permanent) => tabs.open({ kind: 'workItem', entityId: id }, permanent) }` `onDeleteConversation {setDeleting}` `onRenameConversation {({ id }) => setRenamingId(id)}`
- [L61](../../../src/renderer/src/app/WorkbenchNavigation.tsx#L61) `RenameConversationModal` `onClose {() => setRenamingId(null)}` `onRename {rename}`
- [L69](../../../src/renderer/src/app/WorkbenchNavigation.tsx#L69) `ConfirmationModal "Delete Conversation"` `onConfirm {() => { setDeleting(null) void remove(deleting) }}` `onCancel {() => setDeleting(null)}`

## WorkbenchTabContent.tsx

[Open source](../../../src/renderer/src/app/WorkbenchTabContent.tsx)

- [L76](../../../src/renderer/src/app/WorkbenchTabContent.tsx#L76) `IdeaView` `onCreateProject {projects.createProject}` `onOpenWorkItem {(entityId) => openFrom(props, { kind: 'workItem', entityId }, true)}` `onSections {registerSections}`
- [L101](../../../src/renderer/src/app/WorkbenchTabContent.tsx#L101) `ConversationView` `onConversationChange {onSelectionChange}` `onOpenWorkItem {(entityId) => { if (projects.workItems.some(({ id }) => id === entityId)) openFrom(props, { kind: 'workItem', entityId }, false) }}`
- [L117](../../../src/renderer/src/app/WorkbenchTabContent.tsx#L117) `KanbanView` `onCreateWorkItem {createWorkItem}` `onMoveWorkItem {moveWorkItem}` `onEditProject {() => openFrom(props, { kind: 'projectEditor', entityId: project.id }, false)}` `onOpenWorkItem {({ id }: WorkItem, permanent) => openFrom(props, { kind: 'workItem', entityId: id }, permanent) }`
- [L135](../../../src/renderer/src/app/WorkbenchTabContent.tsx#L135) `ProjectEditorView` `onBack {(permanent) => openFrom(props, { kind: 'project', entityId: project.id }, permanent)}` `onDelete {() => deleteProject(project)}` `onEdit {(draft) => editProject(project, draft)}`
- [L150](../../../src/renderer/src/app/WorkbenchTabContent.tsx#L150) `WorkItemView` `onClose {(permanent) => openFrom(props, { kind: 'project', entityId: projectId }, permanent)}` `onDelete {() => void projects.deleteWorkItem(workItem)}` `onEdit {(draft) => projects.editWorkItem(workItem, draft)}` `onOpenIdea {(entityId) => openFrom(props, { kind: 'idea', entityId }, true)}` `onOpenConversation {(entityId) => openFrom(props, { kind: 'conversation', entityId, projectId }, false) }`
- [L184](../../../src/renderer/src/app/WorkbenchTabContent.tsx#L184) `IdeasView` `onOpen {(entityId) => openFrom(props, { kind: 'idea', entityId }, true)}`
- [L192](../../../src/renderer/src/app/WorkbenchTabContent.tsx#L192) `IdeaTab` `onSections {onIdeaSections}`

## useSupportingTabs.tsx

[Open source](../../../src/renderer/src/app/useSupportingTabs.tsx)

- [L119](../../../src/renderer/src/app/useSupportingTabs.tsx#L119) `SupportingPanelTabs` `onAdd {(section) => update((state) => openTab(state, { kind: 'supporting', entityId: section.id }, idFor(section.id), { permanent: true …`

## useWorkbenchPanels.ts

[Open source](../../../src/renderer/src/app/useWorkbenchPanels.ts)

- [L42](../../../src/renderer/src/app/useWorkbenchPanels.ts#L42) `const onKeyDown = (event: KeyboardEvent): void => {`
- [L49](../../../src/renderer/src/app/useWorkbenchPanels.ts#L49) `window.addEventListener 'keydown'`
- [L50](../../../src/renderer/src/app/useWorkbenchPanels.ts#L50) `return () => window.removeEventListener('keydown', onKeyDown)`

## workbenchSupportingSections.tsx

[Open source](../../../src/renderer/src/app/workbenchSupportingSections.tsx)

- [L62](../../../src/renderer/src/app/workbenchSupportingSections.tsx#L62) `ConversationTaskContext` `onOpenWorkItem {onOpenWorkItem}`

## main.css

[Open source](../../../src/renderer/src/assets/main.css)

- [L36](../../../src/renderer/src/assets/main.css#L36) `animation: streaming-token-fade 180ms ease-out both;`
- [L89](../../../src/renderer/src/assets/main.css#L89) `.create-work-item-modal textarea:focus {`
- [L97](../../../src/renderer/src/assets/main.css#L97) `.create-work-item-modal .work-item-description-editor:focus-within {`
- [L113](../../../src/renderer/src/assets/main.css#L113) `.provider-settings .mantine-Input-input:focus {`
- [L117](../../../src/renderer/src/assets/main.css#L117) `.provider-settings .mantine-Input-input:disabled {`
- [L121](../../../src/renderer/src/assets/main.css#L121) `.sidebar-button:hover,`
- [L122](../../../src/renderer/src/assets/main.css#L122) `.sidebar-button:focus-visible {`
- [L131](../../../src/renderer/src/assets/main.css#L131) `.sidebar-button[aria-current='page']:hover,`
- [L132](../../../src/renderer/src/assets/main.css#L132) `.sidebar-button[aria-pressed='true']:hover {`
- [L136](../../../src/renderer/src/assets/main.css#L136) `.sidebar-button:disabled,`
- [L358](../../../src/renderer/src/assets/main.css#L358) `.work-item-inline-description:focus-within .work-item-description-controls {`

## main.tsx

[Open source](../../../src/renderer/src/main.tsx)

- [L67](../../../src/renderer/src/main.tsx#L67) `Profiler` `onRender {recordReactCommit}`

## performanceTelemetry.ts

[Open source](../../../src/renderer/src/utils/performanceTelemetry.ts)

- [L69](../../../src/renderer/src/utils/performanceTelemetry.ts#L69) `window.api.performance.request action: 'reportRenderer'`
- [L141](../../../src/renderer/src/utils/performanceTelemetry.ts#L141) `window.addEventListener 'cubit:perf-flush'`
- [L144](../../../src/renderer/src/utils/performanceTelemetry.ts#L144) `window.addEventListener 'pagehide'`
- [L147](../../../src/renderer/src/utils/performanceTelemetry.ts#L147) `window.setInterval`

## useStreamingText.ts

[Open source](../../../src/renderer/src/utils/useStreamingText.ts)

- [L54](../../../src/renderer/src/utils/useStreamingText.ts#L54) `window.api.conversations .request action: 'read'`
- [L77](../../../src/renderer/src/utils/useStreamingText.ts#L77) `window.api.conversations.onStream`

## watchQuery.ts

[Open source](../../../src/renderer/src/utils/watchQuery.ts)

- [L29](../../../src/renderer/src/utils/watchQuery.ts#L29) `setInterval`
- [L30](../../../src/renderer/src/utils/watchQuery.ts#L30) `document.addEventListener 'visibilitychange'`

## ConversationView.tsx

[Open source](../../../src/renderer/src/views/ConversationView.tsx)

- [L127](../../../src/renderer/src/views/ConversationView.tsx#L127) `TurnView` `onPermission {onPermission}` `onOpenDiff {openDiff}` `onOpenAttachment {conversation?.turns.includes(turn) ? openAttachment : undefined}` `onSaveFinding {onSaveFinding}`
- [L206](../../../src/renderer/src/views/ConversationView.tsx#L206) `ConversationHeader` `onOpenWorkItem {onOpenWorkItem}`
- [L215](../../../src/renderer/src/views/ConversationView.tsx#L215) `ConversationTurns` `onSaveFinding {onSaveFinding}` `onPermission {controller.respondToPermission}`
- [L237](../../../src/renderer/src/views/ConversationView.tsx#L237) `ConversationStageActions` `onError {controller.reportError}` `onRestartMethod {() => void controller.restartMethod()}`
- [L249](../../../src/renderer/src/views/ConversationView.tsx#L249) `ConversationComposer` `disabled {disabled || !!conversation?.sourceIdeaId || (!project && !advisory)}` `onTarget {controller.selectTarget}` `onError {controller.reportError}` `onSend {send}` `onStop {controller.stop}` `onPreviewAttachment {(attachment) => show({ title: attachment.name, content: <AttachmentPreview key={crypto.randomUUID()} attachment={attachment} /> …`

## IdeaView.tsx

[Open source](../../../src/renderer/src/views/IdeaView.tsx)

- [L99](../../../src/renderer/src/views/IdeaView.tsx#L99) `Menu.Item {discussionName(id, idea, conversations)}` `onClick {() => onSelect(id)}` `hover:!bg-foreground-secondary/10`
- [L118](../../../src/renderer/src/views/IdeaView.tsx#L118) `Menu.Target`
- [L119](../../../src/renderer/src/views/IdeaView.tsx#L119) `Button "Select discussion"` `hover:!bg-background-secondary`
- [L135](../../../src/renderer/src/views/IdeaView.tsx#L135) `Menu.Item Start research chat` `disabled {props.idea.archived}` `onClick {props.onResearch}` `hover:!bg-foreground-secondary/20`
- [L163](../../../src/renderer/src/views/IdeaView.tsx#L163) `IconButton "Idea overview"` `onClick {onOverview}`
- [L168](../../../src/renderer/src/views/IdeaView.tsx#L168) `IconButton "Edit Idea"` `disabled {idea.archived}` `onClick {() => onDialog('edit')}`
- [L174](../../../src/renderer/src/views/IdeaView.tsx#L174) `IconButton {idea.archived ? 'Reopen Idea' : 'Archive Idea'}` `onClick {() => void state.request({ action: 'archive', ideaId: idea.id, archived: !idea.archived }) }`
- [L209](../../../src/renderer/src/views/IdeaView.tsx#L209) `ConversationView` `disabled {props.idea.archived}` `onConversationChange {() => {}}` `onOpenWorkItem {() => {}}` `onSaveFinding {props.onFinding}`
- [L218](../../../src/renderer/src/views/IdeaView.tsx#L218) `IdeaSpecificationActions` `onOpen {props.onSpecification}`
- [L250](../../../src/renderer/src/views/IdeaView.tsx#L250) `Button Back to discussion` `onClick {onDiscussion}` `hover:!bg-foreground-secondary/20`
- [L353](../../../src/renderer/src/views/IdeaView.tsx#L353) `window.api.conversations.request action: 'send'`
- [L389](../../../src/renderer/src/views/IdeaView.tsx#L389) `onResearch: (question) => void startResearch(question)`
- [L390](../../../src/renderer/src/views/IdeaView.tsx#L390) `onDecisions: () => showPanel('idea-decisions', 'Decisions')`
- [L391](../../../src/renderer/src/views/IdeaView.tsx#L391) `onClose: () => setDialog(null)`
- [L392](../../../src/renderer/src/views/IdeaView.tsx#L392) `onOverview: () => showPanel('idea-overview', 'Overview')`
- [L404](../../../src/renderer/src/views/IdeaView.tsx#L404) `IdeaHeader` `onDialog {onDialog}` `onOverview {workspace.onOverview}`
- [L412](../../../src/renderer/src/views/IdeaView.tsx#L412) `IdeaEditor` `onDiscussion {() => workspace.setMode('discussion')}`
- [L425](../../../src/renderer/src/views/IdeaView.tsx#L425) `Discussion` `onSelect {workspace.onSelect}` `onFinding {workspace.onFinding}` `onResearch {() => workspace.onResearch()}`
- [L435](../../../src/renderer/src/views/IdeaView.tsx#L435) `IdeaOverview` `onCreateProject {props.onCreateProject}` `onResearchQuestion {workspace.onResearch}`
- [L447](../../../src/renderer/src/views/IdeaView.tsx#L447) `IdeaDialogs` `onFindingSaved {workspace.onDecisions}` `onClose {workspace.onClose}`

## IdeasView.tsx

[Open source](../../../src/renderer/src/views/IdeasView.tsx)

- [L32](../../../src/renderer/src/views/IdeasView.tsx#L32) `UnstyledButton {idea.title}` `onClick {() => onOpen(idea.id)}` `hover:!bg-background-secondary focus-visible:outline-foreground`
- [L58](../../../src/renderer/src/views/IdeasView.tsx#L58) `IdeaEntry` `onOpen {onOpen}`
- [L75](../../../src/renderer/src/views/IdeasView.tsx#L75) `Button Archived Ideas` `onClick {() => setOpened(true)}`
- [L82](../../../src/renderer/src/views/IdeasView.tsx#L82) `Modal "Archived ideas"` `onClose {() => setOpened(false)}`
- [L94](../../../src/renderer/src/views/IdeasView.tsx#L94) `IdeaList "Archived ideas"` `onOpen {(id) => { setOpened(false) onOpen(id) }}`
- [L114](../../../src/renderer/src/views/IdeasView.tsx#L114) `IdeaForm` `onSaved {onOpen}`
- [L117](../../../src/renderer/src/views/IdeasView.tsx#L117) `IdeaList "Your Ideas"` `onOpen {onOpen}`
- [L123](../../../src/renderer/src/views/IdeasView.tsx#L123) `ArchivedIdeas` `onOpen {onOpen}`

## KanbanView.tsx

[Open source](../../../src/renderer/src/views/KanbanView.tsx)

- [L45](../../../src/renderer/src/views/KanbanView.tsx#L45) `Button` `onClick {() => setExpanded((current) => !current)}` `hover:!bg-background-secondary`
- [L67](../../../src/renderer/src/views/KanbanView.tsx#L67) `ActionIcon "Edit project"` `onClick {onEdit}`
- [L91](../../../src/renderer/src/views/KanbanView.tsx#L91) `WorkItemCreationMenu` `onCreate {onCreate}`
- [L116](../../../src/renderer/src/views/KanbanView.tsx#L116) `ProjectHeader` `onEdit {onEditProject}`
- [L118](../../../src/renderer/src/views/KanbanView.tsx#L118) `KanbanActions` `onCreate {() => setCreatingWorkItem(true)}`
- [L119](../../../src/renderer/src/views/KanbanView.tsx#L119) `KanbanBoard` `onMoveWorkItem {onMoveWorkItem}` `onOpenWorkItem {onOpenWorkItem}`
- [L125](../../../src/renderer/src/views/KanbanView.tsx#L125) `CreateWorkItemModal` `onClose {() => setCreatingWorkItem(false)}` `onCreate {onCreateWorkItem}`

## ProjectEditorView.tsx

[Open source](../../../src/renderer/src/views/ProjectEditorView.tsx)

- [L38](../../../src/renderer/src/views/ProjectEditorView.tsx#L38) `Stack` `onBlur {(event) => { if (!event.currentTarget.contains(event.relatedTarget)) void editor.save() }}`
- [L53](../../../src/renderer/src/views/ProjectEditorView.tsx#L53) `WorkItemNameInput "Project name"` `onChange {(name) => editor.update({ name })}` `onBlur {() => void editor.save()}`
- [L60](../../../src/renderer/src/views/ProjectEditorView.tsx#L60) `ProjectColorInput` `onChange {(color) => { editor.update({ color }) void editor.save() }}`
- [L75](../../../src/renderer/src/views/ProjectEditorView.tsx#L75) `FieldHeader "Commit message instructions"` `onReset {() => { editor.update({ commitInstructions: '' }) void editor.save() }}`
- [L85](../../../src/renderer/src/views/ProjectEditorView.tsx#L85) `Textarea "Commit message instructions"` `onChange {(event) => editor.update({ commitInstructions: event.currentTarget.value })}`
- [L110](../../../src/renderer/src/views/ProjectEditorView.tsx#L110) `RichTextEditor` `onDescriptionChange {(description) => editor.update({ description })}`
- [L126](../../../src/renderer/src/views/ProjectEditorView.tsx#L126) `ProjectStandardsInput` `onChange {(standardsFiles) => { editor.update({ standardsFiles }) void editor.save() }}`
- [L134](../../../src/renderer/src/views/ProjectEditorView.tsx#L134) `ProjectChecksInput` `onChange {(checks) => { editor.update({ checks }) void editor.save() }}`
- [L156](../../../src/renderer/src/views/ProjectEditorView.tsx#L156) `UnstyledButton` `onClick {() => onBack(false)}` `onDoubleClick {() => onBack(true)}` `onKeyDown {(event) => { if (event.key === 'Enter') { event.preventDefault() onBack(true) } }}` `hover:underline`
- [L185](../../../src/renderer/src/views/ProjectEditorView.tsx#L185) `DeleteConfirmationControl "Delete Project"` `onDelete {onDelete}`

## WorkItemView.tsx

[Open source](../../../src/renderer/src/views/WorkItemView.tsx)

- [L102](../../../src/renderer/src/views/WorkItemView.tsx#L102) `WorkItemAssistanceToggle` `disabled {workItem.lifecycleState !== 'draft'}` `onChange {(assistanceMode) => { editor.setAssistanceMode(assistanceMode) void editor.save() }}`
- [L123](../../../src/renderer/src/views/WorkItemView.tsx#L123) `WorkItemContentFields` `onOpenIdea {onOpenIdea}` `onSave {() => void editor.save()}`
- [L158](../../../src/renderer/src/views/WorkItemView.tsx#L158) `Button Start planning` `disabled {controls.opening}` `onClick {() => void controls.openConversation()}`
- [L169](../../../src/renderer/src/views/WorkItemView.tsx#L169) `DeleteConfirmationControl "Delete Work Item"` `onDelete {onDelete}`
- [L185](../../../src/renderer/src/views/WorkItemView.tsx#L185) `UnstyledButton` `onClick {() => onClose(false)}` `onDoubleClick {() => onClose(true)}` `onKeyDown {(event) => { if (event.key === 'Enter') { event.preventDefault() onClose(true) } }}` `hover:underline`
- [L209](../../../src/renderer/src/views/WorkItemView.tsx#L209) `StartPlanningModal` `onClose {controls.closeModal}` `onStarted {controls.started}`
- [L231](../../../src/renderer/src/views/WorkItemView.tsx#L231) `WorkItemProjectLink` `onClose {onClose}`
- [L232](../../../src/renderer/src/views/WorkItemView.tsx#L232) `WorkItemPlanningModal`
- [L233](../../../src/renderer/src/views/WorkItemView.tsx#L233) `WorkItemDetailsFields` `onOpenIdea {onOpenIdea}`
- [L245](../../../src/renderer/src/views/WorkItemView.tsx#L245) `WorkItemConversations` `onOpenConversation {(id) => void controls.openConversation(id)}`
- [L250](../../../src/renderer/src/views/WorkItemView.tsx#L250) `WorkItemActions` `onDelete {onDelete}`
