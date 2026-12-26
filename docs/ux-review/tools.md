# Supporting views, terminal, shared controls and recovery

[Flow map](README.md) · [workspaceTools](evidence/workspaceTools.md) · [terminal](evidence/terminal.md) · [common](evidence/common.md) · [diagnostics](evidence/diagnostics.md) · [workbench](evidence/workbench.md) · [shell](evidence/shell.md)

Start with [supporting sections](../../src/renderer/src/app/workbenchSupportingSections.tsx), [workspace reads](../../src/main/repository/WorkspaceToolsService.ts), [terminal sessions](../../src/renderer/src/components/terminal/useTerminals.ts) and [shared styling](../../src/renderer/src/assets/main.css).

## TOOL-01 Discover supporting views

**Today** — Project board → Overview shows per-column counts. Work Item → GitHub Pull Request. Conversation → changes, files, task context and eligible plans. The add menu offers optional Browser, PR and Agents tabs. Missing Project or Conversation can disable an entry with a reason. Ideas register their own sections. [Trace](evidence/shell.md#workbenchsupportingsectionstsx)

**Possible problem** — A tool available in one view can seem gone after a tab switch. Overview counts can look like filters.

**Option** — Show the owner above the panel and keep unavailable tools discoverable with requirements. Decide whether selecting a count should reveal that column.

**Your decision** —

**Related decision** — Show the owner above contextual tools. Follow the active editor by default and allow pinning the whole context. See [NAV-15](navigation.md#nav-15-panels-and-focus).

## TOOL-02 Manage supporting tabs

**Today** — Open the section menu and choose a tool. Adding an already open tool selects it. Drag reorders tabs without changing the active panel. Middle-click closes even an inactive supporting tab. Left and right overflow controls scroll the strip. Closing support tabs keeps the workspace mounted. Opening a file, attachment, plan or diff can put a new view in the support area. [Trace](evidence/shell.md#supportingpaneltabstsx)

**Possible problem** — A click in the main editor can change a distant pane that was collapsed or scrolled.

**Option** — Reveal and focus the destination with a brief source indication. Offer Back to originating message and preserve the previous tool when opening a preview.

**Your decision** —

**Related decision** — Distinguish Pin tab from Pin context. Remember tool state per view and offer configurable defaults for new views. See [NAV-15](navigation.md#nav-15-panels-and-focus).

## TOOL-03 Task context and Agents

**Today** — Task context exposes access, Run state, repository, branch and model when available and opens the Work Item. Agents flattens Turn activities and shows current Implementation or Review Run status. An empty panel reports absence of activity. [Trace](../../src/renderer/src/components/conversations/AgentsPanel.tsx)

**Possible problem** — “Agents” can suggest a fleet or dispatch control. Historical activity can obscure the one request awaiting input.

**Option** — Group by Turn, distinguish current from historical and link to the request in its Conversation. Consider “Activity” if no management actions are intended.

**Your decision** —

## TOOL-04 Pinned method

**Today** — When skills were selected, expand Pinned method to inspect slot, preset revision or manual selection. Expand a skill for path and digest, then captured files for their content. The disclosure distinguishes explicitly dispatched from unconfirmed and warns activation is unreported. [Trace](evidence/conversations.md#conversationmethodtsx)

**Possible problem** — An installed or selected badge can be interpreted as proof the harness followed a method.

**Option** — Use distinct selected, dispatched and activation unknown labels at the Turn level. Surface capture failures without hiding available provenance.

**Your decision** —

## TOOL-05 Browse files

**Today** — Expand directories to query their children, sorted folders first then by name. Refresh increments the tree revision. Pick a file to open a scoped preview. Paths resolve inside the workspace. Symlinks and .git are excluded. Binary and over-2-MB previews return errors. [Trace](evidence/workspaceTools.md#workspacefilestsx)

**Possible problem** — An omitted file can look deleted. The same relative path may exist in multiple worktrees.

**Option** — Show the root and exclusions, retain expanded folders on refresh and name the unsupported type or size. Test identical paths in two Work Items.

**Approved for global Search** — Use the separate file-search mode to find and preview a file in its workspace. [NAV-07n](navigation.md#nav-07n-repository-file-search)

**Your decision** —

## TOOL-06 View attachments

**Today** — Files also lists Conversation attachments. Selecting one requests content by Conversation, Turn and index and opens a preview. This differs from a queued pre-send file in [CHAT-05](execution.md). [Trace](evidence/conversations.md#conversationsidepanelstsx)

**Possible problem** — An uploaded copy and an edited workspace file can share the same name.

**Option** — Show origin, Turn and capture time. Label a missing retained copy explicitly and avoid falling back to a live file with the same name.

**Your decision** —

## TOOL-07 Inspect changes

**Today** — Pick Unstaged, Staged or Branch, then Refresh diff. Visible Changes panels also query every three seconds. Branch needs a recorded base and uses base…HEAD. Ordinary Git diff omits untracked files. Empty output reports no changes in this scope. Expand skipped context from a diff row. Historical Turn changes open a separate diff. [Trace](evidence/workspaceTools.md#workspacedifftsx)

**Possible problem** — An empty scope can be read as a clean repository. Historical evidence and a live refresh answer different questions.

**Option** — Attach a scope label and read time to every diff. Display untracked count separately, link to other nonempty scopes and mark historical snapshots.

**Your decision** —

## TOOL-08 Embedded browser

**Today** — Add Browser, enter a local app or HTTP/HTTPS address and submit. Empty input disables navigation. Missing scheme defaults to HTTP. Credentials in the URL or unsupported schemes are rejected. Back, Forward and Reload follow webview readiness and history. Failures appear above content. [Trace](evidence/workspaceTools.md#workspacebrowsertsx)

**Possible problem** — An invalid address can leave older content in view. A remote host without a scheme can be sent over HTTP.

**Option** — Keep the loaded origin distinct from the pending address. Prefer HTTPS for external hosts and preserve localhost convenience. Test refused connection, redirects and recovery.

**Your decision** —

## TERM-01 Open a shell

**Today** — View, title control, Ctrl+backquote or platform Ctrl/Cmd+J toggles the terminal. Shell discovery picks the first available shell. With a valid scope and no Project sessions an open panel can create the first session. Missing shells and launch failure have separate errors. [Trace](evidence/terminal.md#useterminalshellsts)

**Possible problem** — A panel toggle can launch a process. Returning to a Project can reveal a session created for another working directory.

**Option** — Show intended directory and shell before launch and the actual directory on existing sessions. Offer explicit retry after failure.

**Your decision** —

**Related decision** — Follow the active workspace by default. Show the actual session context, offer a matching terminal on mismatch and support pinning. See [NAV-15](navigation.md#nav-15-panels-and-focus).

**Keyboard decision** — Ctrl+J toggles the bottom panel. Ctrl+backquote targets Terminal. Ctrl+Shift+backquote creates a terminal on Windows. See [NAV-16](navigation.md#nav-16-shortcut-conflicts).

## TERM-02 Select, split and close

**Today** — Choose a shell for new sessions, create with the plus or keyboard command, select a session or split a pane. Next and previous commands operate on sessions or panes. Close targets the active terminal. Hide preserves the panel’s sessions. Maximize toggles back to Restore. [Trace](evidence/terminal.md#terminalpaneltsx)

**Possible problem** — Closing a pane may interrupt a process while hiding it leaves it consuming resources.

**Option** — Show running state and cwd per pane. Confirm closing a busy shell and keep a running-session count visible when hidden.

**Your decision** —

**Related decision** — Hide preserves processes. Restore recovers the previous size. Confirm termination of a known busy shell. See [NAV-15](navigation.md#nav-15-panels-and-focus).

**Keyboard decision** — With terminal focus, Ctrl+PageUp and Ctrl+PageDown select sessions. Retire Ctrl+Shift+W as a shell termination command. Route it to guarded window close on Windows. See [NAV-16](navigation.md#nav-16-shortcut-conflicts).

## TERM-03 Keyboard and clipboard

**Today** — Terminal commands include Copy Selection, Paste, Select All and Clear. Clipboard failures write feedback into the terminal. Page, top and bottom scroll controls work independently of command jumps, which depend on OSC 133 shell markers. Hover a link for the Ctrl/Cmd-click hint and use the modifier to open. [Trace](evidence/terminal.md#terminalinstancets)

**Possible problem** — Shell output, Cubit errors and pasted commands share one surface. Unsupported jumps can look broken.

**Option** — Distinguish Cubit notices, explain missing shell integration and preview multiline paste. Verify shortcut handling at a prompt and during a foreground process.

**Your decision** —

**Keyboard decision** — Windows Ctrl+C copies a selection or sends interrupt when none is selected. Ctrl+V pastes. Route chords and shell exceptions by platform. Retire Ctrl+Shift+K for Clear. See [NAV-16](navigation.md#nav-16-shortcut-conflicts).

## UI-01 Dividers

**Today** — Hover sidebar separators for a resize cue. Drag captures the pointer and previews a proportion. Release commits it. Cancellation clears the preview. Up or Down adjusts five percentage points within 15–85%. Conversations versus Projects patches Settings. Projects versus Ideas has its own split. Outer panels and editor groups use separate handles. [Trace](evidence/sidebar.md#sidebarsplittsx)

**Possible problem** — Identical-looking boundaries have different persistence and reset behavior.

**Option** — Use consistent focus, pointer targets and reset affordances. Show the affected pair and current percentage during drag. Test narrow widths and lost pointer capture.

**Your decision** —

**Related decision** — For outer panels, show collapse feedback, cancel with Escape and double-click to reset the dimension. See [NAV-15](navigation.md#nav-15-panels-and-focus).

## UI-02 Text context menu

**Today** — Right-click eligible text for context-dependent actions. Misspellings expose suggestions or a disabled no-suggestions row. Add to dictionary requires a persistent session. The main process validates the menu and source before restoring focus and applying the choice. [Trace](evidence/common.md#textcontextmenutsx)

**Possible problem** — A failed replacement after navigation can look like lost input. A dictionary action has broader scope than one document.

**Option** — Keep focus anchored to the selection, describe dictionary scope and make the same menu reachable by keyboard. Test after switching tabs while the menu is open.

**Your decision** —

## UI-03 Hover and focus

**Today** — Sidebar buttons distinguish hover, focus and selected states. Conversation management and code-copy controls can be visually hidden until group hover or focus. Inline description controls respond to focus within. Citation tooltips respond to hover and focus with touch disabled. Disabled controls sometimes rely on wrappers for explanations. [Trace](evidence/common.md#iconbuttontsx)

**Possible problem** — Pointer-only discovery, small targets and hidden explanations make the UI harder to learn without a mouse.

**Option** — Keep critical actions visible on selected content, give every icon a keyboard-readable name and expose blocking reasons as text. Test tabbing, touch and pointer movement into popovers.

**Your decision** —

## UI-04 Reading streamed Markdown

**Today** — New eligible text can fade in over 180 ms when reduced motion permits. Code blocks expose Copy code, whole messages offer Markdown copy and citations have their own compact link treatment. Long output scrolls within the Conversation. [Trace](evidence/common.md#assistantmarkdowntsx)

**Possible problem** — The clipboard result depends on the selected copy button. New output can distract from an earlier passage.

**Option** — Label the copied format, announce clipboard success and failure and preserve reading position through streaming. Verify reduced motion and long code overflow.

**Your decision** —

## UI-05 Notices and diagnostics

**Today** — Global notices can offer dismiss or a contextual action. Open Diagnostics takes the user to Settings. Reports group repeated failures per session and retain the latest ten. Rows show trigger, occurrence count, local time and clipped error. Save and Delete are separate actions with busy guards. [Trace](evidence/diagnostics.md#diagnosticscontenttsx)

**Possible problem** — Dismissing a notice may be interpreted as resolving the underlying failure. A clipped error can hide the useful part.

**Option** — Distinguish acknowledge, inspect and delete. Provide full details before deletion and a route back to the affected item.

**Your decision** —

## UI-06 Export evidence

**Today** — A Work Item can export a debug report. Settings saves retained reports locally. Redaction of credentials, emails and local user paths is best effort. Attachment contents are excluded. Sharing is a separate user action. [Trace](evidence/diagnostics.md#diagnosticexporttsx)

**Possible problem** — “Redacted” can be read as a guarantee or Save as sending a report to the team.

**Option** — Preview included data, allow removal of sensitive sections and show the saved path. Distinguish cancellation, successful export and write failure.

**Your decision** —
