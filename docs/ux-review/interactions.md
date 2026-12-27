# What happens when I do this?

[Review guide](README.md) · [End-to-end flows](journeys.md)

Review the current behavior first. Each heading is an action to try. The text below describes the result inferred from the source and existing test specifications. These are not live test results. A behavior can work exactly as implemented and still deserve a change.

Write **Keep**, **Change**, **Unclear** or your preferred interaction under any action. Leave it blank if undecided. The Details link takes you to the related design discussion. Use the action ID when you want to distinguish two gestures covered by one discussion.

- [Imports and board movement](#imports-and-board-movement)
- [Linked tasks after import](#linked-tasks-after-import)
- [Finding work and arranging the desktop](#finding-work-and-arranging-the-desktop)
- [Projects and local editing](#projects-and-local-editing)
- [Ideas and delivery](#ideas-and-delivery)
- [Conversations and execution](#conversations-and-execution)
- [GitHub delivery](#github-delivery)
- [Preferences, providers and usage](#preferences-providers-and-usage)
- [Supporting tools and shared controls](#supporting-tools-and-shared-controls)

## Imports and board movement

### BOARD-01 · Connect ClickUp with a personal token.

Settings identifies the connected account. The Project still needs Lists. [Details](tasks.md#task-01-account-scope)

**Your notes** —

### BOARD-02 · Paste several List IDs or links separated by commas or spaces.

Duplicates collapse. An unsupported link blocks the batch. The control accepts up to 50 distinct Lists. [Details](tasks.md#task-02-connect-lists)

**Your notes** —

### BOARD-03 · Remove a connected List.

A confirmation opens from the row showing its ID and imported count. Cancel keeps the binding. [Details](tasks.md#task-03-remove-a-list)

**Your notes** —

### BOARD-04 · Load Issue repositories from remotes and choose one.

The Issues binding controls which repositories are available for import, independently of PR setup. [Details](tasks.md#task-04-connect-issue-repositories)

**Your notes** —

### BOARD-05 · Open a board with no matching source account and destination.

The local creation action is available. The dropdown omits unavailable import sources. [Details](projects.md#item-01-create-or-import)

**Your notes** —

### BOARD-06 · Connect both sources and reopen Work Item options.

Local creation, ClickUp import and GitHub Issue import are distinct choices. [Details](projects.md#item-01-create-or-import)

**Your notes** —

### BOARD-07 · Choose From ClickUp and paste a task URL or ID.

Loading retrieves a preview. No Work Item exists from that action alone. [Details](tasks.md#task-07-import-a-clickup-task)

**Your notes** —

### BOARD-08 · Choose GitHub Issues, select a repository and search by state, assignee and text.

Search returns pages of up to 30. Already imported rows are disabled. [Details](tasks.md#task-08-find-an-issue)

**Your notes** —

### BOARD-09 · Enter an Issue number or URL directly.

The lookup resolves a specific Issue in the selected repository without paging through search results. [Details](tasks.md#task-08-find-an-issue)

**Your notes** —

### BOARD-10 · Read an import preview and leave the ownership acknowledgement unchecked.

The confirmation stays disabled. Cancel leaves the board unchanged. [Details](tasks.md#task-09-import-versus-link)

**Your notes** —

### BOARD-11 · Acknowledge and choose Import reviewed task.

A new linked Work Item starts as an assisted draft in Backlog. The review closes on success. Its remote status does not choose the board column. [Details](tasks.md#task-09-import-versus-link)

**Your notes** —

### BOARD-12 · Start at an existing local Work Item and choose Link reviewed task.

The link belongs to the existing item. This path does not create another board card. [Details](tasks.md#task-09-import-versus-link)

**Your notes** —

### BOARD-13 · Press the board refresh button for one source.

Cubit reconciles linked work. A ClickUp assignment returned by discovery does not by itself become a new card. [Details](tasks.md#task-10-board-refresh)

**Your notes** —

### BOARD-14 · Create a local item without touching Assistance.

It starts in manual mode. Choosing a starting status determines its column. [Details](projects.md#item-03-assistance-versus-status)

**Your notes** —

### BOARD-15 · Choose Completed, turn Assistance on, then turn it off.

The status resets to Draft and locks while enabled. Turning Assistance off re-enables the picker and leaves Draft selected. [Details](projects.md#item-03-assistance-versus-status)

**Your notes** —

### BOARD-16 · Choose a different Project in the creation dialog and submit.

The new card belongs to the selected Project. The original board stays in view. [Details](projects.md#item-02-draft-and-destination)

**Your notes** —

### BOARD-17 · Compare a new import with a manually created draft.

Both can appear in Backlog with the draft badge. The gear indicates assistance, not which source supplied the task. [Details](projects.md#item-04-board-movement)

**Your notes** —

### BOARD-18 · Create a reviewed Idea batch and inspect the cards.

These items also start with Assistance enabled. The movement rule follows the mode across origins. [Details](projects.md#item-04-board-movement)

**Your notes** —

### BOARD-19 · Press and move a card beyond the eight-pixel drag threshold.

The drag preview starts. The original card becomes transparent during the drag. [Details](projects.md#item-05-click-or-drag)

**Your notes** —

### BOARD-20 · Drag a manual card above another in the same column and release.

The new order is submitted. The unchanged lifecycle adds no stage transition to the timeline. [Details](projects.md#item-04-board-movement)

**Your notes** —

### BOARD-21 · Drag a manual card from Backlog to In progress.

The board previews placement. A successful drop saves ordering and records the implementing lifecycle transition. Moving the card does not start an agent. [Details](projects.md#item-04-board-movement)

**Your notes** —

### BOARD-22 · Drag a newly imported assisted card from Backlog to In progress.

The board rejects the column change. The card returns to Backlog without an explanation at the drop target. [Details](projects.md#item-04-board-movement)

**Your notes** —

### BOARD-23 · Drag the same assisted card above another Backlog card.

The sorting UI can show motion, but the save handler skips assisted items. The new position does not persist. [Details](projects.md#item-04-board-movement)

**Your notes** —

### BOARD-24 · Open the imported draft, switch Assistance off and return to the board.

The mode saves immediately. Manual movement becomes available while the external link remains. [Details](projects.md#item-03-assistance-versus-status)

**Your notes** —

### BOARD-25 · Open an item after it has left Draft.

The Assistance switch is disabled. Returning to the board is separate from changing mode. [Details](projects.md#item-03-assistance-versus-status)

**Your notes** —

### BOARD-26 · Drag a manual item to Done.

The item receives the completed lifecycle. This gesture does not run Review or merge code. [Details](projects.md#item-04-board-movement)

**Your notes** —

### BOARD-27 · Cancel an in-progress drag.

The temporary ordering is cleared. No move is submitted by cancellation. [Details](projects.md#item-05-click-or-drag)

**Your notes** —

### BOARD-28 · Collapse a column, then expand it.

The compact column retains its expand control. The change concerns the board view, not the items’ lifecycle. [Details](projects.md#item-04-board-movement)

**Your notes** —

### BOARD-29 · Click, double-click, press Space or press Enter on a card.

Quick click and Space request preview. Double-click and Enter keep the view. A press of 300 ms or more can suppress click opening. [Details](projects.md#item-05-click-or-drag)

**Your notes** —

### BOARD-30 · Open Timeline and change Minimum event level.

The list starts at Info, filters the visible events and keeps chronological order. Expanding one entry reveals its details. [Details](projects.md#item-06-detail-and-history)

**Your notes** —

## Linked tasks after import

### LINK-01 · Change a linked title or description and move focus away.

The change stays in a remote edit draft. Upload is a separate action. [Details](tasks.md#task-12-edit-linked-content)

**Your notes** —

### LINK-02 · Open metadata for a ClickUp task and then for a GitHub Issue.

The shared editor exposes source-specific fields such as ClickUp priority and due date or Issue labels. Assignee options load separately. [Details](tasks.md#task-12-edit-linked-content)

**Your notes** —

### LINK-03 · Choose Discard before uploading edits.

Local draft changes are abandoned without requesting a remote update. [Details](tasks.md#task-12-edit-linked-content)

**Your notes** —

### LINK-04 · Refresh after another person has changed the remote content.

A changed baseline can block upload and prompt a reload. Pending edits expose their intended values and retry or discard actions. [Details](tasks.md#task-13-conflicts-and-pending-edits)

**Your notes** —

### LINK-05 · Choose a progress mapping, clear another and save.

The saved mapping authorizes the corresponding external update. The cleared event has no automatic update configured. [Details](tasks.md#task-05-map-progress)

**Your notes** —

### LINK-06 · Toggle the PR comment fallback near a ClickUp List and save.

The fallback applies across that Project’s Lists. A comment can notify watchers and assignees. [Details](tasks.md#task-06-pr-comment-fallback)

**Your notes** —

### LINK-07 · Inspect a task that is no longer assigned or has moved Lists.

Depending on availability, controls offer refresh, keep, destination routing or local archive. [Details](tasks.md#task-14-assignment-and-routing)

**Your notes** —

### LINK-08 · Confirm Unlink on a linked Work Item.

Cubit retains the Work Item and moves the previous link into its source history. The remote task is not deleted. [Details](tasks.md#task-15-unlink)

**Your notes** —

### LINK-09 · Choose several local items, a destination and Preview.

The preview shows outbound content. Only confirming publication requests creation. [Details](tasks.md#task-16-publish-local-work)

**Your notes** —

### LINK-10 · Reconcile an uncertain publication.

Cubit searches for a publication marker. Manual reconciliation accepts a verified external ID. [Details](tasks.md#task-17-unknown-publication-outcome)

**Your notes** —

### LINK-11 · Publish an Idea batch and inspect blocker links.

Creating tasks and connecting dependencies have separate outcomes. Already linked edges do not need another write. [Details](tasks.md#task-18-idea-batches-and-dependencies)

**Your notes** —

### LINK-12 · Resolve a ClickUp scope proposal.

The available actions depend on origin and pending edits. Attaching to an Idea, creating follow-up work, restoring and dismissing have different effects. [Details](tasks.md#task-19-scope-drift)

**Your notes** —

### LINK-13 · Preview ClickUp delivery and keep the current business status.

Posting evidence is possible without choosing a replacement status. [Details](tasks.md#task-20-delivery-evidence)

**Your notes** —

### LINK-14 · Leave a linked task open for more than five minutes without a successful sync.

The age indicator can flag stale data as the minute clock advances. That clock does not itself fetch new task content. [Details](tasks.md#task-11-freshness-and-limits)

**Your notes** —

## Finding work and arranging the desktop

### DESK-01 · Reopen Cubit with a saved layout.

Tabs, active views, splits and drafts restore. Restored tabs for deleted records are removed. [Details](navigation.md#nav-01-launch-and-restore)

**Your notes** —

### DESK-02 · Click a menu heading and move across adjacent headings.

The open menu follows the pointer. Arrow keys move between headings and Escape returns focus. [Details](navigation.md#nav-02-application-menus)

**Your notes** —

### DESK-03 · Make the window narrow.

The individual application menus can move into a combined menu. [Details](navigation.md#nav-02-application-menus)

**Your notes** —

### DESK-04 · Single-click one sidebar Project, then another.

The second preview can replace the first in the same group. [Details](navigation.md#nav-03-opening-a-row)

**Your notes** — Keep replaceable previews and italic titles. Add a tooltip explaining how to keep a preview open. [Approved tab behavior](navigation.md#nav-09-view-selection)

### DESK-05 · Double-click a row or press Enter, then preview something else.

The first view remains open as a permanent tab. [Details](navigation.md#nav-03-opening-a-row)

**Your notes** — Keep permanent opening by double-click or Enter. [Approved tab behavior](navigation.md#nav-09-view-selection)

### DESK-06 · Open a Work Item from inside a preview board.

The source preview is kept open before Cubit opens or focuses the destination. [Details](navigation.md#nav-03-opening-a-row)

**Your notes** —

### DESK-07 · Click the Project chevron instead of its name.

The nested list expands or collapses independently of opening the board. [Details](navigation.md#nav-04-expanding-projects)

**Your notes** —

### DESK-08 · Hover a truncated navigation label or a stage icon.

The row tooltip appears after a delay. The stage tooltip gives the lifecycle name. [Details](navigation.md#nav-04-expanding-projects)

**Your notes** —

### DESK-09 · Switch from Recent to Grouped conversations.

Rows reorganize under Projects. The grouping preference is also available in Settings. [Details](navigation.md#nav-05-finding-a-conversation)

**Your notes** —

### DESK-10 · Compare a new message with a pending permission request.

The attention indicator takes priority over working and unread indicators. [Details](navigation.md#nav-05-finding-a-conversation)

**Your notes** — Count pending actions independently of ordinary unread messages. See [Inbox](navigation.md#nav-08-inbox-and-account).

### DESK-11 · Hover a Conversation or tab to its management control.

The menu becomes visible. Rename and Delete are separate actions. Active or starting work disables deletion. [Details](navigation.md#nav-06-managing-a-conversation)

**Your notes** —

### DESK-12 · Click the sidebar search box or use Ctrl/Cmd+P or K.

A search dialog takes focus. The sidebar field itself is read-only. [Details](navigation.md#nav-07-search)

**Your notes** — Approved. Keep the dialog and Ctrl/Cmd+P. Reserve Ctrl+K for chords on Windows under [NAV-16](navigation.md#nav-16-shortcut-conflicts). Show recent items for an empty query. Group and rank local results with Project context. Support keyboard navigation and both preview and permanent tabs. See [NAV-07a](navigation.md#nav-07a-search-dialog), [NAV-07g](navigation.md#nav-07g-identify-the-result) through [NAV-07i](navigation.md#nav-07i-keyboard-navigation) and [NAV-07k](navigation.md#nav-07k-recent-items) through [NAV-07l](navigation.md#nav-07l-preview-and-keep-open).

### DESK-13 · Filter to Conversations and type a phrase.

Content search waits 100 ms. Previous matches can remain while the next response is pending. [Details](navigation.md#nav-07-search)

**Your notes** — Approved. Include Ideas and Specifications. Show pending searches, keep selection stable and jump to highlighted message matches. Keep remote tasks and repository files in separate scopes. See [NAV-07b](navigation.md#nav-07b-local-scope), [NAV-07c](navigation.md#nav-07c-searchable-content), [NAV-07f](navigation.md#nav-07f-progressive-results), [NAV-07j](navigation.md#nav-07j-jump-to-the-match), [NAV-07m](navigation.md#nav-07m-external-search), [NAV-07n](navigation.md#nav-07n-repository-file-search).

### DESK-14 · Toggle fuzzy matching, close and reopen Search.

The saved preference supplies the starting value again. [Details](navigation.md#nav-07-search)

**Your notes** — Approved. Keep fuzzy matching and persist changes through the shared Settings preference. See [NAV-07d](navigation.md#nav-07d-fuzzy-matching) and [NAV-07e](navigation.md#nav-07e-remember-the-toggle).

### DESK-15 · Open Inbox while a Conversation needs approval.

Inbox shows placeholder text. The actual request remains in the Conversation. [Details](navigation.md#nav-08-inbox-and-account)

**Your notes** — Click the bell for a quick popover. Open the full Inbox or daily briefing from there. Keep Account disabled and grayed out for the planned Cubit account. See [Inbox](navigation.md#nav-08-inbox-and-account).

### DESK-16 · Ctrl-click several tabs or Shift-click a range.

The tabs become a selection that can move together. [Details](navigation.md#nav-09-view-selection)

**Your notes** — Keep selection gestures and grouped dragging. Add a stronger outline, a multi-selection count and commands that act on the selection. [Approved tab behavior](navigation.md#nav-09-view-selection)

### DESK-17 · Pin a tab and use Close Others.

Pinned tabs stay at the front and survive bulk close. An individual close remains a separate command. [Details](navigation.md#nav-09-view-selection)

**Your notes** — Keep pinned tabs protected during bulk closes. Show affected counts excluding pinned tabs and disable empty commands. Allow explicit single-tab closure. [Approved tab behavior](navigation.md#nav-09-view-selection)

### DESK-18 · Hover or keyboard-focus the close control, or middle-click an inactive tab.

The close affordance becomes visible on hover or focus. Middle-click requests closure without first selecting the tab. [Details](navigation.md#nav-09-view-selection)

**Your notes** — Keep hover, keyboard focus and middle-click closure for the individual tab. [Approved tab behavior](navigation.md#nav-09-view-selection)

### DESK-19 · Drag a sidebar record that is already open into the editor.

A separate permanent view opens, even though ordinary navigation can reuse an existing tab. [Details](navigation.md#nav-10-moving-views)

**Your notes** —

### DESK-20 · Drag a tab along its strip, to an edge or with Ctrl held.

The position determines reorder or split. Ctrl requests a copy. Hovering another tab for 600 ms activates it. [Details](navigation.md#nav-10-moving-views)

**Your notes** —

### DESK-21 · Lock a group, then open a record normally and try an explicit drop.

Ordinary opens favor another group. A deliberate drop can still enter the locked group. [Details](navigation.md#nav-11-layout-and-locks)

**Your notes** — Approved. Keep editing and explicit drops available. Explain locking on hover or focus and allow direct unlocking. Reuse an existing tab before splitting. If every group is locked and space is tight, offer a destination choice. See [NAV-11](navigation.md#nav-11-layout-and-locks).

### DESK-22 · Drag a split divider, use its arrows or double-click it.

The first two resize adjacent groups. Double-click restores equal sizes. [Details](navigation.md#nav-11-layout-and-locks)

**Your notes** — Approved. Keep pointer and keyboard resizing. Double-click equalizes only the targeted split. Show percentages while dragging and add Equalize Group Sizes for the whole layout. See [NAV-11](navigation.md#nav-11-layout-and-locks).

### DESK-23 · Split inside a tab, edit both views and join them.

The two views can have different drafts. Joining protects the secondary edit and retains the primary view. [Details](navigation.md#nav-12-two-views-of-one-record)

**Your notes** — Share the draft, keep separate reading positions and join at the focused side without a redundant save prompt. See [NAV-12](navigation.md#nav-12-two-views-of-one-record).

### DESK-24 · Move a tab to a floating window, then compare Copy to window.

Move saves the destination before removing the source. Copy leaves both views available. Pending attachment work can delay transfer. [Details](navigation.md#nav-13-floating-windows)

**Your notes** — Preserve [shared drafts](navigation.md#nav-12-two-views-of-one-record). Try Move and Ctrl-copy into new and existing windows. Cancel during attachment preparation, retry a failed move and return the group to the main window. Check that no draft is lost or sent. See [NAV-13](navigation.md#nav-13-floating-windows).

### DESK-25 · Close an invalid edited Work Item and choose Save.

Validation can keep the view open. Discard and Cancel provide separate exits. [Details](navigation.md#nav-14-leaving-a-draft)

**Your notes** — For individual and bulk closes, choose per draft. Try Fix missing title, verify field focus and retry without repeating completed saves. See [NAV-14](navigation.md#nav-14-leaving-a-draft). [Approved tab behavior](navigation.md#nav-09-view-selection)

### DESK-26 · Drag a panel below half its minimum size, then reverse direction.

The panel snaps closed and can reopen during the same drag. [Details](navigation.md#nav-15-panels-and-focus)

**Your notes** — Verify Release to hide, reversal, Escape, size restoration, double-click reset and keyboard focus. See [NAV-15](navigation.md#nav-15-panels-and-focus).

### DESK-27 · Press Ctrl+Shift+K with editor focus and wait.

The workbench waits two seconds for a second key. Terminal focus has its own Clear shortcut. [Details](navigation.md#nav-16-shortcut-conflicts)

**Your notes** — Try Ctrl+K in the editor. Verify pending status, timeout, Escape and cancellation when switching focus. Test terminal routing and modal isolation separately. See [NAV-16](navigation.md#nav-16-shortcut-conflicts).

## Projects and local editing

### LOCAL-01 · Click the sidebar plus or File → New Project.

A centered dialog opens over the current workspace. [Details](projects.md#prj-01-entry-and-exit)

**Your notes** —

### LOCAL-02 · Open the color picker and select a swatch.

The form adopts the color. The saved Project uses it in its board title and divider. [Details](projects.md#prj-02-identity)

**Your notes** —

### LOCAL-03 · Browse for an existing repository and cancel the native picker.

Browsing alone does not create a Project. Create submits the selected local path. [Details](projects.md#prj-03-existing-repository)

**Your notes** —

### LOCAL-04 · Turn on new repository creation and type a Project name.

The parent comes from Settings. The generated folder name follows the Project name until manually edited. [Details](projects.md#prj-04-new-repository)

**Your notes** —

### LOCAL-05 · Switch repository modes after editing the path.

The location resets to the configured parent or blank and the custom folder name resets. [Details](projects.md#prj-04-new-repository)

**Your notes** —

### LOCAL-06 · Create a new repository successfully.

Git initializes without a commit or remote. The dialog closes and the previous view stays in front. [Details](projects.md#prj-05-initialization-and-retry)

**Your notes** —

### LOCAL-07 · Try an existing destination while creating a new repository.

The form stays open with an error so the path can be corrected. [Details](projects.md#prj-05-initialization-and-retry)

**Your notes** —

### LOCAL-08 · Open a board with a long description and choose Show more, then Show less.

Expansion changes within that tab. The saved description stays intact. [Details](projects.md#prj-06-board-to-details)

**Your notes** —

### LOCAL-09 · Select the board pencil and then the Project return control.

The pencil opens Project details in a tab. Return requests the board. [Details](projects.md#prj-06-board-to-details)

**Your notes** —

### LOCAL-10 · Rename a Project and move focus out of the editor.

Autosave trims the name. An empty name keeps an error and a guarded draft. [Details](projects.md#prj-07-save-boundaries)

**Your notes** —

### LOCAL-11 · Add a relative standards file, then remove its row.

The Project’s standards list changes. Removing the reference does not delete the file. [Details](projects.md#prj-08-standards-and-commits)

**Your notes** —

### LOCAL-12 · Edit a check command and close before saving.

A second dialog lets the user keep editing or discard. Submission needs both name and script. [Details](projects.md#prj-09-automated-checks)

**Your notes** —

### LOCAL-13 · Choose a workflow preset, then expand Inputs & approval.

The preset selection saves separately. The disclosure shows inputs, expected result and the human gate. [Details](projects.md#prj-10-prescribed-skills)

**Your notes** —

### LOCAL-14 · Search installed skills by source and refresh.

The catalog can include skills that a specific step cannot select. Step selectors restrict compatible choices. [Details](projects.md#prj-10-prescribed-skills)

**Your notes** —

### LOCAL-15 · Choose Delete Project and cancel confirmation.

The Project and its associated work remain. [Details](projects.md#prj-11-destruction)

**Your notes** —

### LOCAL-16 · Edit a local description and leave its editing area.

Local changes autosave. Opening a linked Conversation also waits for a successful save. [Details](projects.md#item-06-detail-and-history)

**Your notes** —

### LOCAL-17 · Choose Delete Work Item.

Confirmation names the loss of associated automation Runs. Cancel returns to the item. [Details](projects.md#item-07-delete-work-item)

**Your notes** —

## Ideas and delivery

### IDEA-01 · Create an Idea with only an objective.

A title is derived from the description and no Project is required. Editing later requires a title. [Details](ideas.md#idea-01-capture)

**Your notes** — Try global + and Project +. Verify description focus, local title fallback, Save returning to the previous task and Save & discuss opening an unsent composer. Resume a second draft without overwriting the first. See [IDEA-01](ideas.md#idea-01-capture).

### IDEA-02 · Choose Create project from Idea after a completed discussion.

Suggested defaults load into the Project dialog with new repository creation on. An active discussion or pending discovery can block this command. [Details](ideas.md#idea-02-context)

**Your notes** — Also try manual creation before a Turn. Verify AI suggestions require an explicit request and cannot overwrite a name edited during generation. See [IDEA-02](ideas.md#idea-02-context).

### IDEA-03 · Dismiss the suggested Project form and reopen it.

Edits are retained for the Idea. If creation succeeded but attachment failed, submission retries attachment using that Project. [Details](ideas.md#idea-02-context)

**Your notes** — Restart with a saved draft, then simulate successful creation and failed attachment. Retry from Inbox and verify only one Project exists. See [IDEA-02](ideas.md#idea-02-context).

### IDEA-04 · Choose a discussion from the title menu or start another.

The active discussion changes while the Idea retains its other Conversations. [Details](ideas.md#idea-03-discuss)

**Your notes** — Compare Shared and Independent modes. Switch chats and check each draft and reading position. See [IDEA-03](ideas.md#idea-03-discuss).

### IDEA-05 · Approach the discussion size limit.

A warning begins at 80,000 bytes. Above 100,000 bytes generation is blocked while existing revisions remain readable. [Details](ideas.md#idea-04-evidence-budget)

**Your notes** — Approved in [IDEA-04](ideas.md#idea-04-evidence-budget). Cross 100,000 bytes across two chats and verify that drafting remains possible after the UX rollout. Test automatic compaction and manual continuation separately. Preserve the earliest adopted decision and the unsent draft.

### IDEA-06 · Refresh suggestions and keep a finding or track a question.

Extraction can run automatically or on refresh. Keep finding saves a proposal. Track question accepts the suggested blocker flag. [Details](ideas.md#idea-05-extract-suggestions)

**Your notes** — Approved in [IDEA-05](ideas.md#idea-05-extract-suggestions). Compare saving with direct adoption, edit a blocker before tracking, confirm a cited answer and verify a failed refresh preserves the review position.

### IDEA-07 · Save a finding from a message, adopt it and then mark it unresolved.

The source is retained as the finding moves between decisions and review groups. [Details](ideas.md#idea-06-decide)

**Your notes** — Approved in [IDEA-06](ideas.md#idea-06-decide). Save a passage, adopt the proposal, return it to review and undo. Verify the evidence and ID survive. Revise it after saving a Specification and inspect affected work without changing it.

### IDEA-08 · Mark a question as blocking and choose Research.

Research opens a discussion path. The human answer and its edit dialog remain distinct controls. [Details](ideas.md#idea-07-resolve-questions)

**Your notes** — Verify the provider before sending, navigate back to the question and review the linked reply. A draft answer must leave the blocker active. See [IDEA-03](ideas.md#idea-03-discuss). Approved in [IDEA-07](ideas.md#idea-07-resolve-questions). Confirm the answer, follow the readiness link to the affected requirement and verify that skipping or deferring never silently clears a blocker.

### IDEA-09 · Generate a Specification directly from discussion.

Manually saving findings is optional. Generation produces a draft that can be edited before review. [Details](ideas.md#idea-08-generate-or-write)

**Your notes** — Check contributing discussion and message counts before generating. Switching the active chat must preserve the chosen sources. See [IDEA-03](ideas.md#idea-03-discuss). Approved in [IDEA-08](ideas.md#idea-08-generate-or-write). Open the workspace without triggering a request. Generate explicitly, edit during generation and apply only selected changes. Verify that applying a proposal neither saves a numbered revision nor marks it reviewed.

### IDEA-10 · Edit requirements, save and select two revisions.

A changed draft creates a numbered revision. The comparison shows the selected earlier and later versions. [Details](ideas.md#idea-09-save-and-compare)

**Your notes** — Approved in [IDEA-09](ideas.md#idea-09-save-and-compare). Save an incomplete working draft without creating a revision. Create one deliberately after validation. Compare live changes with the reviewed baseline, restore one criterion and verify historical approvals and accepted inputs stay intact.

### IDEA-11 · Attempt review after changing a question.

The review control can require an updated saved draft. Approval applies to a particular revision. [Details](ideas.md#idea-10-review-specification)

**Your notes** — Approved in IDEA-10. Approve the exact revision for drafting. Verify no provider, Work Item or Run starts. Recheck if the revision changed.

### IDEA-12 · Generate a breakdown and navigate tickets with the arrows.

One ticket is in focus. Hover shows its ID. Previous and Next stop at the ends. [Details](ideas.md#idea-11-draft-tickets)

**Your notes** — Approved in IDEA-11. Use the outline or keyboard to locate a stable ticket ID. Switching views preserves unfinished work. Test manual drafting offline.

### IDEA-13 · Enter editing and split or merge a ticket.

Merge requires a destination. Removing the only ticket is unavailable. Finishing editing and saving are separate controls. [Details](ideas.md#idea-11-draft-tickets)

**Your notes** — Approved in IDEA-11. Distinguish Duplicate from Split. Preview reassigned criteria and dependencies before a merge, then undo and verify identities and focus.

### IDEA-14 · Change references, exclusions, blockers or coverage and refresh the preview.

The preview reflects draft coverage. Validation errors can prevent review. [Details](ideas.md#idea-12-coverage)

**Your notes** — Approved in IDEA-12. Remove a prerequisite, inspect the affected chain and repair a missing criterion. A stale preview or unexplained gap cannot pass approval.

### IDEA-15 · Review a breakdown and create its local batch.

A Project is required. The batch creates linked local work and locks editing of that breakdown. Reconciliation is available afterward. [Details](ideas.md#idea-13-approve-and-materialize)

**Your notes** — Approved in IDEA-13. Preview the Project and exact count. Retry after a lost response and inspect the same IDs. Verify missing records before proposing repair. Publish separately.

### IDEA-16 · Review a newer Specification after work has been accepted.

Unstarted work can adopt a changed input. Started work has a follow-up path. [Details](ideas.md#idea-14-change-accepted-scope)

**Your notes** — Approved in IDEA-14. Compare accepted and reviewed scope. Inspect plan invalidation before adoption. Keep a started Run intact and preview a linked follow-up.

### IDEA-17 · Archive an Idea, open Archived ideas and reopen it.

Archived content remains accessible with editing restricted. Reopen returns it to active use. [Details](ideas.md#idea-15-archive-and-return)

**Your notes** — Approved in IDEA-15. Inspect active discussions and downstream work. Archive without cancelling linked Runs. Restore the same draft and location without restarting jobs.

## Conversations and execution

### CHAT-01 · Choose File → New Conversation with a Project focused.

A permanent Project Conversation view opens before the first message has an ID. A stage link instead opens the Work Item context. [Details](execution.md#chat-01-start-in-context)

**Your notes** —

### CHAT-02 · Open a Conversation and inspect model choices.

The view requests provider refreshes. The model and effort controls depend on available targets and the current stage. [Details](execution.md#chat-02-select-a-target)

**Your notes** —

### CHAT-03 · Select text and toggle bold, code or a list.

The editor displays formatted content. Copy as Markdown serializes it back to text. [Details](execution.md#chat-03-compose)

**Your notes** —

### CHAT-04 · Type a slash or dollar sign at a word boundary outside code.

Skill suggestions appear. Arrows move through choices, Enter or Tab inserts a mention and Escape dismisses the menu. [Details](execution.md#chat-04-mention-skills)

**Your notes** —

### CHAT-05 · Drop a file onto the composer.

A reading indicator appears. Ready files support preview and removal. Failed reads can be retried. [Details](execution.md#chat-05-attach)

**Your notes** —

### CHAT-06 · Change models with attachments already queued.

The files remain in the draft. The new target’s capabilities can prevent sending them. [Details](execution.md#chat-05-attach)

**Your notes** —

### CHAT-07 · Compare Idea discussion permissions with a governed Run.

Advisory discussion is restricted. The composer defaults to Allow all for a Run. Some runtimes show a command-policy warning on hover or focus. [Details](execution.md#chat-06-choose-access)

**Your notes** —

### CHAT-08 · Open the Worktree selector beside Branch.

The Worktree control lists only the current workspace. The adjacent Branch control offers actual branch choices. Hover reveals full values. [Details](execution.md#chat-07-choose-branch)

**Your notes** —

### CHAT-09 · Send a writable request to a known unowned branch.

A confirmation interrupts sending. Cancel leaves the draft in place. [Details](execution.md#chat-07-choose-branch)

**Your notes** —

### CHAT-10 · Press Shift+Enter in a list and then on an empty list item.

The first action continues the list and the second exits it. Plain Enter normally sends. [Details](execution.md#chat-08-send-and-recover)

**Your notes** —

### CHAT-11 · Send only ready attachments.

Cubit supplies “Please inspect the attached files.” as the prompt. [Details](execution.md#chat-08-send-and-recover)

**Your notes** —

### CHAT-12 · Type more text while an earlier send fails.

The original text returns before the newer text. Send errors appear below the composer. [Details](execution.md#chat-08-send-and-recover)

**Your notes** — Restore a failed send once in the shared composer, preserving newer typing in either view. See [NAV-12](navigation.md#nav-12-two-views-of-one-record).

### CHAT-13 · Scroll up during a response, then choose Scroll to latest.

The Conversation returns to the newest output. Turn errors appear with the affected Turn. [Details](execution.md#chat-09-read-output)

**Your notes** —

### CHAT-14 · Expand a pending permission request.

The action offers Allow once, Allow for Run when eligible and Deny. These choices concern the requested operation. [Details](execution.md#chat-10-permission-pause)

**Your notes** — Answer directly in Inbox with sufficient context or open the exact request in its Conversation. Clear it automatically after resolution. See [Inbox](navigation.md#nav-08-inbox-and-account).

### CHAT-15 · Close the tab while work runs, then reopen it.

Closing the view leaves work running. Stop interrupts the Turn and can leave a Run paused. [Details](execution.md#chat-11-stop-retry-and-quit)

**Your notes** — Close the window while another remains open. Verify the Run continues and the optional notice appears only if the Run is no longer visible. See [NAV-13](navigation.md#nav-13-floating-windows).

### CHAT-16 · Start planning from an assisted draft.

The editor saves first. Estimation and planning have distinct model targets. Confirming opens the returned Conversation. [Details](execution.md#run-01-start-planning)

**Your notes** —

### CHAT-17 · Inspect a completed estimate or retry a failed estimate.

Difficulty, model category, effort and uncertainty are separate fields. Retrying estimation is separate from accepting a plan. [Details](execution.md#run-02-estimate)

**Your notes** —

### CHAT-18 · Open the current plan and an accepted version.

The current proposal exposes acceptance. Historical versions retain their version numbers and timestamps. [Details](execution.md#run-03-plan-iterations)

**Your notes** —

### CHAT-19 · Accept a first plan and later accept a revision.

The first path requests an implementation target. A revision can reuse an existing idle Implementation Conversation and its target. [Details](execution.md#run-03-plan-iterations)

**Your notes** —

### CHAT-20 · Start implementation with a behind-only tracking branch.

The base can fast-forward before workspace creation. Work occurs on a dedicated branch and worktree. [Details](execution.md#run-04-workspace-and-dependencies)

**Your notes** —

### CHAT-21 · Attempt another governed Run while the execution slot is occupied.

The application-wide slot limits concurrent governed Runs even across Projects. [Details](execution.md#run-05-capacity-and-duration)

**Your notes** —

### CHAT-22 · Open the implementation change counts.

A diff can open in the supporting panel. Without workspace changes the acceptance button is disabled. [Details](execution.md#run-06-inspect-implementation)

**Your notes** —

### CHAT-23 · Accept implementation for the first time.

The Review model dialog opens. Confirming commits accepted work and starts the review process. [Details](execution.md#run-07-accept-and-review)

**Your notes** —

### CHAT-24 · Inspect Review while an automated check runs.

Check progress precedes agent assessment. Retrying Review and asking for implementation changes are separate actions. [Details](execution.md#run-08-checks-and-verdict)

**Your notes** —

### CHAT-25 · Generate a change prompt, edit it and close without sending.

Generation alone starts no implementation work. Sending the prompt resumes the existing Implementation Conversation. [Details](execution.md#run-09-return-to-implementation)

**Your notes** —

### CHAT-26 · Finish a completed Review in the current build.

Remote discovery chooses between opening PR details and accepting a local merge. The separate FLOW-05 annotation describes the desired Project setting. [Details](execution.md#run-10-finish)

**Your notes** —

## GitHub delivery

### GIT-01 · Open GitHub account settings and refresh.

The CLI can be missing, signed out or signed in. HTTPS push setup is separate from account sign-in. [Details](github.md#gh-01-sign-in)

**Your notes** —

### GIT-02 · Select a different Project repository.

The target resets and branch discovery runs for the new selection. The Project editor saves on blur. [Details](github.md#gh-02-detect-repository)

**Your notes** —

### GIT-03 · Open PR creation with only one available base branch.

The target appears as text. Multiple targets produce a searchable selector. [Details](github.md#gh-03-resolve-target)

**Your notes** —

### GIT-04 · Inspect default merge method and auto-merge.

Repository permissions limit methods. A disabled auto-merge switch can explain the host prerequisite on hover. [Details](github.md#gh-04-standing-merge-choices)

**Your notes** —

### GIT-05 · Create a task workspace with automatic branch publication enabled.

Publication can begin before a PR exists. This preference defaults on. [Details](github.md#gh-05-automatic-branch-publication)

**Your notes** —

### GIT-06 · Hover the shortened commit ID or truncated title.

The full value is available for inspection. Branch publication state can change as new local commits appear. [Details](github.md#gh-06-inspect-state)

**Your notes** —

### GIT-07 · Open Publish branch and inspect its preview.

The preview loads accepted commits. Empty, busy or already published previews prevent another submission. [Details](github.md#gh-07-publish-manually)

**Your notes** —

### GIT-08 · Find a pull request and choose an unrelated branch.

The picker explains why the candidate cannot be linked. Creating a PR is a separate choice. [Details](github.md#gh-08-find-or-link)

**Your notes** —

### GIT-09 · Create a draft PR when the approved commit has not been pushed.

Cubit publishes the approved head before requesting PR creation. The first step can succeed even if the second fails. [Details](github.md#gh-09-create)

**Your notes** —

### GIT-10 · Choose Open PR without review for an eligible implementation.

A separate confirmation opens. A PR opened through the exception is excluded from automatic merge. [Details](github.md#gh-10-review-override)

**Your notes** —

### GIT-11 · Leave the Project board open after a merge elsewhere.

Project sync can observe the merge on its 45-second cycle. Visibility and failed requests affect timing. [Details](github.md#gh-11-watch-for-changes)

**Your notes** —

### GIT-12 · Open the merge method dropdown for an eligible PR.

The choice applies to this merge. One permitted method disables the dropdown. [Details](github.md#gh-12-merge-method)

**Your notes** —

### GIT-13 · Enable GitHub auto-merge and then cancel it.

GitHub owns the waiting state. Cancelling leaves the PR open. [Details](github.md#gh-13-auto-merge-per-pr)

**Your notes** —

### GIT-14 · Compare closing an unmerged PR with merging one.

Observed merge completes the Work Item. External task updates have separate results. [Details](github.md#gh-14-downstream-completion)

**Your notes** —

## Preferences, providers and usage

### PREF-01 · Choose View → Appearance Settings.

The command uses the general Settings opener without explicitly selecting Appearance. A Diagnostics notice can open its specific tab. [Details](settings.md#set-01-find-a-setting)

**Your notes** —

### PREF-02 · Reset a preference and close Settings with unsaved edits.

The draft can be saved, discarded or kept open. A provider card has its own Save settings control. [Details](settings.md#set-02-save-or-reset-a-preference)

**Your notes** —

### PREF-03 · Change the default repository parent.

New repository forms use the new parent. Existing Projects keep their paths. [Details](settings.md#set-03-general-and-git)

**Your notes** —

### PREF-04 · Search available fonts with local discovery unavailable.

Built-in fonts and manual fallback entry remain available. [Details](settings.md#set-04-type-and-scale)

**Your notes** —

### PREF-05 · Change terminal font, cursor or scrollback settings.

Existing sessions can receive appearance changes without a shell restart. [Details](settings.md#set-05-terminal-appearance)

**Your notes** —

### PREF-06 · Change a stage model default and revisit an existing Conversation.

The existing Conversation retains its selected target. [Details](settings.md#set-06-model-defaults)

**Your notes** —

### PREF-07 · Apply automatic model recommendations and later use the manual action.

The automatic prompt fills unset steps. Manual application modifies the Settings draft for later saving. [Details](settings.md#set-07-recommendations)

**Your notes** —

### PREF-08 · Edit the settings file externally with a JSON draft open.

An intervening change blocks a stale save. Reload replaces the draft. [Details](settings.md#set-08-json-and-external-edits)

**Your notes** —

### PREF-09 · Choose Reset all saved data and read the confirmation.

The destructive action names local data, stopped sessions, restart and preserved repository files. Cancel leaves data intact. [Details](settings.md#set-09-erase-installation-data)

**Your notes** —

### PREF-10 · Leave the executable blank and choose Discover.

Cubit searches for an installation. Finding an executable and establishing readiness are separate operations. [Details](settings.md#prov-01-locate-a-runtime)

**Your notes** —

### PREF-11 · Choose Refresh status and models, Start or Stop.

A refresh can connect for inspection. Stop acts on the managed provider process. [Details](settings.md#prov-02-refresh-and-process-ownership)

**Your notes** —

### PREF-12 · Inspect Codex authentication and available models.

The local app-server supplies account and paged model data. A saved encrypted key and normal login are different credential modes. [Details](settings.md#prov-03-codex-and-chatgpt)

**Your notes** —

### PREF-13 · Refresh Claude Code after CLI sign-in.

The authentication check gates a built-in model alias list. Each alias is not individually tested by discovery. [Details](settings.md#prov-04-claude-code)

**Your notes** —

### PREF-14 · Refresh Antigravity.

Session setup supplies available models. The usage command is a separate read. [Details](settings.md#prov-05-antigravity)

**Your notes** —

### PREF-15 · Configure a local model through OpenCode and refresh.

Cubit shows models listed by the CLI. Local server setup happens outside this picker. [Details](settings.md#prov-06-opencode-and-local-models)

**Your notes** —

### PREF-16 · Collapse a provider group and reopen the model picker.

The grouping choice persists. Search and selected-model indication are independent. [Details](settings.md#prov-07-model-picker)

**Your notes** —

### PREF-17 · Open Usage and immediately click Refresh.

Busy, unhealthy or disabled providers can be skipped. A reading under 15 seconds old can be reused. [Details](settings.md#use-01-opening-usage)

**Your notes** — Keep quick Usage access and add limit trends to the daily briefing. See [Daily briefing](navigation.md#nav-08u--daily-briefing).

### PREF-18 · Inspect Codex limits during a Turn.

Account reads and runtime notifications can both update the displayed limits. [Details](settings.md#use-02-codex-limits)

**Your notes** —

### PREF-19 · Inspect Claude usage without sending a message.

A CLI control request reads available usage windows without starting a Conversation Turn. [Details](settings.md#use-03-claude-limits)

**Your notes** —

### PREF-20 · Compare Antigravity remaining fraction with the usage display.

The adapter converts remaining fraction to used percentage before the bar calculates remaining capacity. [Details](settings.md#use-04-antigravity-limits)

**Your notes** —

### PREF-21 · Hover a quota bar after a failed refresh.

The tooltip reports used and remaining percentages. A previous successful reading can remain visible. [Details](settings.md#use-05-read-the-bar)

**Your notes** —

### PREF-22 · Check for a Cubit update in a packaged installation.

An available update downloads in the background. Install becomes available after download. [Details](settings.md#upd-01-cubit-itself)

**Your notes** —

### PREF-23 · Inspect Update all under coding agents.

The action targets eligible outdated installations together. Individual cards also expose updates. [Details](settings.md#upd-02-coding-clis)

**Your notes** —

## Supporting tools and shared controls

### TOOLS-01 · Switch between a Project board, Work Item and Conversation.

The right side changes from board counts to PR context or Conversation tools according to focus. [Details](tools.md#tool-01-discover-supporting-views)

**Your notes** —

### TOOLS-02 · Add an already open supporting tool.

Its tab receives focus without creating another copy. Middle-click can close an inactive supporting tab. [Details](tools.md#tool-02-manage-supporting-tabs)

**Your notes** —

### TOOLS-03 · Open Agents in a Conversation.

The panel combines activities across Turns and displays the available Run state. [Details](tools.md#tool-03-task-context-and-agents)

**Your notes** —

### TOOLS-04 · Expand Pinned method, then a skill and captured file.

The details expose selection, dispatch evidence and saved content. Activation can remain unknown. [Details](tools.md#tool-04-pinned-method)

**Your notes** —

### TOOLS-05 · Expand a folder and select a text file.

Children load inline. A file opens in a scoped preview. Binary and over-2-MB previews return errors. [Details](tools.md#tool-05-browse-files)

**Your notes** —

### TOOLS-06 · Open an attachment from an earlier Turn.

The request identifies Conversation, Turn and attachment index. It reads the retained copy. [Details](tools.md#tool-06-view-attachments)

**Your notes** —

### TOOLS-07 · Choose Staged, Unstaged or Branch in Changes.

Branch requires a recorded base. Visible panels refresh every three seconds. A Turn diff is a separate snapshot. [Details](tools.md#tool-07-inspect-changes)

**Your notes** —

### TOOLS-08 · Enter localhost with a port and no scheme in Browser.

The address defaults to HTTP. History determines whether Back and Forward are available. [Details](tools.md#tool-08-embedded-browser)

**Your notes** —

### TOOLS-09 · Open the terminal in a Project with no existing session.

The first available shell can launch automatically. Shell selection determines new sessions. [Details](tools.md#term-01-open-a-shell)

**Your notes** — Check the selected workspace and directory. Switch Work Items with a pinned shell and verify the mismatch notice. See [NAV-15](navigation.md#nav-15-panels-and-focus).

### TOOLS-10 · Split a terminal, hide the panel and reopen it.

Hiding retains sessions. Closing a pane targets its shell. Maximize and Restore change only panel size. [Details](tools.md#term-02-select-split-and-close)

**Your notes** — Hide and restore a running server without interruption. Confirm only explicit termination ends its session. See [NAV-15](navigation.md#nav-15-panels-and-focus).

### TOOLS-11 · Hover a terminal URL and click with and without Ctrl or Cmd.

The hover hint describes the modifier needed to open the link in the system browser. [Details](tools.md#term-03-keyboard-and-clipboard)

**Your notes** —

### TOOLS-12 · Focus a sidebar divider and press Up or Down.

The split moves five percentage points within the 15–85% range. [Details](tools.md#ui-01-dividers)

**Your notes** —

### TOOLS-13 · Right-click a misspelled word.

The context menu offers available corrections. Dictionary changes require a persistent session. [Details](tools.md#ui-02-text-context-menu)

**Your notes** —

### TOOLS-14 · Move between a selected navigation row, a code block and an inline editor.

Hover and focus reveal different controls. The selected row retains its own visual state. [Details](tools.md#ui-03-hover-and-focus)

**Your notes** —

### TOOLS-15 · Copy a fenced code block and then copy its entire message.

The first action copies the code. The second copies the message as Markdown. [Details](tools.md#ui-04-reading-streamed-markdown)

**Your notes** —

### TOOLS-16 · Open Diagnostics after repeated failures.

Repeated errors are grouped within the session. The latest ten reports are retained. [Details](tools.md#ui-05-notices-and-diagnostics)

**Your notes** —

### TOOLS-17 · Save a diagnostic report or export Work Item evidence.

Saving creates a local artifact. Sharing is separate. Redaction is best effort and attachment contents are excluded. [Details](tools.md#ui-06-export-evidence)

**Your notes** —
