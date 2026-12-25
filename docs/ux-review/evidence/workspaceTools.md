# Interaction evidence · workspaceTools

[Review guide](../README.md) · [File map](files.md)

Line links target the development snapshot. Each entry identifies a control, event binding, visual state or data request. Follow the line for surrounding conditions and full callbacks. Shared controls and their callers can both appear.

## WorkspaceBrowser.tsx

[Open source](../../../src/renderer/src/components/workspaceTools/WorkspaceBrowser.tsx)

- [L43](../../../src/renderer/src/components/workspaceTools/WorkspaceBrowser.tsx#L43) `browser.addEventListener 'dom-ready'`
- [L44](../../../src/renderer/src/components/workspaceTools/WorkspaceBrowser.tsx#L44) `browser.addEventListener 'did-start-loading'`
- [L45](../../../src/renderer/src/components/workspaceTools/WorkspaceBrowser.tsx#L45) `browser.addEventListener 'did-stop-loading'`
- [L46](../../../src/renderer/src/components/workspaceTools/WorkspaceBrowser.tsx#L46) `browser.addEventListener 'did-navigate'`
- [L47](../../../src/renderer/src/components/workspaceTools/WorkspaceBrowser.tsx#L47) `browser.addEventListener 'did-fail-load'`
- [L91](../../../src/renderer/src/components/workspaceTools/WorkspaceBrowser.tsx#L91) `form` `onSubmit {onNavigate}`
- [L93](../../../src/renderer/src/components/workspaceTools/WorkspaceBrowser.tsx#L93) `TextInput "Browser address"` `onChange {(event) => onAddress(event.currentTarget.value)}`
- [L102](../../../src/renderer/src/components/workspaceTools/WorkspaceBrowser.tsx#L102) `Button Go` `disabled {!address.trim()}`
- [L119](../../../src/renderer/src/components/workspaceTools/WorkspaceBrowser.tsx#L119) `onClick`
- [L127](../../../src/renderer/src/components/workspaceTools/WorkspaceBrowser.tsx#L127) `ActionIcon {label}` `disabled {disabled}` `onClick {onClick}`
- [L186](../../../src/renderer/src/components/workspaceTools/WorkspaceBrowser.tsx#L186) `BrowserAction {label}` `disabled {disabled}` `onClick {run}`
- [L216](../../../src/renderer/src/components/workspaceTools/WorkspaceBrowser.tsx#L216) `BrowserPage` `onUrl {onUrl}` `onError {onError}` `onHistory {onHistory}`
- [L255](../../../src/renderer/src/components/workspaceTools/WorkspaceBrowser.tsx#L255) `BrowserAddress` `onAddress {setAddress}` `onNavigate {navigate}`
- [L256](../../../src/renderer/src/components/workspaceTools/WorkspaceBrowser.tsx#L256) `BrowserActions` `onReload {() => setError(null)}`
- [L257](../../../src/renderer/src/components/workspaceTools/WorkspaceBrowser.tsx#L257) `BrowserContent` `onUrl {setAddress}` `onError {setError}` `onHistory {setHistory}`

## WorkspaceDiff.tsx

[Open source](../../../src/renderer/src/components/workspaceTools/WorkspaceDiff.tsx)

- [L53](../../../src/renderer/src/components/workspaceTools/WorkspaceDiff.tsx#L53) `Select "Diff scope"` `onChange {(value) => { if (value) { onSelect(value as DiffScope) } }}`
- [L69](../../../src/renderer/src/components/workspaceTools/WorkspaceDiff.tsx#L69) `ActionIcon "Refresh diff"` `onClick {onRefresh}`
- [L100](../../../src/renderer/src/components/workspaceTools/WorkspaceDiff.tsx#L100) `DiffControls` `onSelect {setSelected}` `onRefresh {() => setRevision((value) => value + 1)}`

## WorkspaceFiles.tsx

[Open source](../../../src/renderer/src/components/workspaceTools/WorkspaceFiles.tsx)

- [L46](../../../src/renderer/src/components/workspaceTools/WorkspaceFiles.tsx#L46) `FileViewerRow` `onClick {() => setExpanded((value) => !value)}`
- [L69](../../../src/renderer/src/components/workspaceTools/WorkspaceFiles.tsx#L69) `FileViewerRow` ``onClick {() => show({ id: `file:${scope.projectId}:${scope.workItemId}:${file.path}`, title: file.name, content: <WorkspaceFilePreview scope={s…``
- [L110](../../../src/renderer/src/components/workspaceTools/WorkspaceFiles.tsx#L110) `ActionIcon "Refresh files"` `onClick {() => setRevision((value) => value + 1)}`

## useWorkspaceQuery.ts

[Open source](../../../src/renderer/src/components/workspaceTools/useWorkspaceQuery.ts)

- [L21](../../../src/renderer/src/components/workspaceTools/useWorkspaceQuery.ts#L21) `window.api.workspaceTools .request`
