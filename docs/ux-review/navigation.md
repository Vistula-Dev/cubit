# Finding work and keeping your place

[Flow map](README.md) · [shell](evidence/shell.md) · [sidebar](evidence/sidebar.md) · [workbench](evidence/workbench.md) · [common](evidence/common.md)

Follow a first visit from the title bar to a saved view. For precise keys see [the shortcut table](../workbench-tabs.md#keyboard-shortcuts) and [menu definitions](../../src/renderer/src/components/workbench/workbenchCommandDefinitions.ts).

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

**Still open** — Should Archive let users hide a Conversation from the sidebar and restore it later?

## NAV-07 Search

**Today** — The sidebar Search field is read-only. Click it or press Enter or Space to launch the dialog. Go → Search or Ctrl+P/K opens a modal. Filter All, Project, Work Item or Conversation and toggle fuzzy matching over the preference. Local candidates compete with Conversation content snippets requested after 100 ms. Previous matches remain during the request. Preview delays closing for 350 ms while permanent open closes immediately. Reopening resets fuzzy matching to the saved preference. Click or Space previews, double-click or Enter keeps the focused result. [Trace](evidence/sidebar.md#searchmodaltsx)

**Possible problem** — Searching “dark mode” can miss an Idea, briefly show snippets from an earlier query or open a long Conversation far from the matching message. Identically named items lack Project context.

**Option** — Make Search a single keyboard-accessible entry point for local work, with separate external and file modes.

**Your decision** — Approved all fourteen behaviors below. These describe the target experience. See [the complete search walkthrough](journeys.md#flow-10-find-work-across-cubit).

### NAV-07a Search dialog

Keep a separate dialog. Clicking the sidebar field, activating it with Enter or Space, choosing Go → Search or pressing Ctrl/Cmd+P or Ctrl/Cmd+K puts focus in the query field.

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

### NAV-08s and NAV-08t · Account

Keep the disabled, grayed-out Account icon in the footer with an accessible “Account — coming soon” explanation. Reserve it for the future Cubit identity. Provide a separate connected-account overview in Settings showing integration and agent sign-in states with links to their respective controls.

### NAV-08u · Daily briefing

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
- **NAV-09b · Keep** — Single-click a sidebar record to preview it. Another preview can replace it in the same group.
- **NAV-09c · Keep** — Double-click a sidebar record or preview tab to keep it open. Retain the Keep Open menu command.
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
- **NAV-09s · Keep** — Apply existing unsaved-change guards to individual and bulk closes. Preserve Save, Discard and Cancel where applicable. A failed save keeps the affected draft available.

### Example to verify

Group 1 contains pinned Cubit, Login, Search and Theme. Group 2 contains pinned Inbox and Review. Select Login and Search in Group 1 and right-click Login. The counter shows **2 tabs selected**. Close Selected Tabs targets **2**, Close Other Tabs targets **1** (Theme), Close Group Tabs targets **3** and Close All targets **4**. Neither pinned tab is included. If Search has unsaved edits, choosing Close Selected Tabs must still respect its draft guard.

## NAV-10 Moving views

**Today** — Drag along a strip to reorder, across groups to move, near an edge to split, or hold Ctrl to copy. Drag selected tabs together or use the group handle. Hovering a tab for 600 ms while dragging focuses it. Leaving clears the timer. Empty groups collapse. Overflow controls expose offscreen tabs. [Trace](../../src/renderer/src/components/workbench/workbenchDragHandlers.ts)

**Possible problem** — A small movement can turn a reorder into a split or change the active destination.

**Option** — Show a live placement outline with Move or Copy and number of views. Escape should restore the original focus, order and scroll.

**Your decision** — I like the option although this is a nit, valid but a nit

## NAV-11 Layout and locks

**Today** — Arrange offers keyboard moves, group locking and single, two-column, two-row, three-column or grid layouts. Ordinary opens avoid locked groups where possible. Explicit drops can enter them. Resize by pointer or arrows, double-click to equalize, maximize to isolate a group. [Trace](evidence/workbench.md#workbenchgroupcontrolstsx)

**Possible problem** — Lock can be mistaken for read-only access. Maximizing conceals other groups.

**Option** — Use “Keep new tabs out” and show hidden group count with Restore. Test all groups locked and a deliberate drop.

**Your decision** —

## NAV-12 Two views of one record

**Today** — Split commands copy the view. Split Editor in Group nests two views in one tab with orientation and join commands. Saved data is shared while scroll and drafts belong to each view. Joining guards the secondary draft. [Trace](evidence/workbench.md#workbencheditorstsx)

**Possible problem** — A user may edit the same field in two views and assume both saves will merge.

**Option** — Display an edited-elsewhere notice with compare and reload. Test divergent drafts, join cancellation and persistence after relaunch.

**Your decision** —

## NAV-13 Floating windows

**Today** — Drag outside or use move or copy to window. A move records the destination before removing the source. Windows restore their own placement and share live updates. Sending a message can temporarily block transfer. [Trace](evidence/workbench.md#usetabdetachts)

**Possible problem** — A slow move can look like a copy. Closing a floating window can be mistaken for stopping work.

**Option** — Mark transfer pending and identify the destination. On failure retain the source. Offer Return to main window alongside Close.

**Your decision** —

## NAV-14 Leaving a draft

**Today** — Registered tab guards can save, discard or cancel a close. Reopen Closed Tab restores a closed view. Forms with their own close handlers can clear values independently. Closing an editor leaves background Runs alive. [Trace](evidence/workbench.md#usetabguardsts)

**Possible problem** — The same X can mean hide, discard or request confirmation depending on the surface.

**Option** — Adopt one dirty-form rule across dialogs, previews, splits and windows. Name the drafts affected before a bulk close. Never promise that reopening recovers discarded text.

**Your decision** —

## NAV-15 Panels and focus

**Today** — Title bar controls and View toggle navigation, right support and terminal. Resize handles alter available space. Dragging below half the panel minimum snaps it shut and reversing during that drag can reopen it. Supporting sections depend on the focused content and can have their own tabs. The title reports workspace context. [Trace](evidence/shell.md#workbenchlayouttsx)

**Possible problem** — Switching groups can change the meaning of an already open panel without moving the pointer.

**Option** — Repeat the owning record and workspace above contextual tools. Preserve per-context selection and return keyboard focus to the invoker when hiding a panel.

**Your decision** —

## NAV-16 Shortcut conflicts

**Today** — Ctrl+Shift+K begins a two-second workbench chord. The terminal also advertises it for Clear. Ctrl+Tab cycles views, Ctrl+digits targets groups and Ctrl+Alt+arrows moves focus. Text and terminal controls have their own handlers. [Trace](evidence/workbench.md#useworkbenchtabkeyboardts)

**Possible problem** — The same sequence can be interpreted differently depending on focus.

**Option** — Show a pending-chord hint and scope shortcuts in menus. Test editor, terminal, text input and modal focus before choosing a replacement for Clear.

**Your decision** —
