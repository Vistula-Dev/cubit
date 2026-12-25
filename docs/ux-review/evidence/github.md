# Interaction evidence · github

[Review guide](../README.md) · [File map](files.md)

Line links target the development snapshot. Each entry identifies a control, event binding, visual state or data request. Follow the line for surrounding conditions and full callbacks. Shared controls and their callers can both appear.

## GitHubAccountSettings.tsx

[Open source](../../../src/renderer/src/integrations/github/GitHubAccountSettings.tsx)

- [L30](../../../src/renderer/src/integrations/github/GitHubAccountSettings.tsx#L30) `Button Install GitHub CLI` `href "https://cli.github.com/"`
- [L45](../../../src/renderer/src/integrations/github/GitHubAccountSettings.tsx#L45) `GitHubSignIn` `onCheck {onCheck}`
- [L78](../../../src/renderer/src/integrations/github/GitHubAccountSettings.tsx#L78) `Button "Refresh GitHub connection"` `onClick {() => void check()}`
- [L93](../../../src/renderer/src/integrations/github/GitHubAccountSettings.tsx#L93) `GitHubCliStatus` `onCheck {check}`

## GitHubActionModal.tsx

[Open source](../../../src/renderer/src/integrations/github/GitHubActionModal.tsx)

- [L33](../../../src/renderer/src/integrations/github/GitHubActionModal.tsx#L33) `Modal {title}` `onClose {onClose}`
- [L49](../../../src/renderer/src/integrations/github/GitHubActionModal.tsx#L49) `Button Check again` `onClick {() => void refresh()}`

## GitHubBranchPublicationResource.ts

[Open source](../../../src/renderer/src/integrations/github/GitHubBranchPublicationResource.ts)

- [L32](../../../src/renderer/src/integrations/github/GitHubBranchPublicationResource.ts#L32) `setInterval`
- [L33](../../../src/renderer/src/integrations/github/GitHubBranchPublicationResource.ts#L33) `window.addEventListener 'focus'`
- [L34](../../../src/renderer/src/integrations/github/GitHubBranchPublicationResource.ts#L34) `window.api.integrations.github.onChanged`
- [L35](../../../src/renderer/src/integrations/github/GitHubBranchPublicationResource.ts#L35) `document.addEventListener 'visibilitychange'`
- [L80](../../../src/renderer/src/integrations/github/GitHubBranchPublicationResource.ts#L80) `window.api.integrations.github.request action: 'branchStatus'`

## GitHubCreatePullRequestModal.tsx

[Open source](../../../src/renderer/src/integrations/github/GitHubCreatePullRequestModal.tsx)

- [L112](../../../src/renderer/src/integrations/github/GitHubCreatePullRequestModal.tsx#L112) `Button Retry loading branches` `onClick {() => void resource.refresh()}`
- [L129](../../../src/renderer/src/integrations/github/GitHubCreatePullRequestModal.tsx#L129) `Button Close` `onClick {onClose}`
- [L146](../../../src/renderer/src/integrations/github/GitHubCreatePullRequestModal.tsx#L146) `CreatedPullRequest` `onClose {props.onClose}`
- [L148](../../../src/renderer/src/integrations/github/GitHubCreatePullRequestModal.tsx#L148) `form` `onSubmit {(event) => { event.preventDefault() void action.create(event.currentTarget) }}`
- [L163](../../../src/renderer/src/integrations/github/GitHubCreatePullRequestModal.tsx#L163) `Button` `disabled {!targets.length || action.busy}` `loading {action.busy}`
- [L181](../../../src/renderer/src/integrations/github/GitHubCreatePullRequestModal.tsx#L181) `GitHubActionModal "Create Pull Request"`

## GitHubIssuesProjectSettings.tsx

[Open source](../../../src/renderer/src/integrations/github/GitHubIssuesProjectSettings.tsx)

- [L39](../../../src/renderer/src/integrations/github/GitHubIssuesProjectSettings.tsx#L39) `window.api.integrations.githubIssues.request action: 'remotes'`
- [L107](../../../src/renderer/src/integrations/github/GitHubIssuesProjectSettings.tsx#L107) `Checkbox "I reviewed the linked Work Items affected by this change."` `onChange {(event) => setReviewed(event.currentTarget.checked)}`
- [L119](../../../src/renderer/src/integrations/github/GitHubIssuesProjectSettings.tsx#L119) `Button Save Issue repositories` `disabled {busy || (affected.length > 0 && !reviewed)}` `onClick {() => void onSave(reviewed)}`
- [L148](../../../src/renderer/src/integrations/github/GitHubIssuesProjectSettings.tsx#L148) `FieldAction "Load repository remotes"` `disabled {controls.busy}` `onClick {() => void load()}`
- [L156](../../../src/renderer/src/integrations/github/GitHubIssuesProjectSettings.tsx#L156) `MultiSelect "Issue repositories"` `onChange {setSelected}` `disabled {controls.busy}`
- [L164](../../../src/renderer/src/integrations/github/GitHubIssuesProjectSettings.tsx#L164) `RepositorySave` `onSave {save}`

## GitHubMergeControls.tsx

[Open source](../../../src/renderer/src/integrations/github/GitHubMergeControls.tsx)

- [L38](../../../src/renderer/src/integrations/github/GitHubMergeControls.tsx#L38) `Tooltip {reason}` `disabled {!reason}`
- [L57](../../../src/renderer/src/integrations/github/GitHubMergeControls.tsx#L57) `Menu.Target`
- [L58](../../../src/renderer/src/integrations/github/GitHubMergeControls.tsx#L58) `Button "Choose merge method"` `disabled {disabled}`
- [L68](../../../src/renderer/src/integrations/github/GitHubMergeControls.tsx#L68) `Menu.Item` `onClick {() => onSelect(method)}` `hover:!bg-background`
- [L99](../../../src/renderer/src/integrations/github/GitHubMergeControls.tsx#L99) `Button` `disabled {disabled}` `loading {busy}` `onClick {() => method && onMerge(method)}`
- [L107](../../../src/renderer/src/integrations/github/GitHubMergeControls.tsx#L107) `MergeMethodMenu` `disabled {disabled || methods.length < 2}` `onSelect {setChoice}`
- [L127](../../../src/renderer/src/integrations/github/GitHubMergeControls.tsx#L127) `Button` `disabled {busy || Boolean(reason)}` `onClick {() => onToggle(!pr.autoMerge)}`
- [L187](../../../src/renderer/src/integrations/github/GitHubMergeControls.tsx#L187) `MergeButton` `onMerge {(method) => void finish(run({ ...target, action: 'mergePullRequest', method }))}`
- [L193](../../../src/renderer/src/integrations/github/GitHubMergeControls.tsx#L193) `AutoMergeButton` `onToggle {(enabled) => void finish(run({ ...target, action: 'setAutoMerge', enabled }))}`

## GitHubProjectSettings.tsx

[Open source](../../../src/renderer/src/integrations/github/GitHubProjectSettings.tsx)

- [L33](../../../src/renderer/src/integrations/github/GitHubProjectSettings.tsx#L33) `Button Retry loading branches` `onClick {() => void discovery.refresh()}`
- [L68](../../../src/renderer/src/integrations/github/GitHubProjectSettings.tsx#L68) `FieldHeader "Pull request target branch"` `onReset {() => { form.selectBranch(discovery.defaultBranch) input.current?.focus() }}`
- [L83](../../../src/renderer/src/integrations/github/GitHubProjectSettings.tsx#L83) `Select "Pull request target branch"` `onChange {form.selectBranch}` `disabled {form.busy || discovery.loading || Boolean(discovery.error)}`
- [L108](../../../src/renderer/src/integrations/github/GitHubProjectSettings.tsx#L108) `FieldHeader "Default merge method"` `onReset {() => form.selectMergeMethod('squash')}`
- [L115](../../../src/renderer/src/integrations/github/GitHubProjectSettings.tsx#L115) `Select "Default merge method"` `onChange {(value) => value && form.selectMergeMethod(value)}` `disabled {form.busy || discovery.loading || Boolean(discovery.error)}`
- [L145](../../../src/renderer/src/integrations/github/GitHubProjectSettings.tsx#L145) `Tooltip "Turn on “Allow auto-merge” in the GitHub repository settings first."` `disabled {!unavailable}`
- [L150](../../../src/renderer/src/integrations/github/GitHubProjectSettings.tsx#L150) `SettingSwitch {label}` `disabled {form.busy || unavailable}` `onChange {form.setAutoMerge}`
- [L174](../../../src/renderer/src/integrations/github/GitHubProjectSettings.tsx#L174) `Select "Repository"` `onChange {form.selectRemote}` `disabled {form.busy}`
- [L190](../../../src/renderer/src/integrations/github/GitHubProjectSettings.tsx#L190) `FieldAction "Disconnect repository"` `disabled {form.busy || !reply.binding}` `onClick {() => void form.disconnect()}`
- [L218](../../../src/renderer/src/integrations/github/GitHubProjectSettings.tsx#L218) `FieldAction "Refresh repositories"` `onClick {onRefresh}` `disabled {form.busy}`
- [L240](../../../src/renderer/src/integrations/github/GitHubProjectSettings.tsx#L240) `RepositorySelect` `onRefresh {onRefresh}`
- [L257](../../../src/renderer/src/integrations/github/GitHubProjectSettings.tsx#L257) `Button Save settings` `loading {form.busy}` `disabled {form.busy || !form.ready}` `onClick {() => void form.save(true)}`
- [L298](../../../src/renderer/src/integrations/github/GitHubProjectSettings.tsx#L298) `Stack` `onBlur {(event) => { if (autoSave && !form.busy && !event.currentTarget.contains(event.relatedTarget)) form.requestSave() }}`
- [L305](../../../src/renderer/src/integrations/github/GitHubProjectSettings.tsx#L305) `RepositoryFormControls` `onRefresh {onRefresh}`
- [L346](../../../src/renderer/src/integrations/github/GitHubProjectSettings.tsx#L346) `Button Retry repository detection` `onClick {onRetry}`
- [L351](../../../src/renderer/src/integrations/github/GitHubProjectSettings.tsx#L351) `RepositorySettingsForm` `onSaved {onSaved}` `onRefresh {onRetry}`
- [L383](../../../src/renderer/src/integrations/github/GitHubProjectSettings.tsx#L383) `GitHubAccountDetails` `onRefresh {reload}`
- [L385](../../../src/renderer/src/integrations/github/GitHubProjectSettings.tsx#L385) `ProjectRepositorySettings` `onSaved {saved}` `onRetry {reload}`

## GitHubPublicationSummary.tsx

[Open source](../../../src/renderer/src/integrations/github/GitHubPublicationSummary.tsx)

- [L79](../../../src/renderer/src/integrations/github/GitHubPublicationSummary.tsx#L79) `Accordion` `hover:!bg-foreground-secondary/10`

## GitHubPublishModal.tsx

[Open source](../../../src/renderer/src/integrations/github/GitHubPublishModal.tsx)

- [L36](../../../src/renderer/src/integrations/github/GitHubPublishModal.tsx#L36) `Button` `disabled {action.busy || published || !preview.commits.length}` `loading {action.busy}` `onClick {() => void publish()}`
- [L51](../../../src/renderer/src/integrations/github/GitHubPublishModal.tsx#L51) `GitHubActionModal "Publish branch"`

## GitHubPullRequestPicker.tsx

[Open source](../../../src/renderer/src/integrations/github/GitHubPullRequestPicker.tsx)

- [L26](../../../src/renderer/src/integrations/github/GitHubPullRequestPicker.tsx#L26) `Select "Repository pull requests"` `disabled {disabled}` `onChange {onChange}`
- [L61](../../../src/renderer/src/integrations/github/GitHubPullRequestPicker.tsx#L61) `Button Open selected PR` `href {pr.url}`
- [L70](../../../src/renderer/src/integrations/github/GitHubPullRequestPicker.tsx#L70) `Button Link pull request` `disabled {busy || !pr.linkable}` `loading {busy}` `onClick {onLink}`
- [L105](../../../src/renderer/src/integrations/github/GitHubPullRequestPicker.tsx#L105) `Button Create a new PR for this task` `disabled {busy}` `onClick {onCreate}`
- [L134](../../../src/renderer/src/integrations/github/GitHubPullRequestPicker.tsx#L134) `PullRequestSelection` `onChange {setNumber}` `disabled {action.busy}`
- [L141](../../../src/renderer/src/integrations/github/GitHubPullRequestPicker.tsx#L141) `SelectedPullRequest` `onLink {() => void link()}`
- [L144](../../../src/renderer/src/integrations/github/GitHubPullRequestPicker.tsx#L144) `NewPullRequest` `onCreate {() => { props.onClose() props.onCreate() }}`
- [L175](../../../src/renderer/src/integrations/github/GitHubPullRequestPicker.tsx#L175) `Button Refresh PR list` `onClick {() => void refresh()}`
- [L178](../../../src/renderer/src/integrations/github/GitHubPullRequestPicker.tsx#L178) `Button Cancel` `onClick {props.onClose}`
- [L188](../../../src/renderer/src/integrations/github/GitHubPullRequestPicker.tsx#L188) `Modal "Find a pull request"` `onClose {props.onClose}`
- [L209](../../../src/renderer/src/integrations/github/GitHubPullRequestPicker.tsx#L209) `Button Link existing pull request` `onClick {() => setOpened(true)}`
- [L212](../../../src/renderer/src/integrations/github/GitHubPullRequestPicker.tsx#L212) `PullRequestPickerDialog` `onClose {() => setOpened(false)}`

## GitHubPullRequestTarget.tsx

[Open source](../../../src/renderer/src/integrations/github/GitHubPullRequestTarget.tsx)

- [L35](../../../src/renderer/src/integrations/github/GitHubPullRequestTarget.tsx#L35) `Select "Pull request target branch"` `onChange {setSelection}`
- [L46](../../../src/renderer/src/integrations/github/GitHubPullRequestTarget.tsx#L46) `input`

## GitHubReviewOverrideModal.tsx

[Open source](../../../src/renderer/src/integrations/github/GitHubReviewOverrideModal.tsx)

- [L12](../../../src/renderer/src/integrations/github/GitHubReviewOverrideModal.tsx#L12) `Modal "Open PR without review?"` `onClose {onClose}`
- [L28](../../../src/renderer/src/integrations/github/GitHubReviewOverrideModal.tsx#L28) `Button Cancel` `onClick {onClose}`
- [L31](../../../src/renderer/src/integrations/github/GitHubReviewOverrideModal.tsx#L31) `Button Continue without review` `onClick {onConfirm}`

## GitHubSetup.tsx

[Open source](../../../src/renderer/src/integrations/github/GitHubSetup.tsx)

- [L13](../../../src/renderer/src/integrations/github/GitHubSetup.tsx#L13) `Modal "Set up pull requests"` `onClose {onClose}`
- [L27](../../../src/renderer/src/integrations/github/GitHubSetup.tsx#L27) `GitHubProjectSettings` `onConfigured {onClose}`
- [L29](../../../src/renderer/src/integrations/github/GitHubSetup.tsx#L29) `Button Cancel` `onClick {onClose}`
- [L46](../../../src/renderer/src/integrations/github/GitHubSetup.tsx#L46) `Button Set up pull requests` `onClick {() => setOpened(true)}`
- [L49](../../../src/renderer/src/integrations/github/GitHubSetup.tsx#L49) `GitHubSetupDialog` `onClose {close}`

## GitHubSignIn.tsx

[Open source](../../../src/renderer/src/integrations/github/GitHubSignIn.tsx)

- [L43](../../../src/renderer/src/integrations/github/GitHubSignIn.tsx#L43) `Modal "Sign in to GitHub"` `onClose {onClose}`
- [L57](../../../src/renderer/src/integrations/github/GitHubSignIn.tsx#L57) `SignInTerminal` `onFinished {onCheck}`
- [L58](../../../src/renderer/src/integrations/github/GitHubSignIn.tsx#L58) `Button Check connection` `onClick {onCheck}`
- [L74](../../../src/renderer/src/integrations/github/GitHubSignIn.tsx#L74) `Button Sign in to GitHub` `onClick {() => setOpened(true)}`
- [L78](../../../src/renderer/src/integrations/github/GitHubSignIn.tsx#L78) `SignInDialog` `onClose {() => { setOpened(false) onCheck() }}` `onCheck {onCheck}`

## GitHubWorkItem.tsx

[Open source](../../../src/renderer/src/integrations/github/GitHubWorkItem.tsx)

- [L84](../../../src/renderer/src/integrations/github/GitHubWorkItem.tsx#L84) `GitHubStatusRow` `onRefresh {refresh}`
- [L95](../../../src/renderer/src/integrations/github/GitHubWorkItem.tsx#L95) `GitHubSetup` `onClose {() => void refresh()}`

## GitHubWorkItemControls.tsx

[Open source](../../../src/renderer/src/integrations/github/GitHubWorkItemControls.tsx)

- [L56](../../../src/renderer/src/integrations/github/GitHubWorkItemControls.tsx#L56) `ActionIcon {refreshLabel}` `onClick {() => void onRefresh()}`
- [L79](../../../src/renderer/src/integrations/github/GitHubWorkItemControls.tsx#L79) `GitHubStatusRow` `onRefresh {refresh}`
- [L103](../../../src/renderer/src/integrations/github/GitHubWorkItemControls.tsx#L103) `Button View pull request` `href {pr.url}`
- [L114](../../../src/renderer/src/integrations/github/GitHubWorkItemControls.tsx#L114) `Button` `disabled {Boolean(blocker)}` `onClick {onPublish}`
- [L130](../../../src/renderer/src/integrations/github/GitHubWorkItemControls.tsx#L130) `PrimaryAction` `onPublish {onPublish}`
- [L162](../../../src/renderer/src/integrations/github/GitHubWorkItemControls.tsx#L162) `Button Review and push changes` `disabled {Boolean(blocker)}` `onClick {onPublish}`
- [L199](../../../src/renderer/src/integrations/github/GitHubWorkItemControls.tsx#L199) `onPublished: (): void => { void refresh() void branch.refresh() }`
- [L212](../../../src/renderer/src/integrations/github/GitHubWorkItemControls.tsx#L212) `GitHubPublishModal`
- [L215](../../../src/renderer/src/integrations/github/GitHubWorkItemControls.tsx#L215) `GitHubReviewOverrideModal` `onClose {onClose}` `onConfirm {onOverride}`
- [L218](../../../src/renderer/src/integrations/github/GitHubWorkItemControls.tsx#L218) `GitHubCreatePullRequestModal`
- [L237](../../../src/renderer/src/integrations/github/GitHubWorkItemControls.tsx#L237) `Button Open PR without review` `disabled {!published}` `onClick {onClick}`
- [L272](../../../src/renderer/src/integrations/github/GitHubWorkItemControls.tsx#L272) `GitHubPullRequestPicker` `onLinked {() => void refresh()}` `onCreate {onPublish}`
- [L274](../../../src/renderer/src/integrations/github/GitHubWorkItemControls.tsx#L274) `SummaryActions` `onPublish {onPublish}`
- [L284](../../../src/renderer/src/integrations/github/GitHubWorkItemControls.tsx#L284) `ReviewOverrideAction` `onClick {onOverride}`
- [L286](../../../src/renderer/src/integrations/github/GitHubWorkItemControls.tsx#L286) `PublishedActions` `onPublish {onPublish}`
- [L306](../../../src/renderer/src/integrations/github/GitHubWorkItemControls.tsx#L306) `PublicationActions` `onPublish {() => setMode(published && !reply?.pullRequest ? 'pull-request' : 'publish')}` `onOverride {() => setMode('confirm-review-override')}`
- [L313](../../../src/renderer/src/integrations/github/GitHubWorkItemControls.tsx#L313) `PublicationFeedback` `onClose {() => setMode(null)}` `onOverride {() => setMode('unreviewed-pull-request')}`

## GitHubWorkItemSummary.tsx

[Open source](../../../src/renderer/src/integrations/github/GitHubWorkItemSummary.tsx)

- [L32](../../../src/renderer/src/integrations/github/GitHubWorkItemSummary.tsx#L32) `GitHubStatusRow` `onRefresh {refresh}`
- [L46](../../../src/renderer/src/integrations/github/GitHubWorkItemSummary.tsx#L46) `Button Open details` `onClick {() => show({ id: 'pull-request', title: 'GitHub Pull Request', content: <GitHubPullRequestPanel scope={scope} /> }) }`

## IssueBrowser.tsx

[Open source](../../../src/renderer/src/integrations/github/IssueBrowser.tsx)

- [L50](../../../src/renderer/src/integrations/github/IssueBrowser.tsx#L50) `Select "Issue state"` `onChange {(value) => setState(value as BrowserFilters['state'])}`
- [L58](../../../src/renderer/src/integrations/github/IssueBrowser.tsx#L58) `Checkbox "Assigned to me"` `onChange {(event) => setMine(event.currentTarget.checked)}`
- [L83](../../../src/renderer/src/integrations/github/IssueBrowser.tsx#L83) `form` `onSubmit {(event) => { event.preventDefault() onSearch({ query: query.current?.value.trim() ?? '', state, mine }) }}`
- [L92](../../../src/renderer/src/integrations/github/IssueBrowser.tsx#L92) `Button Search` `disabled {busy}`
- [L116](../../../src/renderer/src/integrations/github/IssueBrowser.tsx#L116) `ActionIcon "Previous Issue page"` `disabled {busy || page.page === 1}` `onClick {() => onPage(page.page - 1)}`
- [L125](../../../src/renderer/src/integrations/github/IssueBrowser.tsx#L125) `ActionIcon "Next Issue page"` `disabled {busy || !page.hasNext}` `onClick {() => onPage(page.page + 1)}`
- [L152](../../../src/renderer/src/integrations/github/IssueBrowser.tsx#L152) ``IconButton { issue.imported ? `Issue #${issue.number} is already imported` : `Preview Issue #${issue.number}` }`` `disabled {busy || issue.imported}` `onClick {() => onSelect(issue.id)}`
- [L182](../../../src/renderer/src/integrations/github/IssueBrowser.tsx#L182) `BrowserIssueRow` `onSelect {onSelect}`
- [L184](../../../src/renderer/src/integrations/github/IssueBrowser.tsx#L184) `BrowserPagination` `onPage {onPage}`
- [L198](../../../src/renderer/src/integrations/github/IssueBrowser.tsx#L198) `form` `onSubmit {(event) => { event.preventDefault() onPreview(input.current?.value ?? '') }}`
- [L212](../../../src/renderer/src/integrations/github/IssueBrowser.tsx#L212) `Button Preview` `disabled {busy}`
- [L260](../../../src/renderer/src/integrations/github/IssueBrowser.tsx#L260) `window.api.integrations.githubIssues .request action: 'browse'`
- [L331](../../../src/renderer/src/integrations/github/IssueBrowser.tsx#L331) `IssueReferenceInput` `onPreview {session.previewReference}`
- [L332](../../../src/renderer/src/integrations/github/IssueBrowser.tsx#L332) `BrowserSearch` `onSearch {session.search}`
- [L335](../../../src/renderer/src/integrations/github/IssueBrowser.tsx#L335) `BrowserResults` `onSelect {session.loadPreview}` `onPage {session.selectPage}`
- [L343](../../../src/renderer/src/integrations/github/IssueBrowser.tsx#L343) `LinkReview` `onClose {onClose}`
- [L358](../../../src/renderer/src/integrations/github/IssueBrowser.tsx#L358) `Select "Issue repository"` `disabled {session.busy}` `onChange {session.selectRepository}`
- [L367](../../../src/renderer/src/integrations/github/IssueBrowser.tsx#L367) `SelectedIssueContent` `onClose {props.onClose}`
- [L384](../../../src/renderer/src/integrations/github/IssueBrowser.tsx#L384) `Modal {workItemId ? 'Link GitHub Issue' : 'Import GitHub Issue'}` `onClose {onClose}`
- [L392](../../../src/renderer/src/integrations/github/IssueBrowser.tsx#L392) `IssueBrowserContent` `onClose {onClose}`
- [L408](../../../src/renderer/src/integrations/github/IssueBrowser.tsx#L408) `Button` `onClick {() => setOpened(true)}`
- [L415](../../../src/renderer/src/integrations/github/IssueBrowser.tsx#L415) `IssueBrowserModal` `onClose {() => setOpened(false)}`
- [L430](../../../src/renderer/src/integrations/github/IssueBrowser.tsx#L430) `Button GitHub Issues` `disabled {controls.busy}` `onClick {() => void controls.run({ action: 'refresh', projectId })}`

## useGitHub.ts

[Open source](../../../src/renderer/src/integrations/github/useGitHub.ts)

- [L21](../../../src/renderer/src/integrations/github/useGitHub.ts#L21) `window.api.integrations.github.request`
- [L31](../../../src/renderer/src/integrations/github/useGitHub.ts#L31) `setInterval`
- [L35](../../../src/renderer/src/integrations/github/useGitHub.ts#L35) `const onFocus = (): void => {`
- [L38](../../../src/renderer/src/integrations/github/useGitHub.ts#L38) `window.addEventListener 'focus'`
- [L39](../../../src/renderer/src/integrations/github/useGitHub.ts#L39) `window.api.integrations.github.onChanged`
- [L42](../../../src/renderer/src/integrations/github/useGitHub.ts#L42) `window.removeEventListener('focus', onFocus)`
- [L61](../../../src/renderer/src/integrations/github/useGitHub.ts#L61) `window.api.integrations.github.request`

## useGitHubBranchPublication.ts

[Open source](../../../src/renderer/src/integrations/github/useGitHubBranchPublication.ts)

- [L26](../../../src/renderer/src/integrations/github/useGitHubBranchPublication.ts#L26) `current.subscribe`

## useGitHubProjectForm.ts

[Open source](../../../src/renderer/src/integrations/github/useGitHubProjectForm.ts)

- [L81](../../../src/renderer/src/integrations/github/useGitHubProjectForm.ts#L81) `setTimeout`

## useGitHubRepository.ts

[Open source](../../../src/renderer/src/integrations/github/useGitHubRepository.ts)

- [L35](../../../src/renderer/src/integrations/github/useGitHubRepository.ts#L35) `window.api.integrations.github .request action: 'repository'`
- [L59](../../../src/renderer/src/integrations/github/useGitHubRepository.ts#L59) `const onFocus = (): void => {`
- [L62](../../../src/renderer/src/integrations/github/useGitHubRepository.ts#L62) `window.addEventListener 'focus'`
- [L65](../../../src/renderer/src/integrations/github/useGitHubRepository.ts#L65) `window.removeEventListener('focus', onFocus)`

## useGitHubSignInTerminal.ts

[Open source](../../../src/renderer/src/integrations/github/useGitHubSignInTerminal.ts)

- [L25](../../../src/renderer/src/integrations/github/useGitHubSignInTerminal.ts#L25) `window.api.terminal.onEvent`

## usePublicationReadiness.ts

[Open source](../../../src/renderer/src/integrations/github/usePublicationReadiness.ts)

- [L42](../../../src/renderer/src/integrations/github/usePublicationReadiness.ts#L42) `window.api.integrations.github .request action: 'preview'`
