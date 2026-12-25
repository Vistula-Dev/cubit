# Interaction evidence · clickup

[Review guide](../README.md) · [File map](files.md)

Line links target the development snapshot. Each entry identifies a control, event binding, visual state or data request. Follow the line for surrounding conditions and full callbacks. Shared controls and their callers can both appear.

## ClickUpAccountSettings.tsx

[Open source](../../../src/renderer/src/integrations/clickup/ClickUpAccountSettings.tsx)

- [L20](../../../src/renderer/src/integrations/clickup/ClickUpAccountSettings.tsx#L20) `PasswordInput "Personal ClickUp API token"` `onChange {(event) => setToken(event.currentTarget.value)}`
- [L28](../../../src/renderer/src/integrations/clickup/ClickUpAccountSettings.tsx#L28) `Button Connect ClickUp` `disabled {busy || !token.trim()}` `onClick {() => void onConnect(token).then((saved) => { if (saved) setToken('') }) }`
- [L60](../../../src/renderer/src/integrations/clickup/ClickUpAccountSettings.tsx#L60) `Button Disconnect` `disabled {busy}` `onClick {onDisconnect}`
- [L77](../../../src/renderer/src/integrations/clickup/ClickUpAccountSettings.tsx#L77) `Anchor Get a personal API token in ClickUp` `href "https://app.clickup.com/settings/apps"`
- [L102](../../../src/renderer/src/integrations/clickup/ClickUpAccountSettings.tsx#L102) `ClickUpConnectedAccount` `onDisconnect {() => void track(() => clickup.request({ action: 'disconnect' }))}`
- [L108](../../../src/renderer/src/integrations/clickup/ClickUpAccountSettings.tsx#L108) `ClickUpConnectForm` `onConnect {async (token) => (await track(() => clickup.request({ action: 'connect', token }))).ok }`

## ClickUpBoardRefresh.tsx

[Open source](../../../src/renderer/src/integrations/clickup/ClickUpBoardRefresh.tsx)

- [L15](../../../src/renderer/src/integrations/clickup/ClickUpBoardRefresh.tsx#L15) `Button ClickUp` `disabled {busy}` `loading {busy}` `onClick {() => void run({ action: 'refresh', projectId })}`

## ClickUpDeliveryEvidence.tsx

[Open source](../../../src/renderer/src/integrations/clickup/ClickUpDeliveryEvidence.tsx)

- [L39](../../../src/renderer/src/integrations/clickup/ClickUpDeliveryEvidence.tsx#L39) `Button Link missing blockers` `disabled {controls.busy || rows.every(({ state }) => state === 'linked')}` `onClick {() => void controls.track(() => window.api.integrations.clickup.request({ action: 'publishDependencies', projectId: item.p…`
- [L44](../../../src/renderer/src/integrations/clickup/ClickUpDeliveryEvidence.tsx#L44) `window.api.integrations.clickup.request action: 'publishDependencies'`
- [L71](../../../src/renderer/src/integrations/clickup/ClickUpDeliveryEvidence.tsx#L71) `window.api.integrations.clickup.request action: 'publishDelivery'`
- [L81](../../../src/renderer/src/integrations/clickup/ClickUpDeliveryEvidence.tsx#L81) `Button Post delivery evidence` `disabled {controls.busy}` `onClick {() => void post()}`
- [L84](../../../src/renderer/src/integrations/clickup/ClickUpDeliveryEvidence.tsx#L84) `Button Cancel` `disabled {controls.busy}` `onClick {onClose}`
- [L108](../../../src/renderer/src/integrations/clickup/ClickUpDeliveryEvidence.tsx#L108) `window.api.integrations.clickup.request action: 'previewDelivery'`
- [L118](../../../src/renderer/src/integrations/clickup/ClickUpDeliveryEvidence.tsx#L118) `DeliveryReview` `onClose {() => setPreview(null)}`
- [L121](../../../src/renderer/src/integrations/clickup/ClickUpDeliveryEvidence.tsx#L121) `Select "Business status update"` `onChange {setStatus}` `disabled {controls.busy}`
- [L131](../../../src/renderer/src/integrations/clickup/ClickUpDeliveryEvidence.tsx#L131) `Button Preview delivery evidence` `disabled {controls.busy}` `onClick {() => void load()}`

## ClickUpLinkForm.tsx

[Open source](../../../src/renderer/src/integrations/clickup/ClickUpLinkForm.tsx)

- [L24](../../../src/renderer/src/integrations/clickup/ClickUpLinkForm.tsx#L24) `LinkReview` `onClose {() => setPreview(null)}`
- [L27](../../../src/renderer/src/integrations/clickup/ClickUpLinkForm.tsx#L27) `TextInput "Existing ClickUp task ID"` `onChange {(event) => setTaskId(event.currentTarget.value)}`
- [L34](../../../src/renderer/src/integrations/clickup/ClickUpLinkForm.tsx#L34) `Button Preview task link` `disabled {controls.busy || !taskId.trim()}` `onClick {() => void load()}`

## ClickUpListConnect.tsx

[Open source](../../../src/renderer/src/integrations/clickup/ClickUpListConnect.tsx)

- [L19](../../../src/renderer/src/integrations/clickup/ClickUpListConnect.tsx#L19) `Stack` `onSubmit {(event) => { event.preventDefault() if (!busy && parsed.ids.length && !parsed.error) void onConnect(parsed.ids).then(setError) }}`
- [L27](../../../src/renderer/src/integrations/clickup/ClickUpListConnect.tsx#L27) `TextInput "ClickUp List link or ID"` `onChange {(event) => { setValue(event.currentTarget.value) setError(null) }}`
- [L46](../../../src/renderer/src/integrations/clickup/ClickUpListConnect.tsx#L46) `Button Add list` `loading {busy}` `disabled {busy || !parsed.ids.length || Boolean(parsed.error)}`

## ClickUpProjectLists.tsx

[Open source](../../../src/renderer/src/integrations/clickup/ClickUpProjectLists.tsx)

- [L41](../../../src/renderer/src/integrations/clickup/ClickUpProjectLists.tsx#L41) `Button Add list` `disabled {props.busy}` `onClick {() => setOpened(true)}`
- [L49](../../../src/renderer/src/integrations/clickup/ClickUpProjectLists.tsx#L49) `Modal "Add ClickUp list"` `onClose {() => { if (!props.busy) setOpened(false) }}` `closeOnEscape {!props.busy}` `closeOnClickOutside {!props.busy}`
- [L60](../../../src/renderer/src/integrations/clickup/ClickUpProjectLists.tsx#L60) `ClickUpListConnect` `onConnect {async (ids) => { const error = await addLists(ids, props) if (!error) setOpened(false) return error }}`
- [L92](../../../src/renderer/src/integrations/clickup/ClickUpProjectLists.tsx#L92) ``Modal {`Remove ${name}?`}`` `onClose {() => { if (!busy) onClose() }}` `closeOnEscape {!busy}` `closeOnClickOutside {!busy}`
- [L110](../../../src/renderer/src/integrations/clickup/ClickUpProjectLists.tsx#L110) `Button Cancel` `disabled {busy}` `onClick {onClose}`
- [L113](../../../src/renderer/src/integrations/clickup/ClickUpProjectLists.tsx#L113) `Button Remove list` `loading {busy}` `disabled {busy}` `onClick {onRemove}`
- [L148](../../../src/renderer/src/integrations/clickup/ClickUpProjectLists.tsx#L148) ``IconButton {`Remove ${list.name}`}`` `disabled {props.busy}` `onClick {() => { setError(null) setOpened(true) }}`
- [L158](../../../src/renderer/src/integrations/clickup/ClickUpProjectLists.tsx#L158) `RemoveListModal` `onClose {() => setOpened(false)}` `onRemove {() => void remove()}`

## ClickUpProjectSettings.tsx

[Open source](../../../src/renderer/src/integrations/clickup/ClickUpProjectSettings.tsx)

- [L20](../../../src/renderer/src/integrations/clickup/ClickUpProjectSettings.tsx#L20) `Checkbox "Post PR links as ClickUp comments (fallback)"` `disabled {disabled}` `onChange {(event) => onChange(event.currentTarget.checked)}`
- [L56](../../../src/renderer/src/integrations/clickup/ClickUpProjectSettings.tsx#L56) `CommentPermission` `disabled {props.busy}` `onChange {setFallback}`
- [L67](../../../src/renderer/src/integrations/clickup/ClickUpProjectSettings.tsx#L67) `Anchor Set up ClickUp’s native GitHub integration` `href "https://help.clickup.com/hc/en-us/articles/6305771568791-GitHub-integration"`
- [L87](../../../src/renderer/src/integrations/clickup/ClickUpProjectSettings.tsx#L87) `Accordion` `hover:!bg-background-secondary`

## ClickUpScopeActions.tsx

[Open source](../../../src/renderer/src/integrations/clickup/ClickUpScopeActions.tsx)

- [L34](../../../src/renderer/src/integrations/clickup/ClickUpScopeActions.tsx#L34) `window.api.integrations.clickup.request action: 'resolveScope'`
- [L44](../../../src/renderer/src/integrations/clickup/ClickUpScopeActions.tsx#L44) `Button` `disabled {controls.busy}` `onClick {() => resolve(fromIdea ? 'attachToIdea' : 'followUp')}`
- [L51](../../../src/renderer/src/integrations/clickup/ClickUpScopeActions.tsx#L51) `Button Restore previous description in ClickUp` `disabled {controls.busy || Boolean(item.task.pendingEdit)}` `onClick {() => void controls.run(restoreCommand(item, proposal))}`
- [L58](../../../src/renderer/src/integrations/clickup/ClickUpScopeActions.tsx#L58) `Button Dismiss change` `disabled {controls.busy}` `onClick {() => resolve('dismiss')}`

## ClickUpTaskImport.tsx

[Open source](../../../src/renderer/src/integrations/clickup/ClickUpTaskImport.tsx)

- [L31](../../../src/renderer/src/integrations/clickup/ClickUpTaskImport.tsx#L31) `TextInput "ClickUp task URL or ID"` `disabled {controls.busy}` `onChange {(event) => { setValue(event.currentTarget.value) onPreview(null) setError(null) }}`
- [L44](../../../src/renderer/src/integrations/clickup/ClickUpTaskImport.tsx#L44) `Button Preview task import` `disabled {controls.busy || !value.trim()}` `onClick {() => void load()}`
- [L63](../../../src/renderer/src/integrations/clickup/ClickUpTaskImport.tsx#L63) `ImportTaskInput` `onPreview {setPreview}`
- [L64](../../../src/renderer/src/integrations/clickup/ClickUpTaskImport.tsx#L64) `LinkReview` `onClose {onClose}`
- [L76](../../../src/renderer/src/integrations/clickup/ClickUpTaskImport.tsx#L76) `TaskSourceModal "Import ClickUp task"` `onClose {onClose}`
- [L82](../../../src/renderer/src/integrations/clickup/ClickUpTaskImport.tsx#L82) `ImportForm` `onClose {onClose}`
- [L94](../../../src/renderer/src/integrations/clickup/ClickUpTaskImport.tsx#L94) `Button Import ClickUp task` `disabled {controls.busy}` `onClick {() => setOpened(true)}`
- [L102](../../../src/renderer/src/integrations/clickup/ClickUpTaskImport.tsx#L102) `ClickUpImportModal` `onClose {() => setOpened(false)}`

## IdeaClickUp.tsx

[Open source](../../../src/renderer/src/integrations/clickup/IdeaClickUp.tsx)

- [L32](../../../src/renderer/src/integrations/clickup/IdeaClickUp.tsx#L32) `Button Publish batch to ClickUp` `disabled {controls.busy || !unpublished.length}` `onClick {() => setOpen(true)}`
- [L40](../../../src/renderer/src/integrations/clickup/IdeaClickUp.tsx#L40) `Button Link missing blockers` `disabled {controls.busy || unpublished.length === batch.length}` `onClick {() => void controls.track(() => window.api.integrations.clickup.request({ action: 'publishDependencies', projectId }) ) }`
- [L45](../../../src/renderer/src/integrations/clickup/IdeaClickUp.tsx#L45) `window.api.integrations.clickup.request action: 'publishDependencies'`
- [L53](../../../src/renderer/src/integrations/clickup/IdeaClickUp.tsx#L53) `PublicationModal` `onClose {() => setOpen(false)}`
- [L92](../../../src/renderer/src/integrations/clickup/IdeaClickUp.tsx#L92) `Anchor Open ClickUp task` `href {proposal.taskUrl}`
- [L99](../../../src/renderer/src/integrations/clickup/IdeaClickUp.tsx#L99) `Button Mark addressed` `disabled {pending || idea.archived}` `onClick {() => void dismiss()}`
