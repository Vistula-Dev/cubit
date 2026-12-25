# Interaction evidence · sidebar

[Review guide](../README.md) · [File map](files.md)

Line links target the development snapshot. Each entry identifies a control, event binding, visual state or data request. Follow the line for surrounding conditions and full callbacks. Shared controls and their callers can both appear.

## SearchModal.tsx

[Open source](../../../src/renderer/src/components/sidebar/SearchModal.tsx)

- [L56](../../../src/renderer/src/components/sidebar/SearchModal.tsx#L56) ``IconButton {value === 'All' ? 'Search all types' : `Search ${value.toLowerCase()}s`}`` `onClick {() => onChange(value)}`
- [L78](../../../src/renderer/src/components/sidebar/SearchModal.tsx#L78) `button` `onClick {() => onOpen(result, false)}` `onDoubleClick {() => onOpen(result, true)}` `onKeyDown {(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault() if (!event.repeat) onOpen(result, event.key === 'Enter') …` `hover:bg-foreground-secondary/20 focus-visible:bg-foreground-secondary/20`
- [L168](../../../src/renderer/src/components/sidebar/SearchModal.tsx#L168) `TextInput "Search projects, work items, and conversations"` `onChange {(event) => onQueryChange(event.currentTarget.value)}`
- [L178](../../../src/renderer/src/components/sidebar/SearchModal.tsx#L178) `IconButton "Fuzzy search"` `onClick {() => onFuzzyChange(!fuzzy)}`
- [L184](../../../src/renderer/src/components/sidebar/SearchModal.tsx#L184) `SearchScopeSelector` `onChange {onScopeChange}`
- [L201](../../../src/renderer/src/components/sidebar/SearchModal.tsx#L201) `SearchResultRow` `onOpen {onOpen}`
- [L221](../../../src/renderer/src/components/sidebar/SearchModal.tsx#L221) `setTimeout action: 'search'`
- [L222](../../../src/renderer/src/components/sidebar/SearchModal.tsx#L222) `window.api.conversations .request action: 'search'`
- [L264](../../../src/renderer/src/components/sidebar/SearchModal.tsx#L264) `setTimeout`
- [L267](../../../src/renderer/src/components/sidebar/SearchModal.tsx#L267) `Modal.Root` `onClose {props.onClose}`
- [L268](../../../src/renderer/src/components/sidebar/SearchModal.tsx#L268) `Modal.Overlay`
- [L269](../../../src/renderer/src/components/sidebar/SearchModal.tsx#L269) `Modal.Content "Search"`
- [L270](../../../src/renderer/src/components/sidebar/SearchModal.tsx#L270) `Modal.Body`
- [L271](../../../src/renderer/src/components/sidebar/SearchModal.tsx#L271) `SearchControls` `onFuzzyChange {(fuzzy) => setMatching({ opened: props.opened, override: fuzzy })}` `onQueryChange {setQuery}` `onScopeChange {setScope}`
- [L279](../../../src/renderer/src/components/sidebar/SearchModal.tsx#L279) `SearchResults` `onOpen {open}`

## Sidebar.tsx

[Open source](../../../src/renderer/src/components/sidebar/Sidebar.tsx)

- [L37](../../../src/renderer/src/components/sidebar/Sidebar.tsx#L37) `TextInput "Search"` `onClick {onSearch}` `onKeyDown {(event) => { if (event.key === 'Enter' || event.key === ' ') onSearch() }}` `readOnly readOnly`
- [L52](../../../src/renderer/src/components/sidebar/Sidebar.tsx#L52) `IconButton "Create project"` `onClick {onNewProject}`
- [L75](../../../src/renderer/src/components/sidebar/Sidebar.tsx#L75) `window.addEventListener 'keydown'`
- [L98](../../../src/renderer/src/components/sidebar/Sidebar.tsx#L98) `aside "Main navigation"` `onKeyDown {moveRowFocus}`
- [L109](../../../src/renderer/src/components/sidebar/Sidebar.tsx#L109) `SidebarSearch` `onSearch {openSearch}`
- [L110](../../../src/renderer/src/components/sidebar/Sidebar.tsx#L110) `SidebarSplit "Resize Projects and Ideas"` `onChange {setIdeasSplit}`
- [L116](../../../src/renderer/src/components/sidebar/Sidebar.tsx#L116) `SidebarSplit "Resize Conversations and Projects"` `onChange {(value) => void request({ action: 'patch', patch: { 'sidebar.split': value } })}`
- [L127](../../../src/renderer/src/components/sidebar/Sidebar.tsx#L127) `SearchModal` `onClose {() => setSearchOpen(false)}`

## SidebarConversations.tsx

[Open source](../../../src/renderer/src/components/sidebar/SidebarConversations.tsx)

- [L76](../../../src/renderer/src/components/sidebar/SidebarConversations.tsx#L76) `Tooltip {label}`
- [L111](../../../src/renderer/src/components/sidebar/SidebarConversations.tsx#L111) `NavigationRow {conversation.title}` `onClick {onOpen}`
- [L131](../../../src/renderer/src/components/sidebar/SidebarConversations.tsx#L131) `Menu.Target`
- [L132](../../../src/renderer/src/components/sidebar/SidebarConversations.tsx#L132) ``ActionIcon {`Manage ${conversation.title}`}`` `group-hover:opacity-100 focus:opacity-100`
- [L142](../../../src/renderer/src/components/sidebar/SidebarConversations.tsx#L142) `Menu.Item Rename` `onClick {onRename}`
- [L145](../../../src/renderer/src/components/sidebar/SidebarConversations.tsx#L145) `Menu.Item Delete` `disabled {conversation.status === 'active' || conversation.status === 'starting'}` `onClick {onDelete}`
- [L185](../../../src/renderer/src/components/sidebar/SidebarConversations.tsx#L185) `NavigationRow {project.name}` `onClick {() => onExpand(!expanded)}` `onToggle {onExpand}`
- [L213](../../../src/renderer/src/components/sidebar/SidebarConversations.tsx#L213) `IconButton "Recent conversations"` `onClick {() => onGroup(false)}`
- [L219](../../../src/renderer/src/components/sidebar/SidebarConversations.tsx#L219) `IconButton "Grouped conversations"` `onClick {() => onGroup(true)}`
- [L263](../../../src/renderer/src/components/sidebar/SidebarConversations.tsx#L263) `ConversationRow` `onDelete {() => onDeleteConversation(conversation)}` `onOpen {(permanent) => onOpenConversation(conversation, permanent)}` `onRename {() => onRenameConversation(conversation)}`
- [L278](../../../src/renderer/src/components/sidebar/SidebarConversations.tsx#L278) `ConversationsHeader` `onGroup {(value) => void request({ action: 'patch', patch: { 'sidebar.groupByProject': value } }) }`
- [L286](../../../src/renderer/src/components/sidebar/SidebarConversations.tsx#L286) `ConversationGroup` `onExpand {(expanded) => groups.set(project.id, expanded)}`

## SidebarFooter.tsx

[Open source](../../../src/renderer/src/components/sidebar/SidebarFooter.tsx)

- [L17](../../../src/renderer/src/components/sidebar/SidebarFooter.tsx#L17) `Popover` `onChange {setOpened}`
- [L18](../../../src/renderer/src/components/sidebar/SidebarFooter.tsx#L18) `Tooltip "Usage"`
- [L19](../../../src/renderer/src/components/sidebar/SidebarFooter.tsx#L19) `Popover.Target`
- [L20](../../../src/renderer/src/components/sidebar/SidebarFooter.tsx#L20) `ActionIcon "Usage"` `onClick {() => setOpened((open) => !open)}`
- [L32](../../../src/renderer/src/components/sidebar/SidebarFooter.tsx#L32) `Popover.Dropdown`
- [L41](../../../src/renderer/src/components/sidebar/SidebarFooter.tsx#L41) `Tooltip "Inbox"`
- [L42](../../../src/renderer/src/components/sidebar/SidebarFooter.tsx#L42) `ActionIcon "Inbox"` `draggable draggable` `onDragStart {(event) => startWorkbenchDrag(event.dataTransfer, { content: { kind: 'inbox' } }) }` `onClick {() => onOpenInbox(false)}` `onDoubleClick {() => onOpenInbox(true)}` `onKeyDown {(event) => { if (event.key !== 'Enter' && event.key !== ' ') return event.preventDefault() if (!event.repeat) onOpenInbox(event.key === 'Enter'…`
- [L81](../../../src/renderer/src/components/sidebar/SidebarFooter.tsx#L81) `ActionIcon "Account (coming soon)"` `disabled disabled`

## SidebarIdeas.tsx

[Open source](../../../src/renderer/src/components/sidebar/SidebarIdeas.tsx)

- [L41](../../../src/renderer/src/components/sidebar/SidebarIdeas.tsx#L41) `NavigationRow {entry.idea.title}` `onClick {(permanent) => props.onOpenIdea(entry.idea, permanent)}`
- [L66](../../../src/renderer/src/components/sidebar/SidebarIdeas.tsx#L66) `NavigationRow {group.name}` `onClick {onToggle}` `onToggle {(next) => { if (next !== open) onToggle() }}`
- [L103](../../../src/renderer/src/components/sidebar/SidebarIdeas.tsx#L103) `IconButton "Recent Ideas"` `onClick {() => setGrouped(false)}`
- [L109](../../../src/renderer/src/components/sidebar/SidebarIdeas.tsx#L109) `IconButton "Ideas by project"` `onClick {() => setGrouped(true)}`
- [L115](../../../src/renderer/src/components/sidebar/SidebarIdeas.tsx#L115) `IconButton "New Idea"` `onClick {props.onOpenIdeas}`
- [L140](../../../src/renderer/src/components/sidebar/SidebarIdeas.tsx#L140) `IdeaGroup` `onToggle {() => setCollapsed((current) => current.includes(group.id) ? current.filter((id) => id !== group.id) …`
- [L166](../../../src/renderer/src/components/sidebar/SidebarIdeas.tsx#L166) `Button All Ideas` `onClick {props.onOpenIdeas}`

## SidebarNavigationRow.tsx

[Open source](../../../src/renderer/src/components/sidebar/SidebarNavigationRow.tsx)

- [L21](../../../src/renderer/src/components/sidebar/SidebarNavigationRow.tsx#L21) `onClick,`
- [L25](../../../src/renderer/src/components/sidebar/SidebarNavigationRow.tsx#L25) `onDragStart: (event) => { if (content) startWorkbenchDrag(event.dataTransfer, { content }) }`
- [L28](../../../src/renderer/src/components/sidebar/SidebarNavigationRow.tsx#L28) `onClick: () => onClick(false)`
- [L29](../../../src/renderer/src/components/sidebar/SidebarNavigationRow.tsx#L29) `onDoubleClick: () => onClick(true)`
- [L30](../../../src/renderer/src/components/sidebar/SidebarNavigationRow.tsx#L30) `onKeyDown: (event) => { if (event.altKey || event.ctrlKey || event.metaKey) return if (event.key === 'Enter' || event.key === ' ') {`
- [L54](../../../src/renderer/src/components/sidebar/SidebarNavigationRow.tsx#L54) `onClick,`
- [L61](../../../src/renderer/src/components/sidebar/SidebarNavigationRow.tsx#L61) `button {description ? label : undefined}` `draggable {!!content}` `{...navigationEvents({ content, onClick, onToggle, label })}`
- [L75](../../../src/renderer/src/components/sidebar/SidebarNavigationRow.tsx#L75) `Tooltip {label}`

## SidebarProjects.tsx

[Open source](../../../src/renderer/src/components/sidebar/SidebarProjects.tsx)

- [L30](../../../src/renderer/src/components/sidebar/SidebarProjects.tsx#L30) `NavigationRow {project.name}` `onClick {(permanent) => props.onOpenProject(project, permanent)}` `onToggle {onExpand}`
- [L43](../../../src/renderer/src/components/sidebar/SidebarProjects.tsx#L43) ``button {`${expanded ? 'Collapse' : 'Expand'} ${project.name}`}`` `onClick {() => onExpand(!expanded)}`
- [L65](../../../src/renderer/src/components/sidebar/SidebarProjects.tsx#L65) `ProjectRow` `onExpand {(expanded) => groups.set(project.id, expanded)}`
- [L75](../../../src/renderer/src/components/sidebar/SidebarProjects.tsx#L75) `NavigationRow {item.name}` `onClick {(permanent) => props.onOpenWorkItem(item, permanent)}`

## SidebarSplit.tsx

[Open source](../../../src/renderer/src/components/sidebar/SidebarSplit.tsx)

- [L23](../../../src/renderer/src/components/sidebar/SidebarSplit.tsx#L23) `div {label}` `onKeyDown {(event) => { if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return event.preventDefault() onChange(clampSplit(value + (event.key === 'Arro…` `onPointerDown {(event) => { onDrag(value) event.currentTarget.setPointerCapture(event.pointerId) event.preventDefault() }}` `onPointerMove {(event) => { if (!event.currentTarget.hasPointerCapture(event.pointerId) || !container.current) return const box = container.current.getBoundingClientRect() …` `onPointerUp {(event) => { if (!event.currentTarget.hasPointerCapture(event.pointerId)) return onChange(value) onDrag(null) event.currentTarget.releasePoi…` `onLostPointerCapture {() => onDrag(null)}` `onPointerCancel {() => onDrag(null)}` `tabIndex {0}` `cursor-row-resize hover:bg-foreground-secondary/20`
- [L84](../../../src/renderer/src/components/sidebar/SidebarSplit.tsx#L84) `ResizeHandle {label}` `onDrag {setDragValue}` `onChange {onChange}`
