# Interaction evidence · taskSources

[Review guide](../README.md) · [File map](files.md)

Line links target the development snapshot. Each entry identifies a control, event binding, visual state or data request. Follow the line for surrounding conditions and full callbacks. Shared controls and their callers can both appear.

## AssigneePicker.tsx

[Open source](../../../src/renderer/src/integrations/taskSources/AssigneePicker.tsx)

- [L37](../../../src/renderer/src/integrations/taskSources/AssigneePicker.tsx#L37) `Checkbox {name}` `onChange {() => onChange( selected.includes(id) ? selected.filter((value) => value !== id) : multiple ? [...selected, id] …`
- [L65](../../../src/renderer/src/integrations/taskSources/AssigneePicker.tsx#L65) `TextInput "Search assignees"` `autoFocus autoFocus` `onChange {(event) => setSearch(event.currentTarget.value)}`
- [L92](../../../src/renderer/src/integrations/taskSources/AssigneePicker.tsx#L92) `Button Assign me` `disabled {!members.some(({ id }) => id === accountId) || selected.includes(accountId)}` `onClick {() => onChange(multiple ? [...selected, accountId] : [accountId])}`
- [L99](../../../src/renderer/src/integrations/taskSources/AssigneePicker.tsx#L99) `IconButton "Clear assignees"` `disabled {!selected.length}` `onClick {() => onChange([])}`
- [L119](../../../src/renderer/src/integrations/taskSources/AssigneePicker.tsx#L119) `Popover.Target`
- [L120](../../../src/renderer/src/integrations/taskSources/AssigneePicker.tsx#L120) `Input "Assignees"` `disabled {props.disabled}` `onClick {() => { if (opened) { setOpened(false) } else setOpened(true) }}`
- [L146](../../../src/renderer/src/integrations/taskSources/AssigneePicker.tsx#L146) `Popover` `onChange {setOpened}` `onClose {() => { setOpened(false) }}`
- [L158](../../../src/renderer/src/integrations/taskSources/AssigneePicker.tsx#L158) `Popover.Dropdown`

## ListSyncFields.tsx

[Open source](../../../src/renderer/src/integrations/taskSources/ListSyncFields.tsx)

- [L50](../../../src/renderer/src/integrations/taskSources/ListSyncFields.tsx#L50) `Select "No automatic update"` `disabled {disabled}` `onChange {(status) => { const mappings = { ...list.mappings } if (status) mappings[event] = status else delete mappings[event] onChange({ ...l…`
- [L100](../../../src/renderer/src/integrations/taskSources/ListSyncFields.tsx#L100) `StatusMappingRow` `onChange {setDraft}` `disabled {props.busy}`
- [L109](../../../src/renderer/src/integrations/taskSources/ListSyncFields.tsx#L109) `Button Save` `disabled {props.busy || !props.snapshot.account || !changed}` `onClick {() => void saveList(draft, props)}`

## PendingChanges.tsx

[Open source](../../../src/renderer/src/integrations/taskSources/PendingChanges.tsx)

- [L75](../../../src/renderer/src/integrations/taskSources/PendingChanges.tsx#L75) `Button Retry approved edit` `disabled {controls.busy || pending.state === 'conflict'}` `onClick {() => void controls.run({ action: 'retryEdit', workItemId: item.id })}`
- [L82](../../../src/renderer/src/integrations/taskSources/PendingChanges.tsx#L82) `Button Discard approved edit` `disabled {controls.busy}` `onClick {() => void controls.run({ action: 'discardEdit', workItemId: item.id })}`
- [L193](../../../src/renderer/src/integrations/taskSources/PendingChanges.tsx#L193) `setInterval`

## ProjectPublication.tsx

[Open source](../../../src/renderer/src/integrations/taskSources/ProjectPublication.tsx)

- [L72](../../../src/renderer/src/integrations/taskSources/ProjectPublication.tsx#L72) `Modal {title}` `onClose {() => { if (!controls.busy) onClose() }}` `closeOnEscape {!controls.busy}` `closeOnClickOutside {!controls.busy}`
- [L104](../../../src/renderer/src/integrations/taskSources/ProjectPublication.tsx#L104) `TaskSourceModal "Publish work items"` `onClose {onClose}`
- [L124](../../../src/renderer/src/integrations/taskSources/ProjectPublication.tsx#L124) `Button Publish work items` `disabled {controls.busy}` `onClick {() => setOpened(true)}`
- [L134](../../../src/renderer/src/integrations/taskSources/ProjectPublication.tsx#L134) `PublicationModal` `onClose {() => setOpened(false)}`

## PublicationControls.tsx

[Open source](../../../src/renderer/src/integrations/taskSources/PublicationControls.tsx)

- [L66](../../../src/renderer/src/integrations/taskSources/PublicationControls.tsx#L66) `Button Publish reviewed tasks` `disabled {controls.busy}` `onClick {() => void controls.run({ action: 'publish', previews }).then((reply) => { if (reply.ok) onClose() }) }`
- [L77](../../../src/renderer/src/integrations/taskSources/PublicationControls.tsx#L77) `Button Cancel` `disabled {controls.busy}` `onClick {onClose}`
- [L97](../../../src/renderer/src/integrations/taskSources/PublicationControls.tsx#L97) `MultiSelect "Local Work Items to publish"` `onChange {setSelected}`
- [L123](../../../src/renderer/src/integrations/taskSources/PublicationControls.tsx#L123) `Select "Publication destination"` `onChange {setListId}`
- [L172](../../../src/renderer/src/integrations/taskSources/PublicationControls.tsx#L172) `PublishReview` `onClose {() => setPreviews([])}`
- [L184](../../../src/renderer/src/integrations/taskSources/PublicationControls.tsx#L184) `Button Preview publication` `disabled {controls.busy || !listId || !ids.length}` `onClick {() => void preview()}`
- [L226](../../../src/renderer/src/integrations/taskSources/PublicationControls.tsx#L226) ``Checkbox {`${label} owns title, assignees and external metadata. Cubit keeps accepted scope and execution.`}`` `onChange {(event) => setApproved(event.currentTarget.checked)}`
- [L242](../../../src/renderer/src/integrations/taskSources/PublicationControls.tsx#L242) `Button` `disabled {controls.busy || !approved}` `onClick {() => void controls.run({ action: 'link', preview }).then((reply) => { if (reply.ok) onClose() }) }`
- [L253](../../../src/renderer/src/integrations/taskSources/PublicationControls.tsx#L253) `Button Cancel` `onClick {onClose}` `disabled {controls.busy}`
- [L271](../../../src/renderer/src/integrations/taskSources/PublicationControls.tsx#L271) `Button Reconcile publication` `disabled {controls.busy}` `onClick {() => void controls.run({ action: 'reconcilePublication', workItemId })}`
- [L282](../../../src/renderer/src/integrations/taskSources/PublicationControls.tsx#L282) `TextInput "Verified remote task ID for manual reconciliation"` `onChange {(event) => setTaskId(event.currentTarget.value)}`
- [L289](../../../src/renderer/src/integrations/taskSources/PublicationControls.tsx#L289) `Button Use verified existing task` `disabled {controls.busy || !taskId.trim()}` `onClick {() => void controls.run({ action: 'reconcilePublication', workItemId, taskId: taskId.trim() }) }`

## TaskMetadata.tsx

[Open source](../../../src/renderer/src/integrations/taskSources/TaskMetadata.tsx)

- [L36](../../../src/renderer/src/integrations/taskSources/TaskMetadata.tsx#L36) `Tooltip {tooltip}`
- [L40](../../../src/renderer/src/integrations/taskSources/TaskMetadata.tsx#L40) `span {label}` `tabIndex {0}`
- [L79](../../../src/renderer/src/integrations/taskSources/TaskMetadata.tsx#L79) `Select {name}` `disabled {disabled || statusLocked || !source.options}` `onChange {(status) => { if (status) editor.updateMetadata({ status }) }}`
- [L115](../../../src/renderer/src/integrations/taskSources/TaskMetadata.tsx#L115) `AssigneePicker` `disabled {disabled || !source.options}` `onChange {(assigneeIds) => editor.updateMetadata({ assigneeIds })}`
- [L130](../../../src/renderer/src/integrations/taskSources/TaskMetadata.tsx#L130) `Select "Priority"` `disabled {disabled}` `onChange {(priority) => { if (priority) editor.updateMetadata({ priority: priority === 'none' ? null : Number(priority) }) }}`
- [L157](../../../src/renderer/src/integrations/taskSources/TaskMetadata.tsx#L157) `TextInput "Due date"` `disabled {disabled}` `onChange {(event) => editor.updateMetadata({ dueDate: event.currentTarget.value })}`
- [L181](../../../src/renderer/src/integrations/taskSources/TaskMetadata.tsx#L181) `MultiSelect "Issue labels"` `onChange {(labels) => editor.updateMetadata({ labels })}` `disabled {disabled}`
- [L200](../../../src/renderer/src/integrations/taskSources/TaskMetadata.tsx#L200) ``Stack {`${label} task metadata`}`` `onFocus {(event) => { if (!event.currentTarget.contains(event.relatedTarget)) source.refresh() }}`
- [L208](../../../src/renderer/src/integrations/taskSources/TaskMetadata.tsx#L208) `StatusField` `disabled {disabled}`
- [L214](../../../src/renderer/src/integrations/taskSources/TaskMetadata.tsx#L214) `AssigneeField` `disabled {disabled}`
- [L217](../../../src/renderer/src/integrations/taskSources/TaskMetadata.tsx#L217) `IssueLabels` `disabled {disabled}`
- [L220](../../../src/renderer/src/integrations/taskSources/TaskMetadata.tsx#L220) `PriorityField` `disabled {disabled}`
- [L221](../../../src/renderer/src/integrations/taskSources/TaskMetadata.tsx#L221) `DueDateField` `disabled {disabled}`

## TaskSourceNotices.tsx

[Open source](../../../src/renderer/src/integrations/taskSources/TaskSourceNotices.tsx)

- [L20](../../../src/renderer/src/integrations/taskSources/TaskSourceNotices.tsx#L20) `Select "Destination Project"` `onChange {setProjectId}`
- [L33](../../../src/renderer/src/integrations/taskSources/TaskSourceNotices.tsx#L33) `Button Choose Project` `disabled {busy || !projectId}` `onClick {() => void run({ action: 'route', workItemId: item.id, projectId: projectId! })}`
- [L47](../../../src/renderer/src/integrations/taskSources/TaskSourceNotices.tsx#L47) `Button` `disabled {busy || item.task.availability === 'unavailable'}` `onClick {() => void run({ action: 'resolve', workItemId: item.id, resolution: 'keep' })}`
- [L54](../../../src/renderer/src/integrations/taskSources/TaskSourceNotices.tsx#L54) `Button Refresh task` `disabled {busy}` `onClick {() => void run({ action: 'refresh', workItemId: item.id })}`
- [L61](../../../src/renderer/src/integrations/taskSources/TaskSourceNotices.tsx#L61) `Button Stop and archive locally` `disabled {busy || item.task.archived}` `onClick {() => void run({ action: 'resolve', workItemId: item.id, resolution: 'archive' })}`
- [L104](../../../src/renderer/src/integrations/taskSources/TaskSourceNotices.tsx#L104) `Popover`
- [L105](../../../src/renderer/src/integrations/taskSources/TaskSourceNotices.tsx#L105) `Popover.Target`
- [L110](../../../src/renderer/src/integrations/taskSources/TaskSourceNotices.tsx#L110) `Popover.Dropdown`

## TaskSourceWorkItem.tsx

[Open source](../../../src/renderer/src/integrations/taskSources/TaskSourceWorkItem.tsx)

- [L56](../../../src/renderer/src/integrations/taskSources/TaskSourceWorkItem.tsx#L56) `onClick: () => void run({ action: 'refresh', workItemId: item.id })`
- [L62](../../../src/renderer/src/integrations/taskSources/TaskSourceWorkItem.tsx#L62) `onClick: () => void editor.upload()`
- [L68](../../../src/renderer/src/integrations/taskSources/TaskSourceWorkItem.tsx#L68) `onClick: editor.discard`
- [L76](../../../src/renderer/src/integrations/taskSources/TaskSourceWorkItem.tsx#L76) ``Tooltip {`${label} content changed. Discard your draft to load current content before uploading.`}``
- [L82](../../../src/renderer/src/integrations/taskSources/TaskSourceWorkItem.tsx#L82) ``span {`${label} content changed`}`` `tabIndex {0}`
- [L107](../../../src/renderer/src/integrations/taskSources/TaskSourceWorkItem.tsx#L107) ``IconButton {`Open in ${site}`}`` `href {item.task.url}`
- [L121](../../../src/renderer/src/integrations/taskSources/TaskSourceWorkItem.tsx#L121) `UnlinkTask` `disabled {controls.busy || editor.uploading || editor.dirty}`

## UnlinkTask.tsx

[Open source](../../../src/renderer/src/integrations/taskSources/UnlinkTask.tsx)

- [L27](../../../src/renderer/src/integrations/taskSources/UnlinkTask.tsx#L27) `Button Confirm unlink` `disabled {controls.busy}` `onClick {() => void controls.run({ action: 'unlink', workItemId }).then((reply) => { if (reply.ok) onClose() }) }`
- [L38](../../../src/renderer/src/integrations/taskSources/UnlinkTask.tsx#L38) `Button Cancel` `disabled {controls.busy}` `onClick {() => onClose()}`
- [L53](../../../src/renderer/src/integrations/taskSources/UnlinkTask.tsx#L53) `IconButton {unlinkLabel}` `disabled {disabled}` `onClick {() => setOpened(true)}`
- [L60](../../../src/renderer/src/integrations/taskSources/UnlinkTask.tsx#L60) `Modal {unlinkLabel}` `onClose {() => { if (!controls.busy) setOpened(false) }}` `closeOnEscape {!controls.busy}` `closeOnClickOutside {!controls.busy}`
- [L71](../../../src/renderer/src/integrations/taskSources/UnlinkTask.tsx#L71) `UnlinkConfirmation` `onClose {() => setOpened(false)}`
