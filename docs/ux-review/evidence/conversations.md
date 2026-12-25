# Interaction evidence · conversations

[Review guide](../README.md) · [File map](files.md)

Line links target the development snapshot. Each entry identifies a control, event binding, visual state or data request. Follow the line for surrounding conditions and full callbacks. Shared controls and their callers can both appear.

## AttachmentPreview.tsx

[Open source](../../../src/renderer/src/components/conversations/AttachmentPreview.tsx)

- [L98](../../../src/renderer/src/components/conversations/AttachmentPreview.tsx#L98) `img` `onError {() => setFailed(true)}`
- [L107](../../../src/renderer/src/components/conversations/AttachmentPreview.tsx#L107) `video` `onError {() => setFailed(true)}`
- [L114](../../../src/renderer/src/components/conversations/AttachmentPreview.tsx#L114) `audio` `onError {() => setFailed(true)}`

## ConversationActivityTimeline.tsx

[Open source](../../../src/renderer/src/components/conversations/ConversationActivityTimeline.tsx)

- [L18](../../../src/renderer/src/components/conversations/ConversationActivityTimeline.tsx#L18) `Button Allow once` `onClick {() => void onPermission(activityId, 'allowOnce')}`
- [L21](../../../src/renderer/src/components/conversations/ConversationActivityTimeline.tsx#L21) `Button Allow for Run` `disabled {!allowForRun}` `onClick {() => void onPermission(activityId, 'allowForRun')}`
- [L28](../../../src/renderer/src/components/conversations/ConversationActivityTimeline.tsx#L28) `Button Deny` `onClick {() => void onPermission(activityId, 'deny')}`
- [L49](../../../src/renderer/src/components/conversations/ConversationActivityTimeline.tsx#L49) `details`
- [L53](../../../src/renderer/src/components/conversations/ConversationActivityTimeline.tsx#L53) `summary` `cursor-pointer`
- [L68](../../../src/renderer/src/components/conversations/ConversationActivityTimeline.tsx#L68) `PermissionControls` `onPermission {onPermission}`
- [L94](../../../src/renderer/src/components/conversations/ConversationActivityTimeline.tsx#L94) `Activity` `onPermission {onPermission}`

## ConversationHeader.tsx

[Open source](../../../src/renderer/src/components/conversations/ConversationHeader.tsx)

- [L33](../../../src/renderer/src/components/conversations/ConversationHeader.tsx#L33) `Anchor` ``href {`#work-item-${workItem.id}`}`` `onClick {(event) => { event.preventDefault() onOpenWorkItem(workItem.id) }}` `hover:!text-foreground`

## ConversationMethod.tsx

[Open source](../../../src/renderer/src/components/conversations/ConversationMethod.tsx)

- [L10](../../../src/renderer/src/components/conversations/ConversationMethod.tsx#L10) `details` `onToggle {(event) => { if (!event.currentTarget.open || files) return setFailed(false) void window.api.conversations .request({ action: 'readCapture…`
- [L14](../../../src/renderer/src/components/conversations/ConversationMethod.tsx#L14) `window.api.conversations .request action: 'readCapture'`
- [L23](../../../src/renderer/src/components/conversations/ConversationMethod.tsx#L23) `summary Captured files` `cursor-pointer`
- [L27](../../../src/renderer/src/components/conversations/ConversationMethod.tsx#L27) `details`
- [L28](../../../src/renderer/src/components/conversations/ConversationMethod.tsx#L28) `summary` `cursor-pointer`
- [L39](../../../src/renderer/src/components/conversations/ConversationMethod.tsx#L39) `details`
- [L40](../../../src/renderer/src/components/conversations/ConversationMethod.tsx#L40) `summary Pinned method · ·` `cursor-pointer`
- [L46](../../../src/renderer/src/components/conversations/ConversationMethod.tsx#L46) `details`
- [L47](../../../src/renderer/src/components/conversations/ConversationMethod.tsx#L47) `summary · · ·` `cursor-pointer`

## ConversationScrollArea.tsx

[Open source](../../../src/renderer/src/components/conversations/ConversationScrollArea.tsx)

- [L68](../../../src/renderer/src/components/conversations/ConversationScrollArea.tsx#L68) `Stack "Conversation messages"` `onScroll {(event) => { const node = event.currentTarget if (!active) return scrollPosition.current = node.scrollTop tab?.queueValue('conversat…`
- [L86](../../../src/renderer/src/components/conversations/ConversationScrollArea.tsx#L86) `ActionIcon "Scroll to latest message"` `onClick {() => scroll.current?.scrollTo({ top: scroll.current.scrollHeight, behavior: 'smooth' }) }` `hover:!bg-background-secondary/80`

## ConversationSidePanels.tsx

[Open source](../../../src/renderer/src/components/conversations/ConversationSidePanels.tsx)

- [L35](../../../src/renderer/src/components/conversations/ConversationSidePanels.tsx#L35) `window.api.conversations .request action: 'readAttachment'`
- [L48](../../../src/renderer/src/components/conversations/ConversationSidePanels.tsx#L48) `AttachmentPreview` `loading {!reply && !error}`
- [L155](../../../src/renderer/src/components/conversations/ConversationSidePanels.tsx#L155) `Button Open Work Item` `onClick {() => onOpenWorkItem(workItem)}` `hover:!bg-foreground-secondary/20`
- [L174](../../../src/renderer/src/components/conversations/ConversationSidePanels.tsx#L174) `details`
- [L175](../../../src/renderer/src/components/conversations/ConversationSidePanels.tsx#L175) `summary` `cursor-pointer`
- [L183](../../../src/renderer/src/components/conversations/ConversationSidePanels.tsx#L183) `Button Open changes from turn` ``onClick {() => show({ id: `turn:${conversation!.id}:${turn.id}`, title: `Turn ${number} diff`, content: ( …`` `hover:!bg-foreground-secondary/20`
- [L244](../../../src/renderer/src/components/conversations/ConversationSidePanels.tsx#L244) `FileViewerRow` ``onClick {() => show({ id: `attachment:${conversation!.id}:${turnId}:${index}`, title: name, content: ( …``

## RenameConversationModal.tsx

[Open source](../../../src/renderer/src/components/conversations/RenameConversationModal.tsx)

- [L19](../../../src/renderer/src/components/conversations/RenameConversationModal.tsx#L19) `Modal "Rename Conversation"` `onClose {onClose}`
- [L20](../../../src/renderer/src/components/conversations/RenameConversationModal.tsx#L20) `form` `onSubmit {async (event) => { event.preventDefault() if (saving || !title.trim()) return setSaving(true) return await (async () => { …`
- [L34](../../../src/renderer/src/components/conversations/RenameConversationModal.tsx#L34) `TextInput "Conversation title"` `autoFocus autoFocus` `onChange {(event) => setTitle(event.currentTarget.value)}` `disabled {saving}`
- [L43](../../../src/renderer/src/components/conversations/RenameConversationModal.tsx#L43) `Button Rename` `disabled {saving || !title.trim() || title.trim() === conversation.title}`

## TurnView.tsx

[Open source](../../../src/renderer/src/components/conversations/TurnView.tsx)

- [L27](../../../src/renderer/src/components/conversations/TurnView.tsx#L27) `details`
- [L28](../../../src/renderer/src/components/conversations/TurnView.tsx#L28) `summary Show injected prompt` `cursor-pointer`
- [L50](../../../src/renderer/src/components/conversations/TurnView.tsx#L50) `Group` `group-hover:opacity-100 group-focus-within:opacity-100`
- [L56](../../../src/renderer/src/components/conversations/TurnView.tsx#L56) ``ActionIcon {`Copy ${label} message as Markdown`}`` `onClick {() => void navigator.clipboard.writeText(content)}`
- [L65](../../../src/renderer/src/components/conversations/TurnView.tsx#L65) `IconButton "Save finding"` `onClick {onSaveFinding}`
- [L102](../../../src/renderer/src/components/conversations/TurnView.tsx#L102) `Button Open diff` `onClick {() => onOpen(diff)}`
- [L107](../../../src/renderer/src/components/conversations/TurnView.tsx#L107) `Button` `onClick {() => onOpen(diff, file.name)}`
- [L195](../../../src/renderer/src/components/conversations/TurnView.tsx#L195) `ConversationActivityTimeline` `onPermission {onPermission}`
- [L202](../../../src/renderer/src/components/conversations/TurnView.tsx#L202) `details`
- [L203](../../../src/renderer/src/components/conversations/TurnView.tsx#L203) `summary Worked for` `cursor-pointer`
- [L205](../../../src/renderer/src/components/conversations/TurnView.tsx#L205) `ConversationActivityTimeline` `onPermission {onPermission}`
- [L263](../../../src/renderer/src/components/conversations/TurnView.tsx#L263) `TurnDiff` `onOpen {onOpenDiff}`
- [L266](../../../src/renderer/src/components/conversations/TurnView.tsx#L266) `MessageActions "agent"` `onSaveFinding { onSaveFinding && turn.status === 'completed' ? () => onSaveFinding(turn) : undefined }`
- [L310](../../../src/renderer/src/components/conversations/TurnView.tsx#L310) `setInterval`
- [L330](../../../src/renderer/src/components/conversations/TurnView.tsx#L330) `Anchor` `disabled {!onOpenAttachment}` `onClick {() => onOpenAttachment?.(turn.id, index, name)}` `hover:!text-foreground`
- [L360](../../../src/renderer/src/components/conversations/TurnView.tsx#L360) `TurnActivity` `onPermission {onPermission}`
- [L361](../../../src/renderer/src/components/conversations/TurnView.tsx#L361) `TurnResponse` `onSaveFinding {onSaveFinding}` `onOpenDiff {onOpenDiff}`

## AttachButton.tsx

[Open source](../../../src/renderer/src/components/conversations/composer/AttachButton.tsx)

- [L18](../../../src/renderer/src/components/conversations/composer/AttachButton.tsx#L18) `input "Attach files"` `disabled {disabled}` `onChange {(event) => { if (event.currentTarget.files) onFiles(event.currentTarget.files) event.currentTarget.value = '' }}`
- [L31](../../../src/renderer/src/components/conversations/composer/AttachButton.tsx#L31) `ActionIcon "Attach files"` `disabled {disabled}` `onClick {() => fileInput.current?.click()}` `hover:!bg-background`

## AttachmentPersistence.ts

[Open source](../../../src/renderer/src/components/conversations/composer/AttachmentPersistence.ts)

- [L35](../../../src/renderer/src/components/conversations/composer/AttachmentPersistence.ts#L35) `this.queue.subscribe`

## ConversationAttachments.tsx

[Open source](../../../src/renderer/src/components/conversations/composer/ConversationAttachments.tsx)

- [L97](../../../src/renderer/src/components/conversations/composer/ConversationAttachments.tsx#L97) ``ActionIcon {`Retry ${item.file.name}`}`` `disabled {disabled}` `onClick {() => queue.retry(item.id)}`
- [L106](../../../src/renderer/src/components/conversations/composer/ConversationAttachments.tsx#L106) ``ActionIcon {`Remove ${item.file.name}`}`` `disabled {disabled}` `onClick {() => queue.remove(item.id)}`
- [L137](../../../src/renderer/src/components/conversations/composer/ConversationAttachments.tsx#L137) ``Button {`Preview ${item.file.name}`}`` `disabled {!item.attachment || disabled}` `onClick {() => item.attachment && onPreview(item.attachment)}`
- [L152](../../../src/renderer/src/components/conversations/composer/ConversationAttachments.tsx#L152) `AttachmentActions` `disabled {disabled}`
- [L186](../../../src/renderer/src/components/conversations/composer/ConversationAttachments.tsx#L186) `AttachmentCard` `disabled {disabled}` `onPreview {onPreview}`

## ConversationComposer.tsx

[Open source](../../../src/renderer/src/components/conversations/composer/ConversationComposer.tsx)

- [L71](../../../src/renderer/src/components/conversations/composer/ConversationComposer.tsx#L71) `Stack` `pointer-events-none`
- [L105](../../../src/renderer/src/components/conversations/composer/ConversationComposer.tsx#L105) `RichTextEditor "Message"` `onDescriptionChange {onChange}` `onSendShortcut {onSend}`
- [L121](../../../src/renderer/src/components/conversations/composer/ConversationComposer.tsx#L121) `ConversationAttachments` `disabled {locked}` `onPreview {onPreviewAttachment}`
- [L156](../../../src/renderer/src/components/conversations/composer/ConversationComposer.tsx#L156) `ModelTargetSelect` `disabled {disabled || stage === 'review'}` `onSelect {(next) => void onTarget(next)}`
- [L174](../../../src/renderer/src/components/conversations/composer/ConversationComposer.tsx#L174) `PermissionSelect` `disabled {active}` `onChange {onPermission}`
- [L204](../../../src/renderer/src/components/conversations/composer/ConversationComposer.tsx#L204) `onSend: props.onSend`
- [L205](../../../src/renderer/src/components/conversations/composer/ConversationComposer.tsx#L205) `onError: props.onError`
- [L208](../../../src/renderer/src/components/conversations/composer/ConversationComposer.tsx#L208) `onFiles: message.attach`
- [L221](../../../src/renderer/src/components/conversations/composer/ConversationComposer.tsx#L221) `Stack` `onPaste {(event) => { if (!event.clipboardData.files.length) return event.preventDefault() message.attach(event.clipboardData.files) }}` `{...drop.handlers}` `pointer-events-none`
- [L237](../../../src/renderer/src/components/conversations/composer/ConversationComposer.tsx#L237) `MessageInput` `onChange {(html) => { draft.save(html) updateSendAvailability(html) }}` `onSend {() => void message.send()}`
- [L250](../../../src/renderer/src/components/conversations/composer/ConversationComposer.tsx#L250) `MessageOptions` `onPermission {setPermission}`
- [L252](../../../src/renderer/src/components/conversations/composer/ConversationComposer.tsx#L252) `AttachButton` `disabled {locked || !files.available}` `onFiles {message.attach}`
- [L257](../../../src/renderer/src/components/conversations/composer/ConversationComposer.tsx#L257) `SendButton` `disabled {locked || files.pending}` `onSend {message.send}` `onStop {onStop}`
- [L275](../../../src/renderer/src/components/conversations/composer/ConversationComposer.tsx#L275) `ConfirmationModal "Switch branch"` `onConfirm {() => void message.confirm()}` `onCancel {message.cancel}`

## PermissionSelect.tsx

[Open source](../../../src/renderer/src/components/conversations/composer/PermissionSelect.tsx)

- [L35](../../../src/renderer/src/components/conversations/composer/PermissionSelect.tsx#L35) `Tooltip "This runtime may execute commands without an approval request; this command policy is best effort."`
- [L36](../../../src/renderer/src/components/conversations/composer/PermissionSelect.tsx#L36) `span "Command policy warning"` `tabIndex {0}` `cursor-help`
- [L62](../../../src/renderer/src/components/conversations/composer/PermissionSelect.tsx#L62) `Select "Permission level"` `disabled {disabled}` `onChange {(value) => value && onChange(value)}`

## SendButton.tsx

[Open source](../../../src/renderer/src/components/conversations/composer/SendButton.tsx)

- [L22](../../../src/renderer/src/components/conversations/composer/SendButton.tsx#L22) `ActionIcon {active ? 'Stop' : sending ? 'Sending' : 'Send'}` `disabled {!active && disabled}` `onClick {() => void (active ? onStop() : onSend())}`

## WorktreeBar.tsx

[Open source](../../../src/renderer/src/components/conversations/composer/WorktreeBar.tsx)

- [L24](../../../src/renderer/src/components/conversations/composer/WorktreeBar.tsx#L24) `Select "Worktree"` `disabled {!writable || !context}`
- [L35](../../../src/renderer/src/components/conversations/composer/WorktreeBar.tsx#L35) `Select "Branch"` `disabled {!context || active}` `onChange {select}`

## useFileDrop.ts

[Open source](../../../src/renderer/src/components/conversations/composer/useFileDrop.ts)

- [L34](../../../src/renderer/src/components/conversations/composer/useFileDrop.ts#L34) `onDragEnterCapture: forFiles(() => setDepth((current) => current + 1))`
- [L35](../../../src/renderer/src/components/conversations/composer/useFileDrop.ts#L35) `onDragLeaveCapture: forFiles(() => setDepth((current) => Math.max(0, current - 1)))`
- [L36](../../../src/renderer/src/components/conversations/composer/useFileDrop.ts#L36) `onDragOverCapture: forFiles((event) => { event.dataTransfer.dropEffect = locked || !available ? 'none' : 'copy' })`
- [L39](../../../src/renderer/src/components/conversations/composer/useFileDrop.ts#L39) `onDropCapture: forFiles((event) => { setDepth(0) onFiles(event.dataTransfer.files) })`

## useMessageAttachments.ts

[Open source](../../../src/renderer/src/components/conversations/composer/useMessageAttachments.ts)

- [L105](../../../src/renderer/src/components/conversations/composer/useMessageAttachments.ts#L105) `onState: setSaveState`

## useMessageBranch.ts

[Open source](../../../src/renderer/src/components/conversations/composer/useMessageBranch.ts)

- [L34](../../../src/renderer/src/components/conversations/composer/useMessageBranch.ts#L34) `window.api.conversations .request action: 'gitContext'`

## ConversationStageActions.tsx

[Open source](../../../src/renderer/src/components/conversations/stages/ConversationStageActions.tsx)

- [L23](../../../src/renderer/src/components/conversations/stages/ConversationStageActions.tsx#L23) `Button Restart with current skills` `disabled {disabled}` `onClick {onRestart}` `hover:!bg-background-secondary`
- [L65](../../../src/renderer/src/components/conversations/stages/ConversationStageActions.tsx#L65) `PlanActionGroup` `onError {onError}`
- [L68](../../../src/renderer/src/components/conversations/stages/ConversationStageActions.tsx#L68) `RetryConversationButton` `disabled {busy || modelBlocked}`
- [L109](../../../src/renderer/src/components/conversations/stages/ConversationStageActions.tsx#L109) `ImplementationActions` `onError {onError}` `onOpenDiff {(diff) => show({ title: 'Worktree changes', content: <DiffPreview key={crypto.randomUUID()} diff={diff} /> }) }`
- [L122](../../../src/renderer/src/components/conversations/stages/ConversationStageActions.tsx#L122) `ReviewActions` `onError {onError}`
- [L130](../../../src/renderer/src/components/conversations/stages/ConversationStageActions.tsx#L130) `MethodRestartButton` `disabled { busy || !workItem || getWorkItemLifecycle(workItem.timeline, workItem.implementationRuns) !== stage }` `onRestart {onRestartMethod}`

## ImplementationActions.tsx

[Open source](../../../src/renderer/src/components/conversations/stages/ImplementationActions.tsx)

- [L43](../../../src/renderer/src/components/conversations/stages/ImplementationActions.tsx#L43) `window.api.conversations .request action: 'implementationStatus'`
- [L110](../../../src/renderer/src/components/conversations/stages/ImplementationActions.tsx#L110) `Button View all changes` `disabled {!enabled || diff.busy}` `loading {diff.busy}` `onClick {async () => { const result = await diff.run({ action: 'implementationChanges', conversationId }) if (result) onOpenDi…` `hover:!bg-foreground/10`
- [L153](../../../src/renderer/src/components/conversations/stages/ImplementationActions.tsx#L153) `ViewChanges` `onOpenDiff {onOpenDiff}`
- [L158](../../../src/renderer/src/components/conversations/stages/ImplementationActions.tsx#L158) `Button Accept implementation` `loading {busy}` `disabled {active || busy || !changes?.hasChanges}` `onClick {accept}`
- [L169](../../../src/renderer/src/components/conversations/stages/ImplementationActions.tsx#L169) `StartReviewModal` `onClose {() => setModal(false)}` `onConfirm {async (target) => { if (await finish(target)) setModal(false) }}`
- [L192](../../../src/renderer/src/components/conversations/stages/ImplementationActions.tsx#L192) `RetryConversationButton "Retry"` `disabled {controls.busy}`

## ImplementationPlans.tsx

[Open source](../../../src/renderer/src/components/conversations/stages/ImplementationPlans.tsx)

- [L55](../../../src/renderer/src/components/conversations/stages/ImplementationPlans.tsx#L55) `StartImplementationModal` `onClose {() => setOpened(false)}`
- [L83](../../../src/renderer/src/components/conversations/stages/ImplementationPlans.tsx#L83) `Button "Accept implementation plan"` `disabled {active || busy}` `loading {busy}` `onClick {accept}`
- [L133](../../../src/renderer/src/components/conversations/stages/ImplementationPlans.tsx#L133) `Button "Open implementation plan"` `onClick {open}` `hover:!bg-foreground/10`
- [L200](../../../src/renderer/src/components/conversations/stages/ImplementationPlans.tsx#L200) `Button` `disabled {disabled || busy}` `loading {busy}` `onClick {() => void run()}` `hover:!bg-background-secondary`
- [L264](../../../src/renderer/src/components/conversations/stages/ImplementationPlans.tsx#L264) `Button` `onClick {open}` `hover:!bg-foreground/10`

## PlanningEstimate.tsx

[Open source](../../../src/renderer/src/components/conversations/stages/PlanningEstimate.tsx)

- [L30](../../../src/renderer/src/components/conversations/stages/PlanningEstimate.tsx#L30) `Button "Retry difficulty estimate"` `onClick {() => void start(request.payload.estimateTarget, request.payload.planningTarget) }` `hover:!bg-background`
- [L69](../../../src/renderer/src/components/conversations/stages/PlanningEstimate.tsx#L69) `details`
- [L70](../../../src/renderer/src/components/conversations/stages/PlanningEstimate.tsx#L70) `summary` `cursor-pointer`

## PlanningModelFields.tsx

[Open source](../../../src/renderer/src/components/conversations/stages/PlanningModelFields.tsx)

- [L34](../../../src/renderer/src/components/conversations/stages/PlanningModelFields.tsx#L34) `ModelTargetSelect` `disabled {disabled}` `onSelect {(target) => onChange(key, target)}`

## ReviewActions.tsx

[Open source](../../../src/renderer/src/components/conversations/stages/ReviewActions.tsx)

- [L55](../../../src/renderer/src/components/conversations/stages/ReviewActions.tsx#L55) `Button` `loading {busy}` `disabled { active || busy || remote === null || conversation.turns.at(-1)?.status !== 'completed' }` `onClick {() => void finish()}`
- [L95](../../../src/renderer/src/components/conversations/stages/ReviewActions.tsx#L95) `ReviewOptions` `disabled {active || action.busy}` `onRetry {() => void action.run({ action: 'retryReview', conversationId: conversation.id }) }`

## ReviewChangesModal.tsx

[Open source](../../../src/renderer/src/components/conversations/stages/ReviewChangesModal.tsx)

- [L33](../../../src/renderer/src/components/conversations/stages/ReviewChangesModal.tsx#L33) `setTimeout`
- [L54](../../../src/renderer/src/components/conversations/stages/ReviewChangesModal.tsx#L54) `Button Cancel` `disabled {controls.busy}` `onClick {onClose}`
- [L62](../../../src/renderer/src/components/conversations/stages/ReviewChangesModal.tsx#L62) `Button Generate again` `disabled {controls.busy}` `onClick {() => void controls.generate()}`
- [L70](../../../src/renderer/src/components/conversations/stages/ReviewChangesModal.tsx#L70) `Button Send to implementation` `loading {controls.busy}` `disabled {controls.busy || !controls.prompt.trim()}` `onClick {() => void controls.send()}`
- [L95](../../../src/renderer/src/components/conversations/stages/ReviewChangesModal.tsx#L95) `Textarea "Implementation change prompt"` `onChange {(event) => controls.setPrompt(event.currentTarget.value)}` `disabled {controls.busy}`
- [L111](../../../src/renderer/src/components/conversations/stages/ReviewChangesModal.tsx#L111) `ReviewChangesActions` `onClose {onClose}`
- [L122](../../../src/renderer/src/components/conversations/stages/ReviewChangesModal.tsx#L122) `Modal "Post-review implementation changes"` `onClose {() => { if (!controls.busy) onClose() }}` `closeOnEscape {!controls.busy}` `closeOnClickOutside {!controls.busy}`
- [L134](../../../src/renderer/src/components/conversations/stages/ReviewChangesModal.tsx#L134) `ReviewChangesEditor` `onClose {onClose}`
- [L156](../../../src/renderer/src/components/conversations/stages/ReviewChangesModal.tsx#L156) `Menu.Target`
- [L157](../../../src/renderer/src/components/conversations/stages/ReviewChangesModal.tsx#L157) `Button Review options` `disabled {disabled}`
- [L167](../../../src/renderer/src/components/conversations/stages/ReviewChangesModal.tsx#L167) `Menu.Item Re-run review` `onClick {onRetry}` `hover:!bg-foreground/10`
- [L171](../../../src/renderer/src/components/conversations/stages/ReviewChangesModal.tsx#L171) `Menu.Item Generate implementation changes` `onClick {() => setOpened(true)}` `hover:!bg-foreground/10`
- [L181](../../../src/renderer/src/components/conversations/stages/ReviewChangesModal.tsx#L181) `ReviewChangesModal` `onClose {() => setOpened(false)}`

## StartImplementationModal.tsx

[Open source](../../../src/renderer/src/components/conversations/stages/StartImplementationModal.tsx)

- [L68](../../../src/renderer/src/components/conversations/stages/StartImplementationModal.tsx#L68) `ModelTargetSelect` `disabled {busy}` `onSelect {setSelected}`
- [L76](../../../src/renderer/src/components/conversations/stages/StartImplementationModal.tsx#L76) `StartStageActions "Accept plan and implement"` `onClose {props.onClose}` `onConfirm {() => void start()}`
- [L92](../../../src/renderer/src/components/conversations/stages/StartImplementationModal.tsx#L92) `Modal "Start implementation"` `onClose {() => { if (!busy) props.onClose() }}` `closeOnEscape {!busy}` `closeOnClickOutside {!busy}`

## StartPlanningModal.tsx

[Open source](../../../src/renderer/src/components/conversations/stages/StartPlanningModal.tsx)

- [L55](../../../src/renderer/src/components/conversations/stages/StartPlanningModal.tsx#L55) `PlanningModelFields` `disabled {busy}` `onChange {(key, target) => setValues((current) => ({ ...current, [key]: target }))}`
- [L61](../../../src/renderer/src/components/conversations/stages/StartPlanningModal.tsx#L61) `StartStageActions "Start planning"` `onClose {onClose}` `onConfirm {() => { if (values.estimateTarget && values.planningTarget) void start(values.estimateTarget, values.planningTarget) }}`
- [L88](../../../src/renderer/src/components/conversations/stages/StartPlanningModal.tsx#L88) `Modal "Start planning"` `onClose {() => { if (!controls.busy) onClose() }}`
- [L96](../../../src/renderer/src/components/conversations/stages/StartPlanningModal.tsx#L96) `PlanningStartBody` `onClose {onClose}`

## StartReviewModal.tsx

[Open source](../../../src/renderer/src/components/conversations/stages/StartReviewModal.tsx)

- [L35](../../../src/renderer/src/components/conversations/stages/StartReviewModal.tsx#L35) `ModelTargetSelect` `disabled {busy}` `onSelect {setSelected}`
- [L43](../../../src/renderer/src/components/conversations/stages/StartReviewModal.tsx#L43) `StartStageActions "Accept and review"` `onClose {onClose}` `onConfirm {() => { if (selected) void onConfirm(selected) }}`
- [L59](../../../src/renderer/src/components/conversations/stages/StartReviewModal.tsx#L59) `Modal "Start review"` `onClose {() => { if (!props.busy) props.onClose() }}` `closeOnEscape {!props.busy}` `closeOnClickOutside {!props.busy}`

## StartStageActions.tsx

[Open source](../../../src/renderer/src/components/conversations/stages/StartStageActions.tsx)

- [L30](../../../src/renderer/src/components/conversations/stages/StartStageActions.tsx#L30) `Button Cancel` `disabled {busy}` `onClick {onClose}`
- [L37](../../../src/renderer/src/components/conversations/stages/StartStageActions.tsx#L37) `Button` `loading {busy}` `disabled {busy || !valid}` `onClick {onConfirm}`

## useConversation.ts

[Open source](../../../src/renderer/src/components/conversations/useConversation.ts)

- [L121](../../../src/renderer/src/components/conversations/useConversation.ts#L121) `window.api.conversations.request`

## useConversationAction.ts

[Open source](../../../src/renderer/src/components/conversations/useConversationAction.ts)

- [L31](../../../src/renderer/src/components/conversations/useConversationAction.ts#L31) `window.api.conversations .request`

## useConversationDetails.ts

[Open source](../../../src/renderer/src/components/conversations/useConversationDetails.ts)

- [L17](../../../src/renderer/src/components/conversations/useConversationDetails.ts#L17) `window.api.conversations.subscribe`
- [L22](../../../src/renderer/src/components/conversations/useConversationDetails.ts#L22) `window.api.conversations.onEvent`
- [L34](../../../src/renderer/src/components/conversations/useConversationDetails.ts#L34) `window.api.conversations .request action: 'read'`

## useConversations.ts

[Open source](../../../src/renderer/src/components/conversations/useConversations.ts)

- [L38](../../../src/renderer/src/components/conversations/useConversations.ts#L38) `window.api.conversations .request action: 'list'`
- [L62](../../../src/renderer/src/components/conversations/useConversations.ts#L62) `window.api.conversations.onSummary`
