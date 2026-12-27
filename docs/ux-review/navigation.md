# Finding work and keeping your place

[Flow map](README.md) · [shell](evidence/shell.md) · [sidebar](evidence/sidebar.md) · [workbench](evidence/workbench.md) · [common](evidence/common.md)

Follow a first visit from the title bar to a saved view. For approved defaults see [NAV-16](#nav-16-shortcut-conflicts). For current keys see [the shortcut table](../workbench-tabs.md#keyboard-shortcuts) and [menu definitions](../../src/renderer/src/components/workbench/workbenchCommandDefinitions.ts).

## NAV-01 Launch and restore

**Today** — The window reconstructs tabs, groups, active views, drafts and panel state alongside live records. Creation commands depend on readiness. A previously open view can return before its supporting data does. [Trace](evidence/shell.md#apptsx)

**Possible problem** — A restored title is a weak indication that the underlying Project is ready.

**Option** — Distinguish restoring, missing entity and empty account. Offer New Project and Explore an Idea on a genuinely empty desktop. Test cold launch and deleted records separately.

**Related Inbox decision** — The [daily briefing](#nav-08u--daily-briefing) can open automatically on a new day. Preserve the restored workspace behind it.

**Your decision** — Great idea

## NAV-02 Application menus

**Today** — File creates entities, manages tabs and opens Settings. Edit routes undo, redo, cut, copy, paste and select all. View manages panels, layouts and Appearance. Go navigates, Run exposes Stop, Retry and Accept Implementation, Terminal manages shells. Hover switches an open menu, arrows traverse headings and Escape returns focus. Narrow space has a combined menu. [Trace](evidence/shell.md#topmenustsx)

**Possible problem** — Commands depend on the focused view. A disabled New Work Item gives little guidance when no Project is active.

**Option** — Put the resolved Project beside contextual commands and explain unavailable actions. Offer a Project chooser for creation from a neutral view.

**Your decision** — I like the option

**Keyboard decision** — Menus and the Command Palette share availability, safeguards and current bindings. See [NAV-16](#nav-16-shortcut-conflicts).

## NAV-03 Opening a row

**Today** — Click or Space requests a preview. Double-click or Enter requests a permanent tab. Each group has a replaceable preview. Dragging a supported sidebar row into the editor creates a separate permanent view. Opening from inside a preview promotes the source before opening or focusing its destination. Ordinary opens can reuse existing tabs. A delayed tooltip reveals the row label after 500 ms. [Trace](evidence/sidebar.md#sidebarnavigationrowtsx)

**Possible problem** — A second click elsewhere can appear to close the first document. Duplicate views can look like duplicate records.

**Option** — Give previews a visible Keep open action and distinct title treatment. Show the group of an already open record before duplicating.

**Your decision** — Valid option

## NAV-04 Expanding Projects

**Today** — The row opens the board. The adjacent chevron expands its Work Items independently. Left and Right collapse or expand rows with toggle handlers. Expanded groups persist. Hovering the stage icon exposes the lifecycle label. [Trace](evidence/sidebar.md#sidebarprojectstsx)

**Possible problem** — Opening and expanding have different targets. A gear or color alone gives no explanation of stage progression.

**Option** — Keep separate buttons with visible focus and announce item count and stage in the accessible name. Decide whether opening should also expand.

**Your decision** — Opening should expand but besides option is correct in its assessment

## NAV-05 Finding a Conversation

**Today** — Choose recent or grouped lists, expand a Project group, then open a title. Failure or pending permission takes precedence over starting or active, then an unseen latest message marks unread. Grouping and sidebar space also have Settings entries. [Trace](evidence/sidebar.md#sidebarconversationstsx)

**Possible problem** — An unread indicator can disappear behind a more urgent state. Group collapse can hide the only obvious signal.

**Option** — Aggregate distinct counts on collapsed Projects. Provide a filter for permission, failure and unread with the same ordering across windows.

**Related Inbox decision** — Use the same pending permission and failure state in [Inbox](#nav-08-inbox-and-account). Unread messages alone do not add to the bell count.

**Your decision** — Yes good idea

## NAV-06 Managing a Conversation

**Today** — Hover a Conversation row or focus its three-dot button with the keyboard. Open the menu to Rename or Delete. Rename disables Save for blank or unchanged titles and while saving. The [delete confirmation](../../src/renderer/src/app/WorkbenchNavigation.tsx) already names the Conversation. Delete is disabled while work starts or runs. Cubit also blocks deletion for an open Run or a Conversation belonging to an Idea. Closing a tab leaves the Conversation available in the sidebar.

**Possible problem** — “Delete Add dark mode?” leaves the user guessing whether deleting the chat also removes the code the agent wrote.

**Option** — For a Conversation with an associated Work Item and workspace, show “Permanently delete ‘Add dark mode’? This removes the Conversation history and its attachments from Cubit. Your Work Item, Git branch, worktree and file changes will remain. This cannot be undone.” Offer Cancel and Delete Conversation.

**Your decision** — Keep the current hover and keyboard access, rename validation and tab-closing behavior. Keep the existing deletion restrictions. Update the confirmation to name the Conversation, explain what will be permanently deleted and identify what will remain. Mention only the work and workspace resources that exist for that Conversation.

**Later decision** — Yes. **Archive** hides a Conversation from the sidebar, with **Undo**. Conversations of a Work Item are archived seven days after it is Done. Search still finds them. See [CMP-16](comparison.md#cmp-16-put-finished-conversations-away).

## NAV-07 Search

**Today** — The sidebar Search field is read-only. Click it or press Enter or Space to launch the dialog. Go → Search or Ctrl+P/K opens a modal. Filter All, Project, Work Item or Conversation and toggle fuzzy matching over the preference. Local candidates compete with Conversation content snippets requested after 100 ms. Previous matches remain during the request. Preview delays closing for 350 ms while permanent open closes immediately. Reopening resets fuzzy matching to the saved preference. Click or Space previews, double-click or Enter keeps the focused result. [Trace](evidence/sidebar.md#searchmodaltsx)

**Possible problem** — Searching “dark mode” can miss an Idea, briefly show snippets from an earlier query or open a long Conversation far from the matching message. Identically named items lack Project context.

**Option** — Make Search a single keyboard-accessible entry point for local work, with separate external and file modes.

**Your decision** — Approved all fourteen behaviors below. These describe the target experience. See [the complete search walkthrough](journeys.md#flow-10-find-work-across-cubit).

### NAV-07a Search dialog

Keep a separate dialog. Clicking the sidebar field, activating it with Enter or Space, choosing Go → Search or pressing Ctrl/Cmd+P puts focus in the query field. Reserve Ctrl+K on Windows for chords. Type `>` to switch to commands under [NAV-16](#nav-16-shortcut-conflicts).

### NAV-07b Local scope

All covers Projects, Work Items, Ideas and Conversations. Give each category its own filter. Include personal Ideas as well as Project Ideas. External services and repository files have separate modes.

### NAV-07c Searchable content

Match Project and Work Item names and descriptions, Idea titles and objectives, Specification text, Conversation titles and message content. Show a short highlighted excerpt when the match comes from the body.

### NAV-07d Fuzzy matching

Keep the fuzzy toggle. With it on, “drk md” can find “Add dark mode”. With it off, require the typed sequence together, ignoring case.

### NAV-07e Remember the toggle

Changing fuzzy matching in Search updates the same saved preference exposed in Settings. Reopening Search or restarting Cubit preserves the choice. Changing it in Settings updates Search too.

### NAV-07f Progressive results

Show local matches immediately. While message search is pending, show “Searching conversations…” and remove snippets belonging to the previous query. Ignore late replies. Preserve the selected result by identity as groups fill in. Show “No results” only after the relevant searches finish.

### NAV-07g Identify the result

Show type and parent Project. Give personal Ideas a Personal label. Show lifecycle or stage where relevant and recent activity for Conversations. Three Work Items called “Fix login” should be distinguishable before opening one.

### NAV-07h Group and rank

Group results by category with a count for each. Rank by relevance within each group. For example, an exact title match should precede a passing mention in a description.

### NAV-07i Keyboard navigation

Select the first available result automatically. Up and Down move through results, Enter opens the selection and Escape dismisses Search. Space previews a focused result. With the caret in the query, Space still types a space. Show these shortcuts in the dialog.

### NAV-07j Jump to the match

Opening a message match scrolls to the matching message and temporarily highlights the matched text. Provide previous and next occurrence controls. A title-only match opens the Conversation normally.

### NAV-07k Recent items

Show recently opened items when the query is empty, including after clearing it. Selecting a recent item follows the same opening rules as a search result.

### NAV-07l Preview and keep open

Keep click or Space on a focused result for preview and double-click or Enter for a permanent tab. Preserve the opportunity to double-click before the dialog dismisses.

### NAV-07m External search

Offer an explicit external scope for connected ClickUp tasks and GitHub Issues, including items not yet imported. Label the source and List or repository. Keep ordinary local queries local. Searching alone never imports, links or edits a task.

### NAV-07n Repository file search

Offer a separate file-search mode scoped to a Project or Work Item workspace. Show the workspace and relative paths so identical filenames can be distinguished. Opening a result uses the file preview.

## NAV-08 Inbox and Account

**Today** — The footer offers a draggable Inbox and a disabled Account marked coming soon. Inbox opens a heading and placeholder sentence. Usage opens a separate popover. Real permission decisions live in Conversations. [Trace](evidence/sidebar.md#sidebarfootertsx)

**Possible problem** — An empty-looking Inbox can imply no pending work even when a Turn is waiting.

**Option** — Use the bell for a quick check, a dedicated Inbox tab for managing work and a separate daily briefing for planning the day.

**Your decision** — Approved. Bring outstanding decisions from every Project into one Inbox. Support both quick actions and opening the original context. Resolve entries automatically. Keep Account grayed out because Cubit accounts are planned for a future release.

### NAV-08a through NAV-08c · Opening Inbox

Click the bell to open a compact popover without replacing the active editor. Show the actionable count, a short list with Project, Work Item or Idea, reason and waiting time, plus **Open Inbox** and **Daily briefing**. Open Inbox takes the user to the full tab. Go → Inbox, a dedicated keyboard shortcut and dragging the bell into an editor group also open the full view. Closing the popover returns focus to the previous work.

### NAV-08d through NAV-08f · Counts and resolution

Count unique outstanding actions across Projects. Two permission requests, one failed implementation, four unread messages and six successful syncs give a badge of **3**. Reading or closing Inbox leaves it at 3. Resolving one request in its Conversation reduces it to 2 in every window. A failed response leaves the request pending and explains what went wrong.

Derive pending entries from the underlying requests, workflow decisions and integration state. A resolved item leaves the pending lists automatically and remains available in Activity where appropriate. Recheck the source on restart. A request that expired while Cubit was closed must no longer offer approval.

### NAV-08g · Respond here or open the Conversation

Support both paths for the same permission request.

1. Expand the request in Inbox. Show the agent, Project, working directory, exact operation and scope of approval. Offer **Allow once**, **Allow for Run** when eligible and **Deny** using the same rules as the Conversation.
2. Choose **Open Conversation** to jump to the exact request, inspect the surrounding discussion and answer there.

If the context is incomplete, direct the user to the source before allowing approval. If another window has already answered, refresh the entry without sending a second answer.

### NAV-08h through NAV-08m · Three views of work

Open on actionable work. Use these three views in the full Inbox.

- **Needs attention** includes permission requests, failed Runs, failed checks, publication failures and external task conflicts. Offer the relevant recovery action, such as inspecting a failed check or comparing changed scope.
- **Awaiting decision** includes proposed plans, implementation changes, Review findings, eligible merges, Idea questions, Specifications and breakdowns awaiting human review. Open the plan, diff or decision in context before acceptance.
- **Activity** records informative events such as successful synchronization, completed operations and externally observed merges. Routine successes do not increment the badge. A new assignment or changed external task belongs in a pending view only when it requires action.

### NAV-08n through NAV-08r · Navigation and notifications

Open the precise source of each entry, including a message, failed check, PR, task conflict or Specification revision. Filter by Project and category and sort by priority or time. Retain unresolved work across restarts. Settings controls notification categories and optional OS notifications. Silencing an alert does not answer a permission request or advance a workflow.

**Later decision** — OS notifications start switched off. Entries can be put off with **Later**, and **Next: 4 left** leads to the next one after an answer. See [CMP-17](comparison.md#cmp-17-work-through-inbox) and [CMP-18](comparison.md#cmp-18-notifications).

**Project recovery** — Surface incomplete Idea attachment with a link to the created Project and Retry attachment. Resolve on confirmed attachment under [IDEA-02](ideas.md#idea-02-context).

### NAV-08s and NAV-08t · Account

Keep the disabled, grayed-out Account icon in the footer with an accessible “Account — coming soon” explanation. Reserve it for the future Cubit identity. Provide a separate connected-account overview in Settings showing integration and agent sign-in states with links to their respective controls.

### NAV-08u · Daily briefing

Build **Daily briefing** into Cubit around its own Work Items, Projects and agent activity. Show progress by Project. Include ClickUp and GitHub events only when linked to Cubit-managed work. Keep provider usage and trends alongside the task summary.

Make **Daily briefing** a separate view accessible from the Inbox popover and full tab. Automatically open it on a new day, configurable in Settings. It remains available on demand with automatic opening off. See [FLOW-11](journeys.md#flow-11-start-the-day) for the walkthrough.

- **Yesterday** shows completed work, merged PRs, failed or interrupted Runs and decisions still outstanding from the previous calendar day.
- **Today** shows current work, due tasks where dates are known, blockers and next decisions. Link each item to its source. Carry an unresolved action forward once, even if yesterday’s summary also mentions it.
- **AI usage and trends** shows each provider’s reported limits, used and remaining percentages, reset times and changes over comparable periods. Keep model-specific limits separate. Identify stale readings and missing history. Daily task counts and rolling quota windows cover different periods.

**Proposed timing and data rules** — Open once on the first foreground use of each local calendar day, including after an overnight session. Avoid interrupting typing or an approval dialog. Coordinate across windows. Retain timestamped usage readings by account, provider, limit group and window. Compare like periods and mark resets. A reset from 90% used to 5% used does not establish that consumption fell by 85 percentage points. Show “Not enough history” until a trend is supported.

## NAV-09 View selection

**Today** — Click a tab to focus it, double-click to promote it, Ctrl-click to toggle selection and Shift-click for a range. Right-click offers Keep Open for previews and close scopes for this tab, others, tabs to the right, the group or all tabs. The close icon appears on hover or keyboard focus. Middle-click or the close control requests closure. Pinning moves a tab forward and protects it during bulk closes. [Trace](evidence/workbench.md#workbenchtabstriptsx)

**Possible problem** — Select Login, Search and Theme. Dragging moves all three, but right-clicking Login and choosing Close currently targets only Login. The menu also leaves you to count which tabs a bulk close will affect. [Close targeting](../../src/renderer/src/components/workbench/workbenchActions.ts)

**Option** — Preserve the existing tab gestures. Make the selection visible and name the affected tabs or show their count before acting.

**Your decision** — Approved all 19 recommendations below. Prioritize the multi-selection menu, accurate bulk-close counts and a preview tooltip.

### Activation and previews

- **NAV-09a · Keep** — Single-click a tab to show its content in that group.
- **NAV-09b · Keep** — Single-click a sidebar record to preview it. Another preview can replace it in the same group. The first meaningful edit makes it permanent under [NAV-14](#nav-14-leaving-a-draft).
- **NAV-09c · Keep** — Double-click a sidebar record or preview tab to keep it open. Retain the Keep Open menu command. Ctrl+K then Enter keeps a preview open without pinning it.
- **NAV-09d · Keep** — Use italic titles for previews.
- **NAV-09e · Add** — Show the full title and “Preview tab. Double-click to keep open.” on hover or keyboard focus. Remove the preview hint once the tab is permanent.

### Pinning

- **NAV-09f · Keep** — Pinning makes a preview permanent and places it with the pinned tabs at the beginning of the strip. Keep the pin icon and sticky positioning.
- **NAV-09g · Keep** — Exclude pinned tabs from bulk closes and their affected counts, including Close Selected Tabs.
- **NAV-09h · Keep** — Allow an explicit single-tab close on a pinned tab without requiring an unpin first.

### Selecting and acting on several tabs

- **NAV-09i · Keep** — Ctrl-click or Cmd-click toggles individual tabs in the selection.
- **NAV-09j · Keep** — Shift-click selects a contiguous range in the same group.
- **NAV-09k · Keep** — Drag selected tabs together.
- **NAV-09l · Extend** — Right-clicking a member of a multi-selection offers Close Selected Tabs, Close Other Tabs, Pin Selected Tabs, Unpin Selected Tabs, Move Selected Tabs to Group, Move Selected Tabs to New Window and Copy Selected Tabs to New Window. Close Other Tabs preserves the selection and pinned tabs in that group.
- **NAV-09m · Add** — Show “3 tabs selected” when three are selected. Hide the counter when fewer than two are selected.
- **NAV-09n · Add** — Show the number of eligible tabs beside each bulk-close command. Close Others, Close to the Right and Close Group Tabs stay within the group. Close All spans the current window’s workspace groups.
- **NAV-09o · Add** — Disable commands with no eligible targets. For example, disable Close to the Right on the last tab.
- **NAV-09p · Refine** — Strengthen the selected-tab outline while retaining the active tab’s bottom border and background. Users should be able to identify both the visible tab and the complete selection.

### Closing and recovery

- **NAV-09q · Keep** — Middle-click or use the close button to close that individual tab, even if inactive. Keep the button available on hover and keyboard focus.
- **NAV-09r · Keep** — Reopen Closed Tab restores the most recently closed view from the existing history of up to 20 tabs.
- **NAV-09s · Keep** — Apply existing unsaved-change guards to individual and bulk closes. Preserve Save, Discard and Cancel where applicable. A failed save keeps the affected draft available. Follow [NAV-14](#nav-14-leaving-a-draft) for per-draft choices and recovery.

### Example to verify

Group 1 contains pinned Cubit, Login, Search and Theme. Group 2 contains pinned Inbox and Review. Select Login and Search in Group 1 and right-click Login. The counter shows **2 tabs selected**. Close Selected Tabs targets **2**, Close Other Tabs targets **1** (Theme), Close Group Tabs targets **3** and Close All targets **4**. Neither pinned tab is included. If Search has unsaved edits, choosing Close Selected Tabs must still respect its draft guard.

**Keyboard decision** — Ctrl+Tab switches by recent use within this group. Ctrl+PageDown advances by tab position. Both have reverse commands. See [NAV-16](#nav-16-shortcut-conflicts).

## NAV-10 Moving views

**Today** — Drag along a strip to reorder, across groups to move, near an edge to split, or hold Ctrl to copy. Drag selected tabs together or use the group handle. Hovering a tab for 600 ms while dragging focuses it. Leaving clears the timer. Empty groups collapse. Overflow controls expose offscreen tabs. [Trace](../../src/renderer/src/components/workbench/workbenchDragHandlers.ts)

**Possible problem** — A small movement can turn a reorder into a split or change the active destination.

**Option** — Show a live placement outline with Move or Copy and number of views. Escape should restore the original focus, order and scroll.

**Your decision** — I like the option although this is a nit, valid but a nit

## NAV-11 Layout and locks

**Today** — Arrange offers keyboard moves, group locking and single, two-column, two-row, three-column or grid layouts. Ordinary opens avoid locked groups where possible. Explicit drops can enter them. Resize by pointer or arrows, double-click to equalize, maximize to isolate a group. [Trace](evidence/workbench.md#workbenchgroupcontrolstsx)

**Possible problem** — A lock can look like read-only access. When every group is locked, Cubit can split the workspace before checking whether the requested tab already exists. Maximizing a group can also make the other groups look closed. [Tab placement](../../src/renderer/src/models/workbenchTabs.ts) · [Preset behavior](../../src/renderer/src/components/workbench/workbenchActions.ts)

**Option** — Explain what the lock controls, reuse open views before splitting, protect usable space and make restoring the layout a single visible action.

**Your decision** — Preserve the existing workbench conventions and adopt the refinements below. Prioritize lock clarity, predictable tab placement, visible restoration and equalizing all groups. Track saved layouts separately as future options.

### Layout presets

- **NAV-11a · Keep** — Offer Single Group, Two Columns, Two Rows, Three Columns and Grid (2 × 2).
- **NAV-11b · Keep** — When expanding the layout, preserve existing tab assignments. Let users populate the new groups.
- **NAV-11c · Keep** — When reducing the group count, move tabs from removed groups into the first remaining group. Preserve their content and drafts.
- **NAV-11d · Keep** — Retain empty groups created by a preset as destinations, including after a restart.

### Locking and tab placement

- **NAV-11e · Keep** — Retain Lock Group and Unlock Group in Arrange tabs. Route ordinary new tabs to the active unlocked group or the first available unlocked group.
- **NAV-11f · Keep** — Users can still edit, run agents, switch tabs, reorder, close and resize within a locked group.
- **NAV-11g · Keep** — Honor an explicit drag into a locked group.
- **NAV-11h · Add** — Show a tooltip on hover and keyboard focus. “New tabs open elsewhere. You can still edit here or drag tabs into this group.”
- **NAV-11i · Add** — Make the lock indicator an accessible Unlock Group button. Clicking it or activating it by keyboard unlocks the group immediately.
- **NAV-11j · Improve** — When every group is locked and a new view is needed, create a group automatically only if every resulting group remains usable. Otherwise offer Open in new window, Choose existing group or Cancel. Cancel preserves the layout and focus.
- **NAV-11k · Fix** — Look for an existing tab before allocating a group. Focus an existing match even inside a locked group. Preserve intentional duplication through explicit drag or copy.

### Resizing

- **NAV-11l · Keep** — Drag a divider to resize its adjacent regions.
- **NAV-11m · Keep** — With a divider focused, use Left and Right or Up and Down to adjust the split by five percentage points per keypress.
- **NAV-11n · Keep** — Double-click a divider to reset that split to 50/50.
- **NAV-11o · Add** — Offer Equalize Group Sizes in Arrange tabs. Distribute space evenly across groups where the layout allows, preserving the layout structure, locks and tab assignments.
- **NAV-11p · Add** — Display both percentages beside the divider during a drag, for example 70% / 30%. Hide them when dragging ends.

### Maximizing and restoring

- **NAV-11q · Keep** — Maximize Group temporarily hides other groups. Restore Group Sizes returns to the previous proportions. Keep the menu commands and use Ctrl+K then Ctrl+M. Follow [NAV-16](#nav-16-shortcut-conflicts) for focusing and moving groups versus moving tabs.
- **NAV-11r · Add** — While maximized, show the number of hidden groups and a one-click restore button in the tab strip. Include the shortcut in its tooltip.
- **NAV-11s · Keep** — Navigating to a tab in a hidden group transfers maximization to that group. Restoring still reveals the full layout.
- **NAV-11t · Clarify** — Explain the difference in the menus. Maximize Group temporarily hides other groups. Single Group combines all workspace tabs into one group and removes the previous splits.
- **NAV-11u · Keep** — Restore the workspace layout, group dimensions and locks across restarts.

### Future options for separate review

- **NAV-11v · Approved in [NAV-15](#nav-15-panels-and-focus)** — Named presets save group positions, proportions, locks, panel visibility and dimensions. Users choose the content.
- **NAV-11w · Evaluate separately** — Context-aware layouts could assign roles such as current Work Item, Implementation Conversation and Review, then populate them for a different Work Item. Automatic assignment of content remains a separate proposal.

### Examples to verify

1. Lock both the Kanban and Specification groups. Open the existing Specification from the sidebar. Focus should move there without creating a third group. Open a new Conversation in a narrow window and cancel the destination prompt. Both original groups should remain unchanged.
2. Start with three equal columns. Double-click the first divider to get 50% / 25% / 25%. Choose Equalize Group Sizes to return to three equal columns with the same tabs.
3. Maximize Implementation in a four-group grid. The strip should report three hidden groups. Navigate to the existing Kanban tab, then press Restore. All four groups should return at their previous sizes.

## NAV-12 Two views of one record

**Today** — Split commands copy the view. Split Editor in Group nests two views in one tab with orientation and join commands. Saved data is shared while scroll and drafts belong to each view. Joining guards the secondary draft. [Trace](evidence/workbench.md#workbencheditorstsx)

**Possible problem** — Rename “Fix login” in one pane and edit its description in another. Independent drafts can contain different versions of the same fields. A later save could overwrite the earlier edit. This is a risk identified in the [Work Item editor](../../src/renderer/src/components/workItems/useWorkItemEditor.ts), not a confirmed data-loss incident.

**Option** — Follow the [VS Code shared-document model](https://code.visualstudio.com/api/extension-guides/custom-editors). Give each view its own reading and editing position while sharing the content being edited.

**Your decision** — Approve all 23 behaviors below. Every view of the same editable document uses one live draft, including views in floating windows. Ordinary edits in Cubit appear immediately across views. Reserve conflict resolution for genuinely competing changes.

### Splitting and reading

- **NAV-12a · Keep** — Split Right and equivalent directional commands open the same record in another editor group with its own tabs and navigation.
- **NAV-12b · Keep** — Split Editor in Group shows the record twice inside one tab. Switching tabs hides both sides together.
- **NAV-12c · Keep** — Toggle between side-by-side and stacked views without losing edits or reading positions.
- **NAV-12d · Keep** — Join Editor in Group returns to a single view of the record.
- **NAV-12e · Keep** — Scroll each view independently. An edit or incoming message must not pull a reader away from an earlier passage.
- **NAV-12f · Keep** — Each view retains its own cursor and text selection. Updating another view must not steal keyboard focus.
- **NAV-12g · Keep** — Keep expanded sections, timeline filters, selected comparison revisions, collapsed board columns and supporting-panel selection local to each view. Each window retains its own layout.

### Shared editing

- **NAV-12h · Introduce** — Share live changes to Project fields within the same editing scope, Work Item fields, Idea objectives and titles, Specification drafts, breakdown drafts and linked task drafts. Show edits before blur or save. Distinct historical revisions remain separate and immutable. Sharing a draft does not publish it, approve it or change its save policy.
- **NAV-12i · Introduce** — Show the same unsaved state in every view of the draft. A failed save keeps the draft marked unsaved. A successful save clears the indicator only for the edits it actually saved.
- **NAV-12j · Introduce** — Share undo and redo history for edits to the same document. Undo from either view changes the same content in both. Scrolling and filtering remain independent.
- **NAV-12k · Introduce** — Keep the shared draft synchronized across Cubit windows. Moving or copying a view must not fork the draft. Detect conflicting revisions if a window falls behind.

### Conversations

- **NAV-12l · Introduce** — Share one composer draft per existing Conversation alongside its shared messages, streaming response, Run state and permission requests. Sending from either view submits once and clears the submitted text everywhere. On failure, restore it once without losing newer typing.
- **NAV-12m · Introduce** — Include queued attachments and skill mentions in the shared composer. Adding or removing one updates all views. Closing one view must not cancel an attachment still needed by another.
- **NAV-12n · Keep** — Two new Conversations without established identities have independent drafts, even in the same Project. Once a Conversation exists, additional views share its own draft.

### Closing and joining

- **NAV-12o · Preserve** — Closing one of several views leaves the draft in the remaining views. Skip a save prompt when the close cannot lose edits.
- **NAV-12p · Protect** — When the last view closes, apply the appropriate unsaved-change guard. Count remaining views across windows and evaluate bulk closures once per affected draft. Saving a composer draft must never send a message.
- **NAV-12q · Simplify** — Joining two sides that share one draft needs no extra save or discard prompt. Keep the draft and its unsaved state.
- **NAV-12r · Introduce** — Retain the focused side’s scroll position, cursor and selection after joining, including when the right or bottom side was active.

### Conflicts, recovery and performance

- **NAV-12s · Extend** — Detect external changes to authoritative data, including ClickUp tasks, GitHub Issues and externally edited settings JSON. Apply the same rule to repository files if file editing becomes available.
- **NAV-12t · Introduce** — Compare the local draft with the latest external version side by side. Let the user retain local edits, use the external version, combine changes or cancel. Preview the resolved content before saving or uploading.
- **NAV-12u · Enforce** — Prevent silent overwrites. Check the baseline again before writing. If it changed during comparison, preserve the draft and show the newer version. Keep external upload approval separate from local editing.
- **NAV-12v · Extend** — After restart, restore one unsaved draft per document and reconnect its views. Restore each view’s presentation separately. Recheck external versions before writing.
- **NAV-12w · Enforce** — Update only the controls and views that depend on the changed data. Typing in a title should update its field and dependent labels without redrawing unrelated panels or disturbing another editor.

### Examples to verify

1. Open a Work Item in two groups. Rename it on the left and edit its description on the right. Both edits should appear in both views before saving. Undo the description edit from the left. The title should remain and neither pane should jump.
2. Split a Specification inside one tab. Edit requirements on the left and acceptance criteria on the right. Join with the right side focused. Keep the acceptance criteria in view and save both edits in one new revision.
3. Copy an existing Conversation to a floating window. Add a file and mention a skill. Close the original view, restart and send from the remaining view. Expect one message with one copy of the attachment. Two unrelated new Conversation drafts must remain separate.
4. Add Microsoft sign-in to a linked task draft while a colleague adds two-factor authentication in ClickUp. Both Cubit views should retain the local draft. Compare the versions, combine both requirements and explicitly upload the reviewed result.

## NAV-13 Floating windows

**Today** — Drag a tab or group outside Cubit to move it, hold Ctrl to copy, or use the window commands in its menu. Cubit saves the destination, opens the window and removes moved views from the source on success. A blocking “Opening floating window” dialog appears during transfer. Sending a message or preparing attachments can prevent the transfer and require another attempt. Open windows restore their placement and receive live updates. [Trace](evidence/workbench.md#usetabdetachts)

**Possible problem** — The dialog doesn't say which views will move or stay. A user who drops a Conversation on a second monitor while a file is being prepared may have to repeat the drag. Closing the window gives no obvious way to bring its tabs back to the main window, and users may wonder whether their agent stopped.

**Option** — Identify the transfer, keep unrelated work available and make returning views, closing windows and quitting Cubit distinct actions.

**Your decision** — Approve all 29 behaviors below. Treat each window as an independent workspace for viewing the same underlying work. Apply [NAV-12](#nav-12-two-views-of-one-record) to shared drafts across windows.

### Moving and copying views

- **NAV-13a · Keep** — Drag a tab outside Cubit to move it into a new window at the drop location.
- **NAV-13b · Keep** — Hold Ctrl while dragging to copy the view. Show the copy indicator before the drop and leave the original open.
- **NAV-13c · Keep** — Offer **Move into New Window** from the tab menu.
- **NAV-13d · Keep** — Offer **Copy into New Window** alongside Move. Use Ctrl+K then O to copy the active view and leave its original open. Ctrl+Shift+W closes the focused window with the same safeguards as its close button. See [NAV-16](#nav-16-shortcut-conflicts).
- **NAV-13e · Keep** — Support moving or copying a whole group together. Preserve tab order and the active tab.
- **NAV-13f · Protect** — Carry unsaved text, attachments and view position through a move. Copies of the same document share its live draft and can scroll independently.
- **NAV-13g · Protect** — Save the destination and wait for it to confirm that the transferred views are ready before removing any moved originals.
- **NAV-13h · Recover** — If the destination fails, keep every original usable with its draft intact. Explain the failure and offer Retry without creating duplicate views.

### Slow transfers and attachments

- **NAV-13i · Change** — Replace the blocking dialog with progress such as “Moving 3 tabs to Review” or “Copying Login to a new window”. Disable only actions that conflict with the transfer.
- **NAV-13j · Change** — If a file is still being prepared, show which file is holding up the move and continue automatically when ready. On failure, offer to retry the file or remove it explicitly. Never silently omit it.
- **NAV-13k · Add** — Let the user cancel a pending transfer. Keep the source, draft and attachments intact. A late completion must never move the views after cancellation.

### Closing and returning

- **NAV-13l · Keep** — Closing a floating window closes its views. Running agents continue. Stopping a Run requires a separate action.
- **NAV-13m · Add** — Offer **Return to Main Window** beside **Close Window**. Keep the ordinary X predictable without asking where to send clean tabs on every close.
- **NAV-13n · Add** — Return one tab or the whole window. Reopen the main window if necessary and close the emptied floating window only after a successful transfer.
- **NAV-13o · Protect** — Check for unsaved changes only when the last view of a draft would close. Count views in every window, excluding all views being closed together.
- **NAV-13p · Change** — Use one dialog listing each affected draft once. Allow Save or Discard per draft, Return to Main Window to keep editing, or Cancel to leave the window intact. Keep unresolved drafts open if saving fails.
- **NAV-13q · Protect** — Saving a draft during close must never send a message or upload changes to an external task.

### Restoring windows and managing space

- **NAV-13r · Keep** — On restart, restore floating windows that were open at quit, including their tabs, placement and shared draft connections.
- **NAV-13s · Keep** — Leave explicitly closed windows closed on restart.
- **NAV-13t · Improve** — Recheck placement on restore and when displays change. Move or resize even a partially visible window if its title bar or controls are unreachable.
- **NAV-13u · Change** — Start a new floating window with a title bar, tabs, content, panel toggles and a visible Return action. Leave room for the work itself.
- **NAV-13v · Add** — Make the full sidebar, tools and terminal available on demand. Remember panel visibility separately for each window. See [NAV-15](#nav-15-panels-and-focus) for panel state, pins and focus.

### Working across existing windows

- **NAV-13w · Add** — Drag between existing windows. Drop on a tab strip to insert at the indicated position or near a content edge to split. Ctrl copies in either case.
- **NAV-13x · Add** — Provide keyboard-accessible **Move to Window** and **Copy to Window** menus listing existing destinations by name.
- **NAV-13y · Add** — List all open windows in one Window menu. Let users bring a chosen window to the front and recover windows stranded off-screen.
- **NAV-13z · Change** — Ordinary navigation reuses a matching view in the current window or opens one locally. Leave a matching view on another monitor undisturbed. Explicit Copy still creates another view.

### Main window and ongoing work

- **NAV-13aa · Change** — Closing the main window leaves other windows and agents running. Apply the existing active-work safeguards on explicit Quit or when closing the last window.
- **NAV-13ab · Add** — Provide **Open Main Window** from every floating window. Focus the main window if already open.
- **NAV-13ac · Add** — When closing a view hides a running agent, offer a subtle “Login tests are still running” notice with **Open** and **Dismiss**. Allow users to turn off these notices and suppress them when the Run is still visible elsewhere. Keep sidebar status and Inbox updates available.

### Examples to verify

1. Drag “Login” to a second monitor while screenshot.png is preparing. Continue working in another tab. The move should finish automatically once the file is ready. Repeat and cancel before preparation finishes. The draft and file should stay in the original window.
2. Ctrl-drag a Conversation into Review and type a reply there. Close Review. The unsent reply should remain in the main window without a prompt. Repeat with two unique drafts in Review and choose **Return to Main Window**. Both should remain editable and unsent.
3. Start login tests, then close the main window with Review still open. The tests should continue. Use **Open Main Window** from Review to check progress. Explicit Quit should still protect active work.
4. Quit with Review open on a second monitor and Logs explicitly closed. Unplug the monitor and restart. Review should return with reachable controls. Logs should stay closed.

## NAV-14 Leaving a draft

**Today** — Registered editors can intercept a close or preview replacement. Cubit waits 350 ms before asking about a modified preview so a double-click can open permanently. The shared dialog offers Cancel and Discard. Save appears only when every affected draft supports it, and becomes Upload if any requires upload. Saves run in sequence until one fails. A separate form close handler can bypass this protection, as in [Create Work Item](projects.md#item-02-draft-and-destination). Reopen Closed Tab restores a view. Closing an editor leaves background Runs alive. [Trace](evidence/workbench.md#usetabguardsts)

**Possible problem** — Escape can erase a new Work Item description even though closing a changed Project check asks first. Close All can give one choice for a local edit, a tracker update and a draft that cannot be saved yet. After a partial failure, it can be unclear which changes already went through.

**Option** — Preserve unfinished work locally, explain what each close would affect and let the user decide separately for each draft.

**Your decision** — Approve the 24 behaviors below across forms, dialogs, previews, tabs, splits and windows. Keep local recovery separate from creating records, saving official revisions, publishing updates, sending messages and starting execution. The later decision in [CMP-19](comparison.md#cmp-19-ask-first-or-offer-undo) sets one rule for **Undo** and questions in the whole application.

### Navigating and dismissing forms

- **NAV-14a · Keep** — Switch tabs or Projects and hide panels without prompting or forcing a save. Restore edits, cursor and scroll position on return.
- **NAV-14b · Add** — Show a visible unsaved indicator on modified tabs with an accessible label. Clear it when edits are saved or reverted to the original values.
- **NAV-14c · Change** — Promote a preview to a permanent tab on the first meaningful edit. A subsequent single-click can open another preview without displacing the edited tab. Focusing a field or scrolling leaves preview mode intact. See [NAV-09](#nav-09-view-selection).
- **NAV-14d · Standardize** — Close unchanged forms immediately. Apply the same protection to ×, Escape, Cancel and outside clicks wherever they dismiss a changed form. Dismissing the confirmation itself returns to editing.
- **NAV-14e · Add** — For a changed creation form, name the draft and offer **Discard**, **Save draft** and **Keep editing**. Save draft keeps even incomplete input locally without creating a record. Keep editing restores the exact field and selection.

### Closing an existing record

- **NAV-14f · Protect** — Check whether the last view of each draft would close, including all views in a bulk operation. If another view survives, close silently. Joining a split preserves the draft. Follow [NAV-12](#nav-12-two-views-of-one-record) and [NAV-13](#nav-13-floating-windows).
- **NAV-14g · Improve** — For unsaved edits to an existing local record, offer **Save**, **Discard changes** and **Cancel**. Name the record, type and Project, list changed fields and explain what discarding restores.
- **NAV-14h · Add** — Offer expandable **View changes** for substantial text edits. Compare saved and edited text without leaving the close dialog.

### Closing several tabs or windows

- **NAV-14i · Change** — Show one dialog with the number of closing tabs and distinct drafts requiring a decision. Group by type, identify each draft once and omit clean views from the decision list.
- **NAV-14j · Add** — Offer applicable choices per row. **Save** commits a local edit, **Keep draft** preserves unfinished work locally, **Discard** removes edits, **Keep open** excludes the item from closing and **Upload** explicitly updates the external service. Cancel abandons the close before applying choices. Preserve Return to Main Window for floating windows.
- **NAV-14k · Protect** — **Save all locally** must never upload, send, create or run anything. Retain incomplete work as drafts. Show counts for saves, retained drafts, discards and uploads before applying the selection. Require explicit approval for each external update.
- **NAV-14l · Recover** — Show completed, failed and pending outcomes by item. Keep unresolved drafts accessible. Retry only unresolved operations and verify uncertain remote outcomes before retrying. Never repeat a successful upload.

### External tasks and unsent messages

- **NAV-14m · Change** — For ClickUp, GitHub Issues and future trackers, default to **Keep draft**. Also offer **View changes**, **Discard**, **Cancel** and explicit **Upload** naming the destination and who can see the update.
- **NAV-14n · Add** — On reopening, label unpublished local changes and offer Review changes, Discard and Upload. Recheck the external version before upload and use [the conflict review](tasks.md#task-13-conflicts-and-pending-edits) when it changed.
- **NAV-14o · Preserve** — Automatically retain unsent Conversation text, attachments, skill mentions, model, reasoning effort and other composer choices. Close silently after successful persistence. If any part cannot be preserved, warn before closing and allow recovery. Never send on close.
- **NAV-14p · Add** — Mark Conversations containing unsent work with **Draft** in the sidebar. Reopen the same draft from that row. Clear the marker when sent or discarded.

### Validation, reopening and ongoing work

- **NAV-14q · Recover** — If Save fails, preserve every edit and explain the cause. Offer a specific action such as **Fix missing title** that returns to the editor, scrolls to the field, focuses it and shows the error. Allow Keep draft or explicit Discard. For storage failures, offer Retry and keep editing available.
- **NAV-14r · Clarify** — Reopen Closed Tab reconnects to a surviving live draft, restores a retained draft or shows the latest saved record. After explicit discard, reopen the saved version. Reopening a view never reverses a discard.
- **NAV-14s · Add** — Offer temporary **Undo** after discarding substantial text edits. Use 30 seconds as the proposed recovery window. Restore the text as a draft only on explicit Undo.
- **NAV-14t · Keep** — Closing a view leaves its agent working. Reopening reconnects to the same Run. Keep Stop separate and follow [NAV-13](#nav-13-floating-windows) for optional notices, sidebar status and Inbox updates.

### Crash and restart recovery

- **NAV-14u · Add** — Automatically persist substantial unfinished work locally as it changes, including creation forms, Specifications, composer drafts and unpublished tracker edits. Preserve incomplete input even when it fails submission validation.
- **NAV-14v · Protect** — Recovery copies must never create a Work Item, save a numbered Specification revision, publish a task, send a prompt or start an agent. Clear obsolete recovery copies after successful submission or explicit discard.
- **NAV-14w · Restore** — After an unexpected shutdown, restore the previous workspace and reconnect each draft once. Make retained creation drafts accessible through **Review drafts** even when their original dialog is closed.
- **NAV-14x · Explain** — On successful recovery, show a subtle count with **Review drafts**. Reserve a larger recovery dialog for missing attachments, conflicts or other items needing attention. Identify what was restored and what still needs action.

### Examples to verify

1. Write a new Work Item description without a title. Press Escape and choose Save draft. Reopen the draft after restart. The description should survive and no card should appear on the board.
2. Preview Authentication, edit its description and click Payments. Authentication should stay open with an unsaved indicator. Switch back and verify the cursor position.
3. Close six tabs including a clean Inbox, two Work Items, Settings, a ClickUp edit and an unsent prompt. Save one Work Item and Settings, discard the other Work Item and keep both remaining drafts locally. Expect no upload or message.
4. Save several edits with a missing title halfway through. Fix that field and retry. Previously completed saves should remain completed. Failed and pending edits should survive.
5. Discard a paragraph and reopen the tab. Expect the saved version. Choose Undo within the recovery window to retrieve the paragraph as an edit.
6. Interrupt Cubit with a Specification, a prompt with a file, an unpublished task edit and a new Work Item in progress. Recover four drafts without creating a revision, sending, uploading or creating a card.

**Keyboard decision** — Apply the same guards to shortcut and palette commands. Save All never uploads, sends or starts work. Close All respects pinned exclusions and per-draft decisions. See [NAV-16](#nav-16-shortcut-conflicts).

## NAV-15 Panels and focus

**Today** — Title bar controls and View toggle navigation, right support and terminal. Cubit saves panel sizes and visibility. The title reports the active context. The right sidebar follows the focused view and keeps separate supporting-tab sessions in memory. Terminals can start in a Work Item context, but existing groups are selected by Project. [Layout trace](evidence/shell.md#workbenchlayouttsx) · [Terminal behavior](tools.md#term-01-open-a-shell)

**Possible problem** — Click Payments to copy a sentence while reviewing Authentication. The same Changes panel can now show a different session.ts, while the terminal below can still be in the Authentication worktree. A user could review one implementation and test another without realizing it.

**Option** — Identify each tool’s workspace, let users pin a context and restore the place they were editing when a panel disappears.

**Your decision** — Approve all 21 decisions below. Users should be able to edit, monitor and run commands in different workspaces while seeing exactly which one each action affects.

### Panel identity and ownership

- **NAV-15a · Keep** — Independently toggle left navigation, right contextual tools and bottom terminal through the title bar, View menu and existing shortcuts. On Windows these are Ctrl+B, Ctrl+Alt+B and Ctrl+backquote. Ctrl+J toggles the bottom panel independently of which tool it contains. Ctrl+backquote targets Terminal specifically. Reflect visibility in the controls and explain when a terminal needs a Project.
- **NAV-15b · Keep** — Follow the active editor by default. Show Overview for a Project, Idea and Decisions for an Idea, GitHub Pull Request for a Work Item, and Changes, Files, Task context and available tools for Conversations. Include Implementation plans for linked Work Item Conversations.
- **NAV-15c · Add** — Above the tools, show the owning record and Project, plus type, identifier, workspace and branch where applicable. Clicking the title focuses or reopens that editor. Update identity and content together so old results never appear under a new owner.
- **NAV-15d · Add** — **Pin context** keeps the entire right sidebar attached to its owner across focus changes and editor closure. Clearly mark it Pinned and keep live updates flowing. **Follow active editor** releases it. If the record is deleted, explain and offer to resume following. Distinguish this from **Pin tab**, which affects only one supporting tab.

### Remembering and choosing tools

- **NAV-15e · Extend** — Remember open, selected and pinned tools, ordering, scroll, expanded folders and diffs, selected file and filters per editor view. Restore applicable state on restart and skip missing targets. Two views of one record can retain different reading positions.
- **NAV-15f · Configure** — In Settings → Appearance → Panels, default to **Automatically hide** when no contextual tools exist. Also offer **Keep visible** with an empty state and **Show workspace overview** with agents, approvals, usage and activity. Temporary hiding preserves manual visibility preferences. Never auto-hide a pinned context.
- **NAV-15g · Improve** — In the + menu, check open tools, focus an existing tool on selection and open other available tools. Show why unavailable tools are disabled. Closing removes only the view. Restore its state on reopen where possible. Offer **Restore default tools** and **Customize tools**.
- **NAV-15h · Add** — Settings → Appearance → Contextual tools defines default tools by content type for newly opened views. Respect availability and preserve existing custom arrangements.

### Resizing and keyboard focus

- **NAV-15i · Keep** — Preview resizing while dragging. Collapse below half the minimum and allow reversing in the same drag. Commit on release. Keep keyboard resizing in 16 px steps. Initial size / minimum / collapse threshold in pixels are 224 / 224 / 112 for navigation, 288 / 160 / 80 for right tools and 192 / 120 / 60 for terminal height.
- **NAV-15j · Improve** — Highlight dividers on hover and keyboard focus, use directional resize cursors and show “Release to hide” before committing collapse. Escape or cancelled dragging restores the previous size and visibility. Reopening restores the last useful size. Fit panels to window and display changes, preserving 320 px of editor width where possible.
- **NAV-15k · Add** — Double-click a panel divider to reset only that panel’s dimension to its default.
- **NAV-15l · Standardize** — Visibility toggles during typing, mouse resizing and background updates preserve editor focus. Explicit tool interaction can take focus. When hiding a focused panel or terminal, restore the previous editor or invoking control. Closing a preview returns to its source row and dismissing a dialog returns to its trigger. Fall back to the active editor if the target vanished. Keyboard resizing keeps focus on the divider.
- **NAV-15m · Add** — Provide **Focus Left Sidebar**, **Focus Right Sidebar**, **Focus Terminal**, **Focus Active Editor**, **Focus Next Workspace Region** and **Focus Previous Workspace Region** independently of visibility toggles.

### Terminal sessions

- **NAV-15n · Identify** — Label each session with shell, Project, Work Item or workspace, directory and branch when reliably known. Distinguish starting directory from verified current location after a directory change. If the terminal belongs elsewhere, name both contexts and offer **Open [workspace] terminal** or **Keep current**.
- **NAV-15o · Configure** — Settings → Terminal → Session switching defaults to **Follow active workspace** for dedicated worktrees, with Project root sessions for shared Project work. Also support **Follow active Project** and **Keep selected terminal**. Remember each scope’s selection. Switching editors must never change a shell’s directory or branch, move a command, interrupt a server or terminate a session.
- **NAV-15p · Add** — Pin an individual session to keep it available across navigation. Keep its actual workspace identity and mismatch indication visible. Unpin to resume the configured switching behavior.
- **NAV-15q · Clarify** — Give New, Maximize/Restore, Hide and Terminate session distinct controls and tooltips. Keep drag-to-maximize near the top. Restore returns to the previous dimensions. Hide preserves sessions and processes. Confirm termination of a known busy shell, naming the session and detected process. An idle shell can close immediately.

### Layouts and uninterrupted work

- **NAV-15r · Preserve** — Remember panel visibility and sizes, terminal maximization, pinned contexts, active editor group, selected terminal and prior focus independently per window. Restore available targets without assuming shell processes survived a restart. Follow [NAV-13](#nav-13-floating-windows) for new floating windows.
- **NAV-15s · Integrate** — In View → Workspace layouts, save, apply and manage named arrangements such as Development, Review and Writing. Include surrounding panels alongside [NAV-11](#nav-11-layout-and-locks) editor groups, proportions and locks. Leave document selection to the user.
- **NAV-15t · Add** — Zen Mode (Focus mode) uses Ctrl+K then Z to enter and Escape twice to exit under [NAV-16](#nav-16-shortcut-conflicts). It temporarily hides surrounding panels and maximizes the active group. Offer tab-strip hiding, comfortable centered prose width and suppression of nonessential notices. Keep important approvals accessible and provide a visible Exit focus action. Restore the exact previous layout and focus without overwriting preferences.
- **NAV-15u · Add** — View → **Reset panel sizes** restores default dimensions only. **Reset workspace layout** also restores default visibility and editor arrangement. Preserve open documents, drafts, terminal processes, running agents and named layouts in both cases.

### Examples to verify

1. Open Authentication and Payments side by side. Switch between their Changes tabs and check which session.ts is shown. Pin Authentication, focus Payments and close the Authentication editor. Its pinned changes should keep updating. Click the header to reopen it.
2. Filter Authentication files by “auth”, expand a folder and select oauth.ts. Switch to an Idea’s Decisions and back. Restart and check the same file, filter and reading position if the file still exists.
3. Resize the right sidebar to 360 px. Drag below 80 px, reverse, then press Escape. Expect 360 px. Collapse and reopen it to recover 360 px. Double-click its divider to restore 288 px.
4. Type half a prompt, inspect a file and hide the focused sidebar. Continue typing at the original caret. A background agent update must not redirect keyboard input.
5. Start a development server in Authentication, pin its shell and switch to Payments. Verify the mismatch notice. Open a Payments terminal and run tests there. The Authentication server should keep running.
6. Enter Zen Mode in a floating Specification window. Exit and check the exact prior layout. Reset panel sizes there and confirm the main window, unsaved text and saved layouts remain unchanged.

## NAV-16 Shortcut conflicts

**Today** — Ctrl+Shift+K begins a two-second workbench chord. The terminal also advertises it for Clear. Ctrl+Tab cycles views, Ctrl+digits targets groups and Ctrl+Alt+arrows moves focus. Text and terminal controls have their own handlers. [Trace](evidence/workbench.md#useworkbenchtabkeyboardts)

**Possible problem** — Ctrl+K opens Search before a VS Code user can finish a chord. Ctrl+Tab picks the adjacent tab even when the last editor used was elsewhere. Ctrl+Shift+W can match a tab close or terminate a terminal when the user expects to close the window.

**Option** — Adopt VS Code defaults for equivalent actions. Expose Cubit commands through the same command and shortcut system.

**Your decision** — Approve Levels 1–3. Follow VS Code’s platform defaults and behavior wherever a matching action exists. Level 4 remains optional. These decisions supersede conflicting shortcut proposals. **Today** still describes the reviewed build.

### Level 1 — Familiar defaults

- **NAV-16a · Align** — Use the [Windows keymap](https://code.visualstudio.com/shortcuts/keyboard-shortcuts-windows.pdf) for Windows and the corresponding VS Code defaults for macOS and Linux. Verify bindings on each platform and keyboard layout.
- **NAV-16b · Change** — Ctrl+Tab opens a [recent-editor switcher](https://code.visualstudio.com/docs/editing/getting-started/userinterface) for the active group. A quick press returns to the previous editor. Hold Ctrl and cycle in either direction, release to activate or Escape to cancel. Update history on activation. Preserve physical tab order.
- **NAV-16c · Change** — Reserve Ctrl+K for chords. Show subtle pending-key status and use [VS Code’s timeout](https://github.com/microsoft/vscode/blob/main/src/vs/platform/keybinding/common/abstractKeybindingService.ts). Escape, switching context or leaving the window cancels. Invalid continuations give brief feedback. Never execute against a newly focused record. Omit the large helper popup and timing preferences.
- **NAV-16d · Protect** — Match modifiers exactly. Remove the old Ctrl+Shift+K prefix and terminal Clear assignment. In a compatible code editor it deletes a line. Keep Clear available through the menu and palette with platform defaults.
- **NAV-16e · Preserve** — Respect [tab and pin rules](#nav-09-view-selection), [window lifetime](#nav-13-floating-windows) and [draft protection](#nav-14-leaving-a-draft) through all keyboard routes. Keep commands without matching defaults available through menus, search and rebinding.

#### Windows acceptance examples

“Then” means successive keypresses. Display the effective binding after customization.

| Keys                                           | Expected action                                         |
| ---------------------------------------------- | ------------------------------------------------------- |
| Ctrl+P                                         | Quick Open for records and content                      |
| Ctrl+Shift+P or F1                             | Command Palette                                         |
| Ctrl+comma / Ctrl+K then Ctrl+S                | Settings / Keyboard Shortcuts                           |
| Ctrl+Tab / Ctrl+Shift+Tab                      | Cycle recent editors in opposite directions             |
| Ctrl+PageUp / Ctrl+PageDown                    | Previous / next editor by position                      |
| Ctrl+Shift+PageUp / Ctrl+Shift+PageDown        | Reorder editor left / right                             |
| Ctrl+W or Ctrl+F4 / Ctrl+Shift+T               | Close editor / reopen closed editor                     |
| Ctrl+Shift+W                                   | Close focused window                                    |
| Ctrl+K then Ctrl+W / Ctrl+K then S             | Close All / Save All eligible local documents           |
| Ctrl+K then Enter                              | Keep preview open without pinning                       |
| Ctrl+1 through Ctrl+9 / Ctrl+backslash         | Focus numbered group / split editor right               |
| Ctrl+K then Ctrl+Arrow / Ctrl+K then Arrow     | Focus neighboring group / move the group itself         |
| Ctrl+K then Ctrl+M / Ctrl+K then O             | Toggle group maximization / copy editor into new window |
| Ctrl+B / Ctrl+Alt+B                            | Toggle primary / secondary sidebar                      |
| Ctrl+J / Ctrl+backquote / Ctrl+Shift+backquote | Toggle bottom panel / toggle terminal / create terminal |
| Ctrl+K then Z / Escape twice                   | Enter / leave Zen Mode                                  |

See [editor group and window actions](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/browser/parts/editor/editorActions.ts) and [panel conventions](https://code.visualstudio.com/docs/configure/custom-layout). A group move carries every tab in the group.

### Level 2 — Finding commands

- **NAV-16f · Add** — Share [Quick Open](#nav-07-search) with the Command Palette. Leading `>` selects command mode. Removing it returns to record search. Show categorized names, current bindings and availability. Arrow keys select, Enter runs the command and Escape returns focus to the invoker.
- **NAV-16g · Register** — Include creation and navigation, Inbox, daily briefing, model and harness selection, planning, implementation, review, usage, GitHub actions, layouts and terminal tools. Give Cubit-specific commands defaults selectively after conflict checks. Make unbound commands searchable and assignable.
- **NAV-16h · Unify** — Resolve the same target, availability and confirmation from menus, buttons, keyboard and palette. Explain unavailable actions in context. Show current bindings in menus and tooltips. Never bypass approvals, draft checks, publication, merge or termination safeguards.

### Level 3 — Keyboard configuration and dispatch

- **NAV-16i · Centralize** — Use one registry of stable command IDs, categories, handlers and availability. Resolve platform defaults and user overrides against current focus and state. Apply [VS Code keybinding rules](https://code.visualstudio.com/docs/configure/keybindings) with editable `when` conditions for editors, inputs, terminals, dialogs and Cubit-specific state such as an active Work Item or a running agent.
- **NAV-16j · Protect** — Dispatch at most one matching command. Keep modal actions inside the dialog and capture keys exclusively during shortcut recording. Preserve text editing, AltGr characters and IME composition. Guard against repeated close, launch or execution from held keys.
- **NAV-16k · Add** — Keyboard Shortcuts lists command, binding, condition and source. Search by name or recorded keys, filter custom rules and inspect all commands using the same binding. Double-click to record, Enter to accept or Escape to cancel. Allow extra bindings, removal, condition editing and reset to defaults.
- **NAV-16l · Explain** — Surface overlapping contexts and ambiguous prefixes before replacement. Allow mutually exclusive reuse such as Ctrl+PageDown in an editor versus a terminal. Show what an override displaces and let users cancel or choose another combination.
- **NAV-16m · Persist** — The graphical editor and editable `keybindings.json` share one set of overrides. Keep defaults separate so updates preserve customizations. Reflect valid edits in all command surfaces. Explain invalid entries without losing the last working setup.
- **NAV-16n · Route** — Follow [VS Code terminal routing](https://code.visualstudio.com/docs/terminal/advanced), including equivalents of `commandsToSkipShell`, `sendKeybindingsToShell` and `allowChords`. On Windows Ctrl+C copies a selection and otherwise sends interrupt. Ctrl+V pastes. Ctrl+PageUp and Ctrl+PageDown select terminal sessions when focused. Preserve shell input and platform exceptions. See [TERM-03](tools.md#term-03-keyboard-and-clipboard).

### Level 4 — Optional future work

- **NAV-16o · Defer** — Consider importing compatible VS Code rules with a report of unsupported commands and conditions, advanced condition expressions, keyboard troubleshooting logs and exportable profiles. Levels 1–3 do not require extension compatibility.

### Examples to verify

1. Arrange Authentication, Payments, Settings and Database in that order. Visit Authentication, Database, then Payments. Ctrl+Tab should return to Database. From Payments, Ctrl+PageDown should select Settings.
2. Start Ctrl+K in Authentication and switch to Payments. The status should disappear. Typing W in a text field must not close anything. Repeat while opening a modal.
3. Keep a preview with Ctrl+K then Enter. Verify it stays unpinned. Copy it with Ctrl+K then O and close the new window with Ctrl+Shift+W. The original and its shared edits survive.
4. Open the palette from Quick Open, find Start Planning and check the target. An unavailable action should explain why. An available action should use the same flow as its button.
5. Record a conflicting shortcut and cancel. Assign a valid alternative, check the menu, tooltip and JSON, then reset it. Verify Polish AltGr characters and IME input reach the active field.
6. In a Windows test shell, copy selected output with Ctrl+C. Clear the selection and interrupt a disposable foreground command with Ctrl+C. Verify terminal chords follow the selected routing policy.
