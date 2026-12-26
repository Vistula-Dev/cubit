# Finding work and keeping your place

[Flow map](README.md) · [shell](evidence/shell.md) · [sidebar](evidence/sidebar.md) · [workbench](evidence/workbench.md) · [common](evidence/common.md)

Follow a first visit from the title bar to a saved view. For precise keys see [the shortcut table](../workbench-tabs.md#keyboard-shortcuts) and [menu definitions](../../src/renderer/src/components/workbench/workbenchCommandDefinitions.ts).

## NAV-01 Launch and restore

**Today** — The window reconstructs tabs, groups, active views, drafts and panel state alongside live records. Creation commands depend on readiness. A previously open view can return before its supporting data does. [Trace](evidence/shell.md#apptsx)

**Possible problem** — A restored title is a weak indication that the underlying Project is ready.

**Option** — Distinguish restoring, missing entity and empty account. Offer New Project and Explore an Idea on a genuinely empty desktop. Test cold launch and deleted records separately.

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

**Your decision** — Yes good idea

## NAV-06 Managing a Conversation

**Today** — Hover a row or focus its hidden management trigger to reveal Rename and Delete. Rename disables saving blank, unchanged or pending titles. Deleting uses confirmation and is disabled during starting or active work. Closing a tab only removes a view. [Trace](evidence/conversations.md#renameconversationmodaltsx)

**Possible problem** — Delete and Close are easy to conflate when the row and its tab share a title.

**Option** — Name the Conversation and retained work in confirmation. Keep the menu visible on selected rows and expose it by keyboard without hover.

**Your decision** —

## NAV-07 Search

**Today** — The sidebar Search field is read-only. Click it or press Enter or Space to launch the dialog. Go → Search or Ctrl+P/K opens a modal. Filter All, Project, Work Item or Conversation and toggle fuzzy matching over the preference. Local candidates compete with Conversation content snippets requested after 100 ms. Previous matches remain during the request. Preview delays closing for 350 ms while permanent open closes immediately. Reopening resets fuzzy matching to the saved preference. Click or Space previews, double-click or Enter keeps the focused result. [Trace](evidence/sidebar.md#searchmodaltsx)

**Possible problem** — Ideas are absent. A result list can change after the user starts choosing. A temporary fuzzy override resembles a saved preference.

**Option** — Add Ideas and a searching-content indicator. Keep selection anchored by ID, label temporary filters and test typing a second query before the first returns.

**Your decision** —

## NAV-08 Inbox and Account

**Today** — The footer offers a draggable Inbox and a disabled Account marked coming soon. Inbox opens a heading and placeholder sentence. Usage opens a separate popover. Real permission decisions live in Conversations. [Trace](evidence/sidebar.md#sidebarfootertsx)

**Possible problem** — An empty-looking Inbox can imply no pending work even when a Turn is waiting.

**Option** — Either explicitly label the placeholder or populate it from the same attention states as NAV-05. Each row should open the exact request and disappear after resolution.

**Your decision** —

## NAV-09 View selection

**Today** — Click a tab to focus it, double-click to promote it, Ctrl-click to toggle selection and Shift-click for a range. Right-click offers Keep Open for previews and close scopes for this tab, others, tabs to the right, the group or all tabs. The close icon appears on hover or keyboard focus. Middle-click or the close control requests closure. Pinning moves a tab forward and protects it during bulk closes. [Trace](evidence/workbench.md#workbenchtabstriptsx)

**Possible problem** — Selection, focus, permanence and pinning are four different properties with similar visual weight.

**Option** — Show selection count and exact close scope. Reserve the pin for protection and give preview promotion its own affordance.

**Your decision** —

## NAV-10 Moving views

**Today** — Drag along a strip to reorder, across groups to move, near an edge to split, or hold Ctrl to copy. Drag selected tabs together or use the group handle. Hovering a tab for 600 ms while dragging focuses it. Leaving clears the timer. Empty groups collapse. Overflow controls expose offscreen tabs. [Trace](../../src/renderer/src/components/workbench/workbenchDragHandlers.ts)

**Possible problem** — A small movement can turn a reorder into a split or change the active destination.

**Option** — Show a live placement outline with Move or Copy and number of views. Escape should restore the original focus, order and scroll.

**Your decision** —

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
