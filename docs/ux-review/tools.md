# Supporting views, terminal, shared controls and recovery

[Flow map](README.md) · [workspaceTools](evidence/workspaceTools.md) · [terminal](evidence/terminal.md) · [common](evidence/common.md) · [diagnostics](evidence/diagnostics.md) · [workbench](evidence/workbench.md) · [shell](evidence/shell.md)

Start with [supporting sections](../../src/renderer/src/app/workbenchSupportingSections.tsx), [workspace reads](../../src/main/repository/WorkspaceToolsService.ts), [terminal sessions](../../src/renderer/src/components/terminal/useTerminals.ts) and [shared styling](../../src/renderer/src/assets/main.css).

### Review status and first questions

All 17 sections are decided. The user answered the questions below on 2026-12-27 and approved the other recommendations. Each **Your decision** line lists what was approved or deferred. The **Today** text was corrected from source at [development snapshot d4e0eda](https://github.com/Vistula-Dev/cubit/tree/d4e0eda). No one ran the app or its tests. Only two functions were run on their own: the one that reads a diff, and the one that removes secrets from a report. Statements about windows, focus, shells and web pages still need a run. Comparisons with T3 Code use [commit 089d27e](https://github.com/pingdotgg/t3code/tree/089d27e2fcca2ee0b73716728d0a1d9a0df2bb78).

These answers affect several sections.

| Question                                                   | Approved answer                                                              | Where                                            |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------ |
| Can you comment on a line in **Changes**?                  | Yes, collected in the draft and sent together                                | [TOOL-07j to TOOL-07l](#tool-07-inspect-changes) |
| Should every diff open in one **Changes** tab?             | Yes, with **Open in separate tab**                                           | [TOOL-07d](#tool-07-inspect-changes)             |
| Should **Agents** be renamed **Activity**?                 | Yes                                                                          | [TOOL-03j](#tool-03-task-context-and-agents)     |
| How long does the browser keep sign-ins?                   | Per Project, until Cubit quits                                               | [TOOL-08g](#tool-08-embedded-browser)            |
| Which local servers does the browser list?                 | Those of Cubit's terminals and agents, found by scanning ports as in T3 Code | [TOOL-08e](#tool-08-embedded-browser)            |
| Where does a `localhost` link open?                        | In Cubit's Browser                                                           | [TOOL-08f](#tool-08-embedded-browser)            |
| Does an open but empty terminal panel start a shell?       | No, only when you ask                                                        | [TERM-01b](#term-01-open-a-shell)                |
| Which shell is the default on Windows?                     | The newest PowerShell, as in VS Code                                         | [TERM-01e](#term-01-open-a-shell)                |
| What happens to the terminals of a closed floating window? | Ask about busy ones, then end them                                           | [TERM-02b](#term-02-select-split-and-close)      |
| May Cubit add a package for searching the terminal?        | Yes, `@xterm/addon-search`                                                   | [TERM-03g](#term-03-keyboard-and-clipboard)      |
| How does terminal output enter a message?                  | As a chip, as in T3 Code                                                     | [TERM-03c](#term-03-keyboard-and-clipboard)      |
| What is preselected in a problem report?                   | No messages, task text or code                                               | [UI-06d](#ui-06-export-evidence)                 |

## TOOL-01 Discover supporting views

**Today** — The right side bar changes with the view you are working in. A Project board shows **Overview** with the number of Work Items per column. A Work Item shows only **GitHub Pull Request**. An Idea shows **Idea** and **Decisions**. A Conversation shows **Changes**, **Files** and **Task context**, and starts with **Implementation plans** if it belongs to a Work Item. The **+** button lists all tools of the view and adds **Browser**, **GitHub Pull Request** and **Agents** for a Conversation. A tool that needs a Project or a saved Conversation is disabled and says "Choose a project first." or "Open a conversation first." The counts in **Overview** are plain text and do not filter the board. · [Trace](evidence/shell.md#workbenchsupportingsectionstsx)

**What is forgotten** — Each view remembers which tools are open, their order and the selected one, but only until Cubit restarts. The content is rebuilt on every switch. If you go from the Conversation for "Detect first launch of the day" to the board and back, open folders, the chosen **Changes** scope, open diffs and the page in **Browser** are gone. Inbox, the Ideas list and the Project editor have no tools. The panel then says "Open a supporting tab to inspect this workbench." although there is no **+** button. [Tools per view](../../src/renderer/src/app/workbenchSupportingSections.tsx), [state per view](../../src/renderer/src/app/useSupportingTabs.tsx) and [panel](../../src/renderer/src/app/SupportingPanelTabs.tsx).

**Possible problem** — You read "Detect first launch of the day" in its Work Item view and want to see which files changed. The right panel offers only **GitHub Pull Request**. Changes and Files exist, but only after you open a Conversation of that item. On the board, **Overview** lists "Review 2" in a row that looks clickable and does nothing.

**Option** — Keep the default tools of each view and let the + menu offer every tool that can work there. The trade-off is a longer menu in the Work Item and Project views.

**Related decision** — Show the owner above contextual tools. Follow the active editor by default and allow pinning the whole context. See [NAV-15](navigation.md#nav-15-panels-and-focus).

**Your decision** — Approved TOOL-01a to TOOL-01h.

### TOOL-01 recommendations for review

- **TOOL-01a · Keep** — The default tools per view, the short reason under a disabled entry, and no background Git reads while a tool is hidden. Ownership, checks in the menu and **Restore default tools** are decided in [NAV-15](navigation.md#nav-15-panels-and-focus).
- **TOOL-01b · Add** — In a Work Item view, offer **Changes**, **Files** and **Browser** in the + menu. In a Project view, offer **Files**, **Changes** and **Browser** for the Project folder. They stay closed by default.
- **TOOL-01c · Change** — When all tools are closed, list the available ones as buttons in the empty panel, as T3 Code does. Today the panel only says "Open a supporting tab to inspect this workbench."
- **TOOL-01d · Explain** — If a view has no tools, say "No tools for this view." Today the same invitation to open a tab appears although the + button is missing.
- **TOOL-01e · Change** — In a Conversation that has no message yet, disable **Activity** (today **Agents**) with "Available after the first message." Today it says "Open a conversation first." while a Conversation is open.
- **TOOL-01f · Change** — Make each count in **Overview** a button, for example "Show Review column, 2 Work Items". It scrolls the board to that column, opens it if collapsed and focuses its heading. It never filters the board.
- **TOOL-01g · Change** — Replace "3 Work Items · 1 active" with "3 Work Items · 1 agent working" and count Reviews too. Today a running Review shows "0 active".
- **TOOL-01h · Verify** — At the smallest window width, check that the + menu, its reasons and the empty panel are readable without sideways scrolling and can be used with the keyboard alone.

**Application work** — **Changes** and **Files** only need a Project and a Work Item, so TOOL-01b needs no new service. Until [NAV-15e](navigation.md#nav-15-panels-and-focus) is built, a view switch still discards open folders and the reading position.

**Still to verify** — How the panel behaves at the smallest window width.

### TOOL-01 examples to verify

1. Open the Work Item view of "Detect first launch of the day" and add **Changes** from the + menu. The panel shows the same three files as its Implementation Conversation. Nothing in the Work Item changes.
2. Collapse the Review column and choose its count in **Overview**. The column opens, its heading has focus and all other cards remain visible.
3. Start a Review and look at **Overview** in two windows. Both show one agent working. Stop the Review. Both return to none without a manual refresh.

## TOOL-02 Manage supporting tabs

**Today** — The **+** button lists the tools of this view. Choosing one that is already open selects it instead of adding a second copy. Drag a tab, or press Alt+Left and Alt+Right on it, to change the order. This does not change the selected tool. A middle-click closes any tab, also one that is not selected. The context menu can pin a tab, close several and reopen the last closed one. Pinned tabs survive only the commands that close several. Arrows at both ends and the mouse wheel scroll a long strip. Files, attachments, plans and diffs open as extra tabs beside the tools. Opening the same file again selects its tab. · [Trace](evidence/shell.md#supportingpaneltabstsx)

**What a click in the editor does** — Opening an attachment, a diff, a plan or **Open details** selects the new tab and also opens the side bar if you had hidden it. The side bar then stays open, also after a restart. The keyboard focus stays where it was, and nothing leads back to the message. Saved files and attachments get a tab each. All diffs opened from a message share one tab named **Git diff**, so the second replaces the first. If you move to another view while **Open PR details** is still working, the details never open and no message says so. [Opening](../../src/renderer/src/app/useSupportingTabs.tsx), [layout](../../src/renderer/src/app/WorkbenchLayout.tsx), [focused view only](../../src/renderer/src/components/workbench/WorkbenchTabPane.tsx) and [tab menu](../../src/renderer/src/components/workbench/WorkbenchTabMenu.tsx).

**Possible problem** — You click **View all changes** and then click another editor while Git is still reading. The result is dropped without a message. On another day you open five files to compare names. Each one adds a permanent tab, and the strip no longer fits. Two of the tabs are called `index.ts`.

**Option** — Give each thing one tab, let browsing reuse a preview tab, and always deliver the result to the view that asked. The trade-off is that a preview is replaced unless you keep it.

**Related decision** — Distinguish Pin tab from Pin context. Remember tool state per view and offer configurable defaults for new views. See [NAV-15](navigation.md#nav-15-panels-and-focus).

**Your decision** — Approved TOOL-02a to TOOL-02h.

### TOOL-02 recommendations for review

- **TOOL-02a · Keep** — Choosing an open tool selects it. Dragging and Alt+Left or Alt+Right reorder tabs without changing the active one. Middle-click, the close commands, **Reopen Closed Tab** and the scroll buttons work as today.
- **TOOL-02b · Change** — Open files, plans and attachments in a preview tab with the rules of [NAV-09](navigation.md#nav-09-view-selection). A single click reuses it. Double-click or **Keep Open** keeps it. The tools themselves are never replaced.
- **TOOL-02c · Change** — Use one tab per target from every entry point. Today the pull request can be open twice, as **GitHub Pull Request** and as **Pull request details**. Diffs follow [TOOL-07d](#tool-07-inspect-changes).
- **TOOL-02d · Protect** — A slow result opens in the view that requested it, even if you moved on. Do not switch the panel you are looking at. Mark the tab as new and select it when you return.
- **TOOL-02e · Change** — If an action opens a hidden panel, show the panel and highlight the new tab briefly. A mouse click leaves the caret where it was. Enter or Space moves focus into the new tab.
- **TOOL-02f · Add** — Below the tab title, show where a preview came from, such as "From Turn 4, 14:32", with **Show message**. After the jump, use the **Back** button from CHAT-09i.
- **TOOL-02g · Change** — Add the folder when two open tabs share a name, such as **index.ts · src/launch**. Show the full path on hover and focus.
- **TOOL-02h · Change** — Name the close button after its tab, "Close launch.ts". Today every preview has the same label, "Close preview". Keep it visible on touch input, not only on hover.

**Application work** — A request for content must remember the view that asked for it.

**Still to verify** — Whether dragging the **Browser** tab reloads its page.

### TOOL-02 examples to verify

1. Click `src/launch.ts` and then `src/clock.ts` in Files. One preview tab shows the second file. Double-click it, then click a third file. The second file stays open.
2. Choose **View changes** and move to another Work Item before the result arrives. The other panel does not change. Return and find the result selected. No second request ran.
3. Type half a message, click a changed file and continue typing. The caret stayed in the message. Repeat with Tab and Enter. Focus is now in the file and Escape returns it.

## TOOL-03 Task context and Agents

**Today** — **Task context** shows the Project, the Work Item and its stage, the repository folder, the branch, the model, the Run status and the access. **Open Work Item** opens the Work Item in its own tab. **Agents** is added with **+**. It does not list agents. It lists every recorded activity of this Conversation in one long list, with the oldest at the top. Each row has a status, a title and, when opened, its details. This is the only place where the output of a command and the reasoning notes can be read. Above the list stands the status of the latest Implementation or Review Run. An empty list says "No agent activity yet." · [Panel](../../src/renderer/src/components/conversations/AgentsPanel.tsx) · [Trace](../../src/renderer/src/components/conversations/AgentsPanel.tsx)

**What can mislead** — The list has no Turn headings, times or exit codes and does not move to the newest entry. A permission request that waits for you appears opened here, but without its buttons. You can answer only in the Conversation. Status and access use internal words such as `active` and `workspace-write · supervised`. **Repository** is always the folder of the Project, even when the agent works in the worktree on `cubit/detect-first-launch-of-the-day`. In a planning Conversation **Run status** says "No Implementation Run" even if the Work Item already has one. [Task context](../../src/renderer/src/components/conversations/ConversationSidePanels.tsx), [activity rows](../../src/renderer/src/components/conversations/ConversationActivityTimeline.tsx) and [Run data](../../src/main/conversations/ConversationSessions.ts).

**Possible problem** — The agent asks to run `pnpm test`. In **Agents** the request is listed as "pending" below 60 older entries from all Turns, with no buttons and no link. **Task context** shows the Project folder as Repository, although the agent works in a separate worktree. In a Planning Conversation it says "No Implementation Run", which sounds like something is missing.

**Option** — Put what needs you at the top, group the rest by Turn with the newest first, and let Task context answer where the agent works. The trade-off is that older activity takes one more click.

**Your decision** — Approved TOOL-03a to TOOL-03j. **Agents** is renamed **Activity**, also in CHAT-09d. TOOL-03k is deferred.

### TOOL-03 recommendations for review

- **TOOL-03a · Keep** — Task context stays read-only with **Open Work Item**. **Activity**, today called **Agents**, shows the complete recorded output and stays available after a restart. Status and access words follow [RUN-06k](execution.md#run-06-inspect-implementation).
- **TOOL-03b · Change** — Group **Activity** by Turn, newest first. Each heading shows the Turn number, the first words of the message, time and result. The current Turn is open and older ones are closed.
- **TOOL-03c · Change** — Show a waiting request first: "Waiting for your answer: Run command `pnpm test`" with **Go to request**. Answer it in the Conversation or [Inbox](navigation.md#nav-08-inbox-and-account), so there is no third set of buttons.
- **TOOL-03d · Add** — Add **Failed only** when there are failures and show their number, "2 failed". With no failures, show nothing.
- **TOOL-03e · Change** — **Show full output** from CHAT-09d opens the right Turn, expands that command, scrolls to it and highlights it once. Add **Copy output** to every entry with output.
- **TOOL-03f · Explain** — In Task context show **Working folder** with the folder the agent really uses, plus **Branch** and **Based on** `main` at `4b64fa7`. List the Project folder separately when it differs.
- **TOOL-03g · Add** — Beside the working folder offer **Copy path** and **Open terminal here**. The second opens a new shell in that folder under the owner rules of [NAV-15n](navigation.md#nav-15-panels-and-focus).
- **TOOL-03h · Change** — Show **Run status** only when a Run exists. In Planning and Project Conversations leave the line out. Show the model by its readable name, not only its ID.
- **TOOL-03i · Protect** — Load the details of closed Turns only when opened. New activity must not close an entry, move the reading position or be announced line by line.
- **TOOL-03j · Change** — Rename the tab **Agents** to **Activity**. It lists commands, file changes and tools, not agents you can manage. [CHAT-09d](execution.md#chat-09-read-output) uses the new name.
- **TOOL-03k · Defer** — Starting, stopping or opening an agent's own subagents from this panel.

**Application work** — The main process must report the folder it verified for the agent. Outputs of closed entries should not be kept on the page.

**Still to verify** — How a Turn with thousands of entries behaves.

### TOOL-03 examples to verify

1. Let Turn 3 ask for permission while Turns 1 and 2 contain 60 entries. The request is the first line. **Go to request** shows it in the Conversation. Answer in Inbox. The line disappears here and one answer is saved.
2. Choose **Show full output** for a failed `pnpm test` in Turn 2 after a restart. Turn 2 opens at that command with its saved output.
3. Open Task context during Planning and again during Implementation. The working folder changes from the Project folder to the worktree, and the Project folder stays visible as a separate line.

## TOOL-04 Pinned method

**Today** — If a Turn used skills, a line above its activity says for example "Pinned method · planning · preset revision 3", or "manual selection" for skills you named yourself. Open it to see each skill with its scope and whether it was selected directly or came along as a helper. Open a skill for its path, the fingerprint of its content and **Captured files**. These are copies that Cubit saved before the Turn, so you can still read them after the installed skill changed. Cubit refuses to start if the installed skill no longer matches the saved copy. A note says that the runtime does not report whether a skill was really used. · [Trace](evidence/conversations.md#conversationmethodtsx)

**What it proves** — "explicitly dispatched" means that Cubit asked for the skill and the provider accepted the Turn. For Claude Code, Antigravity and OpenCode this request is a sentence in the prompt. It does not prove that the agent read or followed the skill. Helper skills always say "selected; dispatch unconfirmed", even when everything worked, because Cubit never names them in its request. If a saved copy is missing or damaged, the row says only "Could not load captured files." Close and open it to try again. [Labels](../../src/renderer/src/components/conversations/ConversationMethod.tsx), [selection and checks](../../src/main/conversations/skills/SkillMethods.ts), [saved copies](../../src/main/persistence/SkillCaptures.ts) and [dispatch](../../src/main/conversations/RuntimeConversation.ts).

**Possible problem** — The box **Pinned method** appears above every answer. For a helper that belongs to the chosen skill it always says "selected; dispatch unconfirmed", even when everything worked. That reads like an error. For a skill you typed yourself the title says "direct mentions · manual selection", followed by a 64-character code once you open it.

**Option** — Say in plain words what was sent and what Cubit cannot know, once per attempt. The evidence stays one click deeper. The trade-off is that the exact path and code are less prominent.

**Your decision** — Approved TOOL-04a to TOOL-04g. TOOL-04h is deferred.

### TOOL-04 recommendations for review

- **TOOL-04a · Keep** — Cubit saves the exact skill files used for a Turn and checks them when they are read. Later edits to the installed skill never change this record.
- **TOOL-04b · Change** — Use a readable title: "Method: code-review, from the Implementation preset" or "Method: code-review, chosen by you". Put the preset revision in the details.
- **TOOL-04c · Change** — Use three labels per skill. **Sent** means Cubit passed it to the agent. **Not sent** means the Turn never started. **Included with code-review** marks a helper that Cubit saved but does not send separately.
- **TOOL-04d · Explain** — Below the list say "Cubit sent this method. The agent does not report whether it followed it." Never show a check mark or the word "used" for a method.
- **TOOL-04e · Change** — Show the full box on the first Turn of an attempt and again when the method changes. On other Turns move it into **Worked for …**. Show the current method in Task context as well.
- **TOOL-04f · Change** — Put path and content code under **Technical details** with **Copy**. The skill name, its source and the saved files are visible first.
- **TOOL-04g · Recover** — If saved files cannot be read, say "The saved copy of code-review is missing" or "is damaged" and offer **Try again**. Keep name, source and path visible. Never show the installed version in its place.
- **TOOL-04h · Defer** — Mark a saved skill **Installed version has changed** and offer a comparison. This helps to explain why two attempts differ.

**Application work** — A missing copy and a damaged copy need different error reasons.

### TOOL-04 examples to verify

1. Run Implementation with a preset skill that has one helper. The first Turn shows **Sent** and **Included with …**. The second Turn has no separate box, and its method is under **Worked for …**.
2. Block the agent from starting. The Turn shows **Not sent**. Retry successfully. Only the new Turn shows **Sent**.
3. Edit the installed skill and open the old Turn. The saved text is unchanged. Remove the saved copy and open it again. The missing copy is named and the installed text is not shown instead.

## TOOL-05 Browse files

**Today** — **Files** shows the folders of the workspace: the worktree of the Work Item if it has one, otherwise the main folder of the Project. The heading only says "Workspace files". Folders come first, then files by name. Opening a folder reads it at that moment. Select a file to read it in its own tab. Previews are text only, up to 2 MB, and cannot be edited. Images and other binary files show "Binary files cannot be previewed as text." The list includes dot files such as `.env` and everything Git ignores, for example `node_modules`. It leaves out `.git` and all symbolic links without saying so. · [Trace](evidence/workspaceTools.md#workspacefilestsx)

**What goes stale** — The list does not update while an agent works. **Refresh files** reads it again but closes every folder you had open. An open file is a copy from the moment you opened it. If the agent then changes `src/launch.ts`, the tab still shows the old text. Refreshing, or clicking the file again, does not reload it. You must close the tab first. A file or folder that was deleted meanwhile gives only "Workspace operation failed." The preview does not show the path, so two files with the same name look alike. [Tree and preview](../../src/renderer/src/components/workspaceTools/WorkspaceFiles.tsx), [reading files](../../src/main/repository/WorkspaceToolsService.ts) and [choice of folder](../../src/main/projects/ProjectService.ts).

**Possible problem** — You open `src/launch.ts` in the panel. The agent edits it, but the preview still shows the old text, and clicking the file again does not help. You press **Refresh files** and all folders close. If the file was deleted, the message is "Workspace operation failed." In a pnpm project, folders in `node_modules` that hold only links say "This folder is empty."

**Option** — Keep a simple read-only browser that is always current and says what it leaves out. The trade-off is a few more lines of explanation in the list.

**Approved for global Search** — Use the separate file-search mode to find and preview a file in its workspace. [NAV-07n](navigation.md#nav-07n-repository-file-search)

**Your decision** — Approved TOOL-05a to TOOL-05k. TOOL-05l is deferred. The later decision in [CMP-13](comparison.md#cmp-13-check-changes-file-by-file) adds colored code. The package still needs permission.

### TOOL-05 recommendations for review

- **TOOL-05a · Keep** — Read folders only when opened, sort folders first, and never read outside the workspace. The browser is read-only. Links and `.git` are not opened.
- **TOOL-05b · Explain** — Replace the heading "Workspace files" with the source: **Worktree `cubit/detect-first-launch-of-the-day`** or **Project folder, `main`**. When a worktree is created for the item, say "Now showing the worktree."
- **TOOL-05c · Change** — **Refresh files** keeps open folders, selection and scroll position. Also refresh when the tab becomes visible and when a Turn ends. Today a refresh closes every folder.
- **TOOL-05d · Change** — Read an open file again when its tab is shown and when a Turn ends. Keep the reading position. For a deleted file show "This file no longer exists" and keep the last text marked **Old content**.
- **TOOL-05e · Explain** — Show links as gray rows, "Link, not opened". A folder with only links must not be called empty. Show files ignored by Git in a weaker color with "Ignored by Git".
- **TOOL-05f · Change** — Show images, tables and media with the viewer already used for attachments. Today the same picture opens as an attachment and fails as a workspace file.
- **TOOL-05g · Explain** — Name the limit in an error: "app.log is 5.1 MB. Previews stop at 2 MB." or "briefing.db is a binary file." Offer **Show in folder** and **Open in editor**.
- **TOOL-05h · Protect** — **Open in editor** never starts a program or script from the workspace. For files such as `.exe`, `.bat` or `.ps1` offer only **Show in folder**.
- **TOOL-05i · Add** — Give each file a menu, also on right-click: **Copy path**, **Add to message**, **Show in folder**, **Open in editor**. **Add to message** inserts the relative path into the draft and sends nothing.
- **TOOL-05j · Add** — Put **Find file** in the heading. It opens the search from [NAV-07n](navigation.md#nav-07n-repository-file-search) limited to this workspace.
- **TOOL-05k · Change** — Replace "Files changed in the latest Run", which cannot be clicked, with the link **3 changed files**. It opens Changes. That keeps one place for the list.
- **TOOL-05l · Defer** — Editing files in the preview. Colored code was added later in [CMP-13c](comparison.md#cmp-13-recommendations-for-review). Add line numbers and **Wrap lines** first.

**Application work** — Links and ignored files need their own marks in the reply. **Show in folder** and **Open in editor** are actions of the main process and are shared with [RUN-06h](execution.md#run-06-inspect-implementation). The test for the supporting panel expects that a refresh closes folders and must change with TOOL-05c. A deleted file is an expected event and should not create a diagnostic report.

**Still to verify** — A folder with tens of thousands of entries.

### TOOL-05 examples to verify

1. Open `src/launch.ts` in two Work Items with different content. Each tab names its worktree and shows its own text. Let the agent change one. Only that preview updates, and its reading position stays.
2. Open three folders, add a file in the terminal and choose **Refresh files**. The new file appears and all three folders stay open.
3. Delete an open file, then restore it. The preview says that it no longer exists and later shows the restored text without reopening the tab.

## TOOL-06 View attachments

**Today** — Below the workspace, **Files** lists all attachments of the Conversation by name, in the order they were sent. Selecting one opens the copy that Cubit saved when you sent the message, never the current file of the same name in the workspace. The paperclip link on the message opens the same tab. Text, tables, images, video and audio have a preview. Other types, including PDF, show "Preview is unavailable for this file type." Text stops at 200,000 characters and tables at 100 rows, with a note. The list does not show the Turn, date or size, so two versions of `notes.csv` look the same. · [Trace](evidence/conversations.md#conversationsidepanelstsx)

**When it fails** — If the saved copy is missing, the tab says "Attachment is unavailable." It gives no cause and has no retry button. Clicking the name again does not try again until you close the tab. A name can be listed without a copy if saving it failed before the Turn started. Copies stay after a restart and are deleted with the Conversation. A table wider than 30 columns is cut without a note. You cannot save a copy from Cubit or open it in another program. [List](../../src/renderer/src/components/conversations/ConversationSidePanels.tsx), [preview](../../src/renderer/src/components/conversations/AttachmentPreview.tsx) and [saved copies](../../src/main/persistence/PersistenceService.ts).

**Possible problem** — You sent `startup.log` in Turn 1 and a newer one in Turn 4. The list shows two rows with the same name and nothing else. They sit below the whole file tree. You open one, see no Turn or time, and could take it for the current file in the worktree. A PDF ends with "Preview is unavailable for this file type." and no way to get the file.

**Option** — Show origin and time in the list and in the preview, and always offer a way to save the copy. The trade-off is a slightly taller row.

**Your decision** — Approved TOOL-06a to TOOL-06h.

### TOOL-06 recommendations for review

- **TOOL-06a · Keep** — Cubit opens the copy that was sent with the message and never replaces it with a file of the same name from the workspace. HTML is shown as text and nothing in it runs.
- **TOOL-06b · Change** — Show two lines per row: the name, then "Turn 4 · 14:32 · 86 KB". Sort newest first. Images show a small picture.
- **TOOL-06c · Change** — Split Files into two collapsible sections, **Attachments (2)** and **Workspace files**. Attachments come first and are collapsed when there are none.
- **TOOL-06d · Explain** — Above the preview write "Copy sent with Turn 4 at 14:32. Changes in the worktree do not affect it." and offer **Show message**.
- **TOOL-06e · Recover** — Separate the causes: "The saved copy is missing" and "Could not read the file". Offer **Try again** for the second and **Attach a new copy…** for the first. Announce the error to screen readers.
- **TOOL-06f · Add** — Add **Save as…** and **Add to message** to the preview, also for types that cannot be shown. **Add to message** reuses the saved copy and follows the limits in [CHAT-05](execution.md#chat-05-attach).
- **TOOL-06g · Explain** — State a cut-off at the top of the preview: "Showing 100 of 2,400 rows and 30 of 42 columns". Today the note is at the end, and missing columns are not mentioned at all.
- **TOOL-06h · Explain** — Mark the preview of a file that is still in the composer **Not sent yet**. Give each its own tab. Today two waiting files with the same name share one.

**Application work** — The list needs the Turn, time and size of each saved copy. **Save as…** needs a file dialog in the main process.

### TOOL-06 examples to verify

1. Send `startup.log` in Turns 1 and 4 with different content. The rows show different times, each opens its own copy, and editing `startup.log` in the worktree changes neither.
2. Remove the saved copy of Turn 1 and open it. The message says that it is missing and offers a new copy. The Turn, its name and the other attachment remain.
3. Open a CSV with 2,400 rows and 42 columns. The note above the table gives both limits. **Save as…** writes the complete file.

## TOOL-07 Inspect changes

**Today** — **Changes** compares files in the worktree of the Work Item, or in the Project folder if there is none. It starts with **Unstaged**: edits that are not staged. **Staged** shows what is staged. **Branch** shows commits since the Work Item started and is disabled without a worktree. Choosing one loads it at once. While the panel is visible Cubit runs `git diff` every three seconds. A hidden panel or window stops this. Files start closed. Those you open stay open when new changes arrive, and the text is replaced without a notice. **Changes by turn** opens the saved diff of one finished Turn, which does not change later. · [Trace](evidence/workspaceTools.md#workspacedifftsx)

**What is missing** — New files that are not staged appear in none of the three scopes. If the agent only created `src/launch.ts`, the panel says "No changes in this scope." The saved diff of the Turn does include it. **Branch** leaves out all work that is not committed. **Refresh diff** closes every open file. If the diff is larger than about 10 MB or takes over 15 seconds, the panel shows only "Workspace operation failed." It tries again every three seconds and records each failure as a diagnostic report. The panel shows no time of reading and no count of added and removed lines. [Commands](../../src/main/repository/WorkspaceToolsService.ts), [panel](../../src/renderer/src/components/workspaceTools/WorkspaceDiff.tsx), [polling](../../src/renderer/src/utils/watchQuery.ts) and [saved Turn diffs](../../src/main/repository/workspaceChanges.ts).

**Possible problem** — The agent adds `src/firstLaunch.ts` and edits `src/launch.ts`. The panel starts at **Unstaged** and lists only the edited file. **View all changes** opens another tab with both. **Open diff** under the answer opens a third kind, and "Changes by turn" a fourth. You find a wrong condition on line 14 and have to describe the place in words to the agent.

**Option** — Use one Changes tab for all of them. It starts with exactly the files that acceptance covers, and you can comment on a line and send the comments together. The trade-off is a larger change to the panel and a bar to refresh when files change while you read.

**Your decision** — Approved TOOL-07a to TOOL-07m and TOOL-07o to TOOL-07p. All diffs open in one **Changes** tab. Comments on lines collect in the draft and are part of the first version. TOOL-07n is deferred. The later decision in [CMP-13](comparison.md#cmp-13-check-changes-file-by-file) adds undoing one file and **Viewed** marks.

### TOOL-07 recommendations for review

- **TOOL-07a · Keep** — Check automatically while the tab is visible, start with files closed, and keep the recorded diff of each Turn unchanged. **Unstaged** and **Staged** remain available.
- **TOOL-07b · Change** — Start with **All changes**: everything since the base commit, including commits, uncommitted edits and new files. The number is the same in **View changes (3 files)**, this list and the acceptance dialog. Groups follow [RUN-06d](execution.md#run-06-inspect-implementation). Without a Work Item worktree it means everything since the last commit.
- **TOOL-07c · Change** — Offer one menu, **Show**: **All changes (3)**, **Saved versions**, **Turns**, and under **Git** the entries **Unstaged (1)**, **Staged (0)** and **Committed (2)**. **Committed** replaces "Branch". Explain an unavailable entry in one line.
- **TOOL-07d · Change** — Open **View changes**, **Open diff**, a saved version and a Turn in this same tab with the matching entry selected. This replaces the tabs "Worktree changes", "Git diff" and "Turn 4 diff". **Open in separate tab** allows a comparison.
- **TOOL-07e · Explain** — Mark past states clearly: "Version 2, saved 14:32" or "Turn 4, may include your own edits", with **Back to all changes**. A saved version is compared with the one before it and offers the same **Go back…** as [RUN-06p](execution.md#run-06-inspect-implementation).
- **TOOL-07f · Protect** — While the agent works, All changes updates by itself. Once it is idle, never swap the list under the reader. Show "2 files changed since you looked" with **Refresh changes**. This is the same list, bar and check that acceptance uses in RUN-06f.
- **TOOL-07g · Explain** — Say what an empty view means: "Nothing is staged. All changes has 3 files." with a link. If a read fails, keep the last list with its time and offer **Try again**. A very large diff must not make the whole panel fail.
- **TOOL-07h · Add** — Show a file list with added and removed lines per file, a filter, and **Next file** and **Previous file**. Place it beside the diff when the panel is wide and above it when narrow. Load a file's diff when it is opened.
- **TOOL-07i · Change** — Make every "42 lines unchanged" row expandable. Today the usual gaps between changes look the same but cannot be opened. Add **Wrap lines** and **Hide whitespace changes**, and say when whitespace is hidden.
- **TOOL-07j · Add** — Let the user comment on a line or a range with **Comment** at its edge or from the keyboard. Comments collect in the message draft as "3 comments on 2 files". **Send** passes them together with path, lines and quoted code. Nothing is sent earlier.
- **TOOL-07k · Protect** — Keep comments with the draft across restarts and views. If a line changes, keep the comment with its original code and mark it **Code has changed**. Comments go to the Conversation that owns the panel, also when it is pinned.
- **TOOL-07l · Explain** — In a Review offer **Add to change request** as the destination, which uses the draft from [RUN-09](execution.md#run-09-return-to-implementation). If the user accepts with unsent comments, ask "2 comments were not sent" with **Send comments** and **Accept anyway**.
- **TOOL-07m · Protect** — Read lines to screen readers as "Added, line 14" or "Removed, line 12". Today the plus and minus signs are hidden from them. Color is never the only sign. Files, gaps and comments work from the keyboard.
- **TOOL-07n · Defer** — Staging, undoing single lines, and comments on GitHub pull requests. Undoing one file and the **Viewed** mark were added later in [CMP-13](comparison.md#cmp-13-recommendations-for-review).
- **TOOL-07o · Protect** — Show every changed line. Today a deleted line that starts with `-- `, such as a comment in SQL, disappears from every diff in Cubit, and the old line numbers after it are wrong. The same happens to an added line that starts with `++ `.
- **TOOL-07p · Protect** — Checking for changes must never block a Git command of the agent. If checking keeps failing, say so once with the cause and **Try again**. Today each failed check is recorded as a problem again, every three seconds.

**Application work** — The panel needs a small status reply with files, counts and one identifier for the set of changes, which acceptance also checks. The diff of a file is read when it is opened. The status check must not write to the repository. Comments need a place in the shared draft and one format in the prompt. Git must be called with fixed prefixes and without color, so that personal Git settings cannot break the list. Indentation in diffs is already corrected in dev.

**Still to verify** — Whether the check every three seconds can collide with a Git command of the agent, and how a file in a merge conflict looks.

### TOOL-07 examples to verify

1. Let the agent edit `src/launch.ts` and add `src/firstLaunch.ts`. The button, the panel and the acceptance dialog say two files. Accept. The saved commit contains exactly these two, and All changes lists them under **Already accepted**.
2. Open All changes and edit `src/launch.ts` in the terminal. The text you read does not jump. The bar appears, and **Accept implementation** asks for a refresh. Do the same with a second window open. Both show the bar and one acceptance is saved.
3. Comment on `src/launch.ts` line 14 and on two lines of `src/firstLaunch.ts`. Restart Cubit. All comments are still in the draft and no Turn started. Send. One Turn starts with both comments and the quoted lines.
4. Write a comment, then let that line change before sending. The comment stays, says **Code has changed** and keeps the old line. Pin this panel and focus another Work Item. A new comment still goes to "Detect first launch of the day".
5. Select version 1 while version 2 exists. The tab says that it is a past state. **Back to all changes** returns to the same reading position. Nothing in the worktree changed.
6. Delete the line `-- drop old rows` from an SQL file. The diff shows it as removed, and the line numbers below it are correct.

## TOOL-08 Embedded browser

**Today** — **Browser** is added with **+** in a Conversation and shows one page. Type an address such as `localhost:5173` and choose **Go**. Without a scheme Cubit uses HTTP, also for public sites. Only HTTP and HTTPS addresses without a user name and password are accepted. Sign-ins and cookies are shared by all Projects and windows, kept in memory only and removed when Cubit quits. There is no button to clear them earlier. Pages cannot use the camera, microphone, location, notifications or Cubit's own functions. Agents cannot see or control this page. The page keeps running while the tool or side bar is hidden, but switching to another view closes it. · [Trace](evidence/workspaceTools.md#workspacebrowsertsx)

**When it fails** — A failure appears above the page as a code such as `ERR_CONNECTION_REFUSED` and stays until you use **Go** or **Reload browser**, even if you went back to a working page. If your server was not running yet, **Go** with the same address removes the message but does not load the page again. **Reload browser** does. Downloads and links that open a new window are blocked without a message. A site with an invalid or self-made certificate cannot be opened. After a switch to another view and back the address and history are gone, but sign-ins remain until Cubit quits. [Browser](../../src/renderer/src/components/workspaceTools/WorkspaceBrowser.tsx), [restrictions](../../src/main/windows/registerWorkspaceBrowser.ts) and [content per view](../../src/renderer/src/app/useSupportingTabs.tsx).

**Possible problem** — Your development server runs on localhost:5173. You type the address, follow a link to `/settings`, type the first address again and choose **Go**. Nothing happens. You stop the server and see "ERR_CONNECTION_REFUSED". Choosing **Go** again removes the message without trying. You open another Work Item, come back, and the browser is empty. If Daily Briefing and another Project both run on localhost, they share sign-ins.

**Option** — Make it a small, reliable preview for local apps that knows the servers you started in Cubit and can hand a screenshot to the agent. It does not become a full browser. The trade-off is that you sometimes continue in your own browser.

**Your decision** — Approved TOOL-08a to TOOL-08l. Sign-ins are separate per Project and forgotten when Cubit quits. Local servers are found as in T3 Code. `localhost` links open in Cubit's Browser. TOOL-08m and TOOL-08n are deferred. The later decision in [CMP-20](comparison.md#cmp-20-built-in-browser) changed TOOL-08g, TOOL-08i, TOOL-08m and TOOL-08n.

### TOOL-08 recommendations for review

- **TOOL-08a · Keep** — Pages stay separated from Cubit. Only HTTP and HTTPS open. Addresses with a password, downloads and requests for camera, location or notifications are refused.
- **TOOL-08b · Change** — **Go** and Enter always load the typed address, even if it was used before. The field follows the page, including page changes inside an app. Typed text stays until Enter, and Escape restores the page's address. For an invalid address say "The page below is still localhost:5173."
- **TOOL-08c · Recover** — Replace a failed page with a short explanation, "Nothing answers on localhost:5173. Is the development server running?" Offer **Try again** and **Open terminal**. Name an unknown host, a certificate problem and a lost connection separately. Remove the message once any page loads.
- **TOOL-08d · Change** — Without a typed scheme, use HTTP for localhost and private network addresses and HTTPS for all others. If HTTPS fails, offer **Try with HTTP**. Never switch silently.
- **TOOL-08e · Add** — In an empty browser list **Local servers**, such as "localhost:5173, started in this worktree". Find them as T3 Code does: look every three seconds which ports are in use, but only while the list is visible and Cubit has a terminal or agent open. Show only servers that belong to Cubit's terminals or agents and answer as a web page. Name the Work Item of each. A server from another program must be typed. Never open or start one automatically.
- **TOOL-08f · Add** — Ctrl/Cmd+click on a `localhost` address in the terminal opens it in this browser. Other addresses still open in your own browser. The [link menu](#ui-02-text-context-menu) offers both. Always show **Open in your browser** in the toolbar.
- **TOOL-08g · Protect** — Give each Project its own cookies and sign-ins. Today all Projects and windows share them until Cubit quits. Keep them after a restart, on this computer only. Offer **Clear sign-ins for this Project** in the menu.
- **TOOL-08h · Add** — Offer **Add screenshot to message**, and **Add selection to message** for selected text. Both add the page address and time to the draft of the owning Conversation. The user can remove them and nothing is sent before **Send**. Without a Conversation, disable them with the reason.
- **TOOL-08i · Protect** — Send page text to the agent as marked, quoted content and never as the user's instruction. The agent never reads or controls the user's browser. It gets its own empty one under [CMP-20](comparison.md#cmp-20-recommendations-for-review).
- **TOOL-08j · Change** — Let the page fill the panel. Today it is always 512 pixels high. Keep the page and its form entries while you switch tabs or editors. After a restart offer **Reopen localhost:5173** and load nothing by itself.
- **TOOL-08k · Explain** — When a page is refused something, say so: "Download blocked" or "This link opens a new window" with **Open here** and **Open in your browser**. Today such links do nothing.
- **TOOL-08l · Protect** — The shortcuts for moving between areas from [NAV-15m](navigation.md#nav-15-panels-and-focus) also work while a page has the focus, so the keyboard cannot get stuck in it.
- **TOOL-08m · Add** — In a **More** menu add **Open developer tools**, **Reload without cache**, zoom and a page width of phone, tablet or desktop.
- **TOOL-08n · Defer** — Picking single page elements, recording, several browser tabs and listing servers of other programs. Control by the agent follows the first version, see [CMP-20b](comparison.md#cmp-20-recommendations-for-review).

**Application work** — Each Project needs its own browser store with the same restrictions. Kept sign-ins must be deleted with the Project and by [SET-09](settings.md#set-09-erase-installation-data). The list of ports comes from the operating system, on Windows through `netstat`, and must be matched to the processes of Cubit's terminals and agents. This runs in the main process, once for all windows. [T3 Code's scanner](https://github.com/pingdotgg/t3code/blob/089d27e2fcca2ee0b73716728d0a1d9a0df2bb78/apps/server/src/preview/PortScanner.ts) shows the cases to handle.

**Still to verify** — **Reload browser** after a refused connection, a crashed page, and whether hiding the panel reloads a page.

### TOOL-08 examples to verify

1. Start the server in the worktree's terminal. **Local servers** shows localhost:5173. Open it, follow a link to `/settings`, type the first address and press Enter. The first page loads.
2. Stop the server and choose **Reload**. The explanation appears and the address stays. Start the server and choose **Try again**. The page loads and the explanation is gone.
3. Sign in on localhost:5173 in Daily Briefing. Open localhost:3000 in another Project. It is signed out. Quit and reopen Cubit. With the default, Daily Briefing is signed out too.
4. Start a server in Cubit's terminal that prints no address, and another one outside Cubit. Only the first appears in **Local servers**. Stop it. It disappears within a few seconds.
5. Type half a message, add a screenshot and switch the editor. The draft holds the text and one picture, and no Turn started. Choose a model without image support. The picture shows its problem as in CHAT-05b.
6. Open the same Conversation in two windows and add a screenshot in one. The shared draft shows it once in both. Close the first window. The picture stays.

## TERM-01 Open a shell

**Today** — **View → Terminal Panel**, the title bar button, Ctrl+`and Ctrl+J show or hide the terminal. It needs a tab that belongs to a Project. If the panel is open and that Project has no terminal in this window, Cubit starts a shell by itself. This also happens when Cubit starts with the panel left open, when you switch to a tab of another Project, and in a new floating window. The first shell found is used. On Windows that is normally`cmd`. For "Detect first launch of the day" the shell starts in its worktree once that exists. Before that it starts in the main folder of Daily Briefing. The start directory appears only in a tooltip on the shell name. Each time a terminal comes into view, it asks for the keyboard focus. · [Trace](evidence/terminal.md#useterminalshellsts)

**When it fails** — If no shell is found, Cubit says "No supported shells were found." and **New terminal** stays disabled until the window is opened again. If a shell cannot start, the reason stays above the empty panel, for example "Work Item Workspace is unavailable." There is no retry button. **New terminal**, or hiding and showing the panel, tries again. The shell receives every environment variable that Cubit itself was started with, including keys you exported. Agents receive only a short list. Cubit adds no stored account key. The shell you pick is remembered only until the window closes. [Automatic start](../../src/renderer/src/components/terminal/useTerminals.ts), [shell list](../../src/main/terminal/shells.ts), [process start](../../src/main/terminal/TerminalService.ts) and [start directory](../../src/main/projects/ProjectService.ts).

**Possible problem** — The terminal panel is open for Daily Briefing. You click a tab of another Project to read something, and Cubit starts a shell there because that Project had none. The same can happen when a restart restores an open panel. On Windows the new shell is usually `cmd`, even if you chose `pwsh` yesterday, because the choice is not saved. After a restart nothing says that the server on localhost:5173 ended with Cubit.

**Option** — Start a shell only when you ask for one, say beforehand which shell opens in which folder, and remember the preferred shell. The trade-off is one extra click when you switch Projects with the panel open.

**Related decision** — Follow the active workspace by default. Show the actual session context, offer a matching terminal on mismatch and support pinning. See [NAV-15](navigation.md#nav-15-panels-and-focus).

**Keyboard decision** — Ctrl+J toggles the bottom panel. Ctrl+backquote targets Terminal. Ctrl+Shift+backquote creates a terminal on Windows. See [NAV-16](navigation.md#nav-16-shortcut-conflicts).

**Your decision** — Approved TERM-01a to TERM-01h and TERM-01k to TERM-01l. A shell starts only when asked for. The default shell follows VS Code. TERM-01i and TERM-01j are deferred. The later decision in [CMP-21](comparison.md#cmp-21-commands-you-start-often) adds named commands.

### TERM-01 recommendations for review

- **TERM-01a · Keep** — Showing an empty terminal with the button, menu or shortcut starts one shell in the current workspace and puts the cursor in it. Hiding the panel or changing tabs leaves shells running. The plus opens another.
- **TERM-01b · Change** — Start nothing when the panel is merely visible after a restart, a Project switch or opening a floating window. Show **Open terminal** instead, focused by the terminal shortcut. The alternative is today's automatic start, which saves a click but runs your shell profile unasked.
- **TERM-01c · Explain** — Under **Open terminal** show the shell and folder, for example "PowerShell in …\detect-first-launch". Session labels follow [NAV-15n](navigation.md#nav-15-panels-and-focus).
- **TERM-01d · Explain** — If the Work Item has no worktree yet, say "No worktree yet. Opens in the Project folder on `main`." When the worktree appears later, leave that shell where it is and offer **Open worktree terminal**.
- **TERM-01e · Add** — Choose the shell as VS Code does. On Windows use the newest PowerShell found: PowerShell 7, then a preview version, then Windows PowerShell. macOS and Linux keep the login shell. The arrow menu beside the plus gets **Select default shell…**. The choice is saved, applies to new terminals only and is also shown in Settings → Terminal.
- **TERM-01f · Change** — In the shell menu write **PowerShell**, **Windows PowerShell**, **Command Prompt** and **Git Bash** instead of `pwsh`, `powershell`, `cmd` and `bash`. As in VS Code, leave out Windows PowerShell when a newer PowerShell is installed, but offer it under **Select default shell…**. Mark the default. Choosing another shell opens it once. Look for newly installed shells each time the menu opens.
- **TERM-01g · Add** — After a restart show "2 terminals ended when Cubit closed" with their labels, **Open again** and **Dismiss**. Open again starts the same shell in the same folder. It never repeats the last command.
- **TERM-01h · Recover** — When a shell cannot start, name it and the cause: "PowerShell could not start. The folder no longer exists." Offer **Try again** and **Choose another shell**. If none was found, offer **Look again**. Never retry in a loop.
- **TERM-01i · Defer** — Saving terminal output across restarts. It would put passwords and tokens printed in a shell on disk. A saved list of folders and shells is enough for TERM-01g.
- **TERM-01j · Add** — Named Project commands such as **Start development server**, with **Run**, **Stop** and **Open in Browser**, under the rules in [CMP-21](comparison.md#cmp-21-recommendations-for-review).
- **TERM-01k · Protect** — A terminal that becomes visible never takes the keyboard focus by itself. Only the button, its shortcut or a click does. Today it asks for the focus after a tab switch, so text meant for a message could run in a shell.
- **TERM-01l · Explain** — In Settings → Terminal say "Terminals receive the same environment variables as Cubit, including keys you exported. Agents receive only a short list."

**Application work** — The default shell becomes a setting. The order for Windows follows [VS Code's search for PowerShell](https://github.com/microsoft/vscode/blob/cf7f2fc413db5784bb4b103ada8fa7b27cc3fbfb/src/vs/base/node/powershell.ts) and its [terminal profiles](https://code.visualstudio.com/docs/terminal/profiles). TERM-01g needs a small saved list with shell, folder and label. A failed start needs a specific reason.

**Still to verify** — Whether text typed right after a tab switch can reach the shell today.

### TERM-01 examples to verify

1. Open a terminal in Daily Briefing, then click a tab of a second Project. Verify the panel shows **Open terminal** and no new process exists. Press the terminal shortcut and verify exactly one shell starts in the named folder.
2. Choose Command Prompt under **Select default shell…**, open two terminals and start a server in one. Restart Cubit. Verify "2 terminals ended when Cubit closed", nothing on port 5173 and no new shell. Choose **Open again** once and verify two idle shells in the old folders.
3. Delete the worktree folder outside Cubit and choose **Open again**. Verify the message names the missing folder, the entry stays and no shell opens elsewhere.
4. Leave the terminal open, switch to another Conversation tab and type at once. Verify the text is in the message field and nothing reached a shell.

## TERM-02 Select, split and close

**Today** — The plus button starts another terminal and its arrow starts one with a different shell. **Split terminal** puts a second pane beside the first. From two terminals on, a list on the right shows them by shell name only, so two PowerShell sessions look alike. All Work Items of Daily Briefing share this list. The X hides the panel and every shell keeps running. The trash icon and Ctrl+Shift+W end the shell at once, without a question, even while the development server on localhost:5173 runs in it. Its output is gone. Closing the last terminal also hides the panel. **Maximize panel** covers the editors and **Restore panel** brings back the earlier height. Another window has its own terminals and cannot show these. · [Trace](evidence/terminal.md#terminalpaneltsx)

**What ends or keeps a shell** — Quitting, installing an update and resetting saved data end every shell. Cubit asks about an active Implementation Run, but does not mention terminals. If you type `exit` or the shell crashes, its pane disappears together with the exit code. Closing a floating window or deleting a Project does not end its shells. They keep running until Cubit quits, and no view shows them any more. If the main window's page crashes, the shells of all windows end. Cubit has no action that removes a Work Item's worktree, so it never has to close a shell for that. [Sessions](../../src/renderer/src/components/terminal/useTerminals.ts), [panel](../../src/renderer/src/components/terminal/TerminalPanel.tsx), [processes](../../src/main/terminal/TerminalService.ts) and [closing Cubit](../../src/main/AppLifecycle.ts).

**Possible problem** — You move the Daily Briefing Conversation to a floating window, start `pnpm dev` in its terminal and close the window. From the source, the shell is not stopped and no other window lists it, so port 5173 stays busy until Cubit quits. The opposite also happens. If a shell ends with an error, its pane closes at once and takes the message "terminal exited 1" with it.

**Option** — No terminal runs without a place where you can see and stop it, and a failed shell stays until you have read why. The trade-off is one more question when closing a window and one more key press after a failure.

**Related decision** — Hide preserves processes. Restore recovers the previous size. Confirm termination of a known busy shell. See [NAV-15](navigation.md#nav-15-panels-and-focus).

**Keyboard decision** — With terminal focus, Ctrl+PageUp and Ctrl+PageDown select sessions. Retire Ctrl+Shift+W as a shell termination command. Route it to guarded window close on Windows. See [NAV-16](navigation.md#nav-16-shortcut-conflicts).

**Your decision** — Approved TERM-02a to TERM-02j and TERM-02l. Closing a floating window asks about busy terminals and then ends them. TERM-02k is deferred.

### TERM-02 recommendations for review

- **TERM-02a · Keep** — New, split, select, cycle, Maximize and Restore work as today. Closing the last pane hides the panel. Hide, Terminate and the question for a busy shell follow [NAV-15q](navigation.md#nav-15-panels-and-focus).
- **TERM-02b · Protect** — Before a floating window closes, list its busy terminals: "`pnpm dev` is still running in this window." Offer **End and close** and **Cancel**. End idle shells without asking. No process may continue without a window.
- **TERM-02c · Recover** — If a shell ends with an error, keep its pane and output and show "PowerShell ended with code 1" with **Open again** and **Close**. Enter closes it. Code 0 closes at once, as today. Some shells return the last command's code, so this can also appear after typing `exit`.
- **TERM-02d · Protect** — Cubit cannot always tell whether a shell is busy. If it does not know, ask "A command may still be running" instead of ending it silently. A shell that reports its prompt counts as idle.
- **TERM-02e · Explain** — When the panel is hidden, say "3 terminals open, 1 busy" in the tooltip of the terminal button. Do not add a badge, because [FLOW-04](journeys.md#flow-04-pick-up-assigned-work) reserves badges for failures.
- **TERM-02f · Change** — Keep **Split** and **Terminate session** in the toolbar for the active pane, however many sessions exist. Today they move into the session list, and become visible only on hover, once there are two.
- **TERM-02g · Add** — Put the program's own window title in the session label, such as "pnpm dev · PowerShell", and offer **Rename…** in the row menu. Two shells in the same folder otherwise look alike. A given name lasts until the session ends.
- **TERM-02h · Add** — Let the user resize split panes with a divider that follows [UI-01](#ui-01-dividers). Today all panes have equal width.
- **TERM-02i · Explain** — Disable **Split** when a pane would become narrower than 240 px and say "Not enough room. Open a new terminal instead." In a narrow window replace the session list with one **Sessions** menu.
- **TERM-02j · Protect** — If one window crashes, terminals of other windows keep running. Today a crash of the main window ends all of them, and the other windows are not told.
- **TERM-02k · Defer** — Showing or moving one live session between windows. It needs a shared session list and stored output.
- **TERM-02l · Protect** — Deleting a Project or a Work Item names its open terminals in the question and ends them with it. Today they keep running until Cubit quits, and no view shows them.

**Application work** — The main process must know which window owns which terminal. The exit code must be sent as data. A live terminal cannot move to another window, so TERM-02b does not offer that.

**Still to verify** — That shells of a closed floating window keep running, as the source suggests. Start a server there, close the window and check its port.

### TERM-02 examples to verify

1. Start a server on port 5173 in a floating window and close the window. Choose **Cancel** and verify the server still answers. Repeat with **End and close** and verify the port is free. No question appears for an idle shell.
2. Run a shell whose profile ends with an error. Verify its last lines and exit code stay visible, **Open again** starts one shell and the failed pane closes only when asked.
3. Open three panes at 700 px and shrink the window to 400 px. Verify every session can still be selected and terminated by keyboard and that **Split** explains why it is disabled.
4. Start a server in a terminal of Daily Briefing and delete the Project. Verify the question names it, **Cancel** changes nothing and after deletion the port is free.

## TERM-03 Keyboard and clipboard

**Today** — The "…" menu offers **Copy selection**, **Paste**, **Select all** and **Clear terminal**, plus scrolling by page, to the top and to the bottom. Ctrl+Shift+C, V, A and K do the same as the first four. There is no search in the output. If you paste several lines, Cubit does not ask or show them first. Unless the running program treats pasted text as one block, every line runs as soon as it arrives. **Clear terminal** deletes the scrollback without a question. Web addresses open in the system browser with Ctrl+click, and a hint says so. File paths such as `src/launch.ts` are not links. **Previous command** and **Next command** need marks from the shell. Cubit adds them only to PowerShell. In `cmd` these items do nothing. · [Trace](evidence/terminal.md#terminalinstancets)

**When it fails** — Messages from Cubit appear inside the terminal text, for example "Could not read the clipboard. Use the system paste shortcut." or "Terminal process has exited." They look like output of the command. Copying gives no confirmation, and nothing happens if no text is selected. Programs in the terminal cannot read or change the clipboard. Only http and https links open. For a link whose text hides its address, the hint shows the real one. Cubit also takes some shell keys: Ctrl+P and Ctrl+K open Search even while you type in the terminal, and an installed build blocks Ctrl+R before the shell can receive it. [Clipboard, links and Clear](../../src/renderer/src/components/terminal/TerminalInstance.ts), [keys](../../src/renderer/src/components/terminal/useTerminalKeyboard.ts), [Search keys](../../src/renderer/src/components/sidebar/Sidebar.tsx) and [link filter](../../src/main/windows/AppWindows.ts).

**Possible problem** — `pnpm test` fails in the Daily Briefing terminal. You select the error and right-click → **Copy**. From the source, this does nothing and says nothing. You then copy it by keyboard, move to the Conversation and paste. Nothing tells the agent which folder it came from. Later you paste four lines from a README into Command Prompt, and each line runs immediately.

**Option** — Give the terminal its own right-click menu with **Add to message**, a search field and one question before a risky paste. The trade-off is one new small package for search and an occasional question.

**Keyboard decision** — Windows Ctrl+C copies a selection or sends interrupt when none is selected. Ctrl+V pastes. Route chords and shell exceptions by platform. Retire Ctrl+Shift+K for Clear. See [NAV-16](navigation.md#nav-16-shortcut-conflicts).

**Your decision** — Approved TERM-03a to TERM-03l. Terminal output becomes a chip in the message. The package `@xterm/addon-search` may be added.

### TERM-03 recommendations for review

- **TERM-03a · Keep** — Ctrl/Cmd+click opens a link, a plain click never does, and the hint shows the real address behind a labelled link. Page, top and bottom scrolling work in every shell. Keys follow [NAV-16n](navigation.md#nav-16-shortcut-conflicts).
- **TERM-03b · Change** — Give the terminal its own right-click menu: **Add to message**, **Copy**, **Paste**, **Select all**, **Find…** and **Clear**, with shortcuts. Copy and Add to message need a selection. Today the menu for text fields opens, with Undo and Cut.
- **TERM-03c · Add** — **Add to message** puts the selected output into the draft as a small chip, as in T3 Code, for example **PowerShell lines 212-225**. Click it to read the full text and its source, "Terminal · Detect first launch of the day". The text is a copy and does not change later. It cannot be edited. To leave out a secret, remove the chip and select less, or paste the text. Nothing is sent.
- **TERM-03d · Explain** — Name the receiver in the menu: **Add to “Detect first launch of the day”**. Use the last focused Conversation of that workspace. If there is none, disable the item with "Open a Conversation first." The agent receives the text as marked terminal output with its source, not as your instruction. Output of 32 KB or more becomes a text file, as in [CHAT-03j](execution.md#chat-03-compose).
- **TERM-03e · Protect** — Before pasting several lines into a shell that would run them at once, show the text and ask "Paste 4 lines into Command Prompt? Each line runs immediately." Offer **Paste**, **Paste as one line** and **Cancel**. Do not ask when the shell itself holds pasted lines for review.
- **TERM-03f · Explain** — Add **Do not ask again** to that question and **Ask before pasting several lines** to Settings → Terminal. The rule covers the shortcut, both menus and middle-click.
- **TERM-03g · Add** — Ctrl/Cmd+F in the terminal opens **Find in terminal** with the number of matches, Enter and Shift+Enter to move, and Escape to return to the prompt. Search the kept lines of this pane only and start at the newest match.
- **TERM-03h · Change** — Show Cubit's own messages, such as "Could not read the clipboard", in a line above the terminal with **Dismiss**. Today they are written into the output, look like shell text and can be copied with it.
- **TERM-03i · Explain** — Disable **Previous command** and **Next command** until the shell reports its prompts, with "This shell does not mark commands. Use PowerShell." Today they stay enabled and do nothing in Command Prompt and Git Bash.
- **TERM-03j · Add** — Right-clicking a link offers the link menu from [UI-02e](#ui-02-text-context-menu). Where Ctrl/Cmd+click opens an address follows [TOOL-08f](#tool-08-embedded-browser). Paths such as `src/launch.ts:12` open the file preview at that line.
- **TERM-03k · Protect** — Make terminal output readable for screen readers when one is active, with **Automatic**, **On** and **Off** in Settings → Terminal. Today this mode of the terminal component is not used.
- **TERM-03l · Change** — Let Ctrl+R reach the shell, where it searches earlier commands. Installed versions of Cubit block it today. Which other keys Cubit keeps, such as Ctrl+P and Ctrl+K for Search, follows NAV-16n and is shown in the shortcut list.

**Application work** — TERM-03g adds the package `@xterm/addon-search`, which the user approved. The chip is a new kind of message part. It must be saved with the shared draft and with the sent message. TERM-03e can use the mode in which a shell reports that it holds pasted lines. Under [NAV-16n](navigation.md#nav-16-shortcut-conflicts) the terminal needs one list of keys that Cubit keeps.

**Still to verify** — The right-click finding above, multiline paste per shell, and keys inside full-screen programs such as `vim` and `less`.

### TERM-03 examples to verify

1. Select 14 lines of a failed test and choose **Add to message**. Verify one chip appears at the cursor, a click shows all 14 lines and their source, nothing was sent, and one undo removes it. Clear the terminal and restart. Verify the chip still holds the same lines.
2. Copy `cd app`, `del *.log` and `dir` as three lines and paste them into Command Prompt by keyboard and by menu. Verify both ask first, and **Cancel** sends no character to the shell.
3. Search for "Error" in 900 lines while the server keeps printing. Verify the view does not jump, the count updates on the next step, and Escape returns focus to the prompt.

## UI-01 Dividers

**Today** — You can drag six kinds of divider. Two are in the sidebar, three are around the editors, and one sits between editor groups. All highlight on hover, show the new layout while you drag and save it on release. They differ in the rest. The sidebar dividers move by 5 points with the Up and Down keys, between 15 and 85%. The side panels and the terminal move by 16 pixels and collapse if you drag them below half their minimum size. Editor groups range from 10 to 90%. Only a divider between editor groups returns to its default, 50%, on a double-click. No divider shows its current size, and Escape does not cancel a drag. The two halves of **Split Editor in Group** and split terminals cannot be resized. · [Trace](evidence/sidebar.md#sidebarsplittsx)

**What is saved where** — The split between Conversations and Projects is a setting called **Sidebar conversation space**, so all windows change at once. The split between Projects and Ideas, both side panel widths and the terminal height are saved outside Settings. Windows share these values but read them only when they open, so the window you changed last decides the next start. Editor group sizes belong to each window. A collapsed panel reopens at its earlier size. With the arrow keys a panel stops at its minimum and does not collapse. After you make the window narrower, the saved panel widths stay the same and the editors get what is left. [Sidebar dividers](../../src/renderer/src/components/sidebar/SidebarSplit.tsx), [outer panels](../../src/renderer/src/app/PanelResizeHandles.tsx), [saved sizes](../../src/renderer/src/app/useWorkbenchPanels.ts) and [editor groups](../../src/renderer/src/components/workbench/WorkbenchEditors.tsx).

**Possible problem** — You double-click the divider beside the terminal and it resets, once [NAV-15k](navigation.md#nav-15-panels-and-focus) is built. The same double-click between **Projects** and **Ideas** does nothing. You drag that divider too far and press Escape, which does not cancel. Only dividers between editor groups use the same highlight for hover and keyboard focus. In a 300 px high window a list can shrink until no row is readable.

**Option** — Apply the rules approved for outer panels to every divider in Cubit. Units and limits may differ, but pointer, keyboard, cancel and reset behave the same.

**Related decision** — For outer panels, show collapse feedback, cancel with Escape and double-click to reset the dimension. See [NAV-15](navigation.md#nav-15-panels-and-focus).

**Your decision** — Approved UI-01a to UI-01i.

### UI-01 recommendations for review

- **UI-01a · Keep** — Sizes change while dragging and are stored on release. Arrow keys work on every focused divider. Outer panels move by 16 px, sidebar lists and editor groups by five percentage points.
- **UI-01b · Change** — Use one behavior everywhere: the same highlight on hover and keyboard focus, a pointer area at least 8 px wide, Escape to cancel and double-click to reset. This extends [NAV-15j and NAV-15k](navigation.md#nav-15-panels-and-focus) to sidebar lists, editor groups and terminal panes.
- **UI-01c · Explain** — Name both sides and their sizes, for example "Conversations 40%, Projects 60%", beside the divider while dragging and to screen readers. Today a screen reader hears one number without its meaning.
- **UI-01d · Protect** — If a drag is interrupted by a dialog, another window or a lost pointer, return to the last stored size. A click without movement stores nothing.
- **UI-01e · Protect** — Keep each sidebar list at least as high as its heading and one row. If the window is too low for three lists, let the whole sidebar scroll instead of clipping.
- **UI-01f · Change** — Remember both sidebar proportions per window, like other panel sizes under [NAV-15r](navigation.md#nav-15-panels-and-focus). Remove **Sidebar conversation space** from Settings. Today one of the two is a setting for all windows and the other is not.
- **UI-01g · Change** — Defaults for reset are 50/50 for **Conversations** and **Projects**, 67/33 for both together and **Ideas**, and equal sizes for editor groups and terminal panes. **View → Reset panel sizes** includes them.
- **UI-01h · Add** — Home and End move a focused divider to its smallest and largest size. Enter resets it, so that double-click has a keyboard equivalent.
- **UI-01i · Verify** — After releasing a sidebar divider, check that it does not jump back for a moment while the setting is being stored.

**Application work** — UI-01f removes the setting **Sidebar conversation space**. The Sidebar part of Appearance in [SET-01](settings.md#set-01-find-a-setting) then keeps only the grouping. Sizes per window depend on NAV-15r.

**Still to verify** — How narrow the editors become when the window is made smaller.

### UI-01 examples to verify

1. Focus the divider between **Conversations** and **Projects** with the keyboard. Verify a visible highlight. Press Down twice, End and Enter. Verify the announced sizes, then 50/50 after a restart.
2. Drag the same divider and press Escape before releasing. Repeat and switch to another application during the drag. Verify the old size returns both times and nothing is stored.
3. Give two windows different proportions and restart. Verify each keeps its own. Reduce one to 400 × 300 px and verify each list still shows its heading and one row.

## UI-02 Text context menu

**Today** — Right-click in a text field, or on selected text, to open a small menu. A field offers **Undo**, **Redo**, **Cut**, **Copy**, **Paste** and **Select All**. Selected text elsewhere offers only **Copy**. On a misspelled word, suggestions come first, or **No spelling suggestions**, followed by **Add to dictionary**. Spelling is checked in all preferred languages of the operating system together. Cubit has no setting for languages or for turning it off. Code, passwords, repository folders and Project checks are not checked. The arrow keys, Enter and Escape work inside the menu. An added word counts everywhere in Cubit, not only in "Detect first launch of the day". Cubit cannot show or remove added words. · [Trace](evidence/common.md#textcontextmenutsx)

**When it fails** — If the text changes while the menu is open, for example because new text arrives, your choice does nothing. The new text stays, but Cubit does not explain it. The same happens after the page changed. Other failures show "The editing action could not be completed." On pages in the embedded browser **Add to dictionary** is always disabled, without a reason, because that browser keeps nothing. On Windows and Linux Electron downloads missing dictionaries by default. Cubit does not show if a download fails. Opening this menu with the keyboard still needs a test. [Menu](../../src/renderer/src/components/TextContextMenu.tsx), [spelling and actions](../../src/main/windows/registerSpellchecking.ts), [embedded browser](../../src/main/windows/registerWorkspaceBrowser.ts) and [fields without spelling](../../src/renderer/src/main.tsx).

**Possible problem** — You right-click "Cubitt" in a message, choose the correction and nothing changes, because a dictated word arrived while the menu was open. Cubit rightly refuses to replace text that has changed, but does not say so. You add "Cubit" to the dictionary and do not learn that the word also goes into the dictionary of Windows. On a link in an answer, a right-click shows no menu at all.

**Option** — Keep the present menu and its caution, explain a refused choice, and add the few actions that belong to links. The trade-off is a slightly longer menu.

**Your decision** — Approved UI-02a to UI-02g and UI-02i. UI-02h is deferred.

### UI-02 recommendations for review

- **UI-02a · Keep** — Offer spelling suggestions, Undo, Redo, Cut, Copy, Paste and Select All only where they apply. Never replace text that changed while the menu was open. Return focus and selection to the field.
- **UI-02b · Explain** — When a choice is refused, show "The text changed. Right-click the word again." beside the field. Today the menu closes and nothing happens.
- **UI-02c · Explain** — Name the word and the scope: **Add “Cubit” to dictionary**. Afterwards show "Added to your Windows dictionary. Other apps may use it too." with **Undo**. On macOS name the macOS dictionary and on Linux say "Added for Cubit".
- **UI-02d · Change** — Leave out **Add to dictionary** in the embedded Browser. It can never work there, because that browser keeps no data. Today it is always disabled without a reason.
- **UI-02e · Add** — Right-click a link anywhere in Cubit for **Open in Cubit's Browser**, **Open in system browser** and **Copy link**, as in T3 Code. Show the full address at the top. Failures say "Could not open the link" and keep **Copy link** available.
- **UI-02f · Change** — Open the menu with Shift+F10 or the menu key, placed at the text cursor. Show shortcuts in the rows. Arrow keys move, Enter chooses and Escape returns to the text.
- **UI-02g · Add** — On selected text in an agent answer offer **Add to message**, which inserts it as a quotation into the draft. You can edit it. Terminal output uses the same name but becomes a chip, see [TERM-03c](#term-03-keyboard-and-clipboard).
- **UI-02h · Defer** — Add **Spelling languages** to Settings → General. Today Windows and Linux follow the preferred languages of the system, so English text can look misspelled on a system that lists only Polish.
- **UI-02i · Verify** — Close the menu when the user switches tabs, or when its field or window disappears. Nothing may be changed in the new tab. **Paste as plain text** from [CHAT-03d](execution.md#chat-03-compose) appears here too.

**Application work** — The menu message needs the address of the link and three new actions. Removing a word from the dictionary is possible in Electron.

**Still to verify** — Opening the menu with the keyboard, and whether **Undo** also removes a word from the system dictionary.

### UI-02 examples to verify

1. Misspell a word in a Work Item description, open the menu with Shift+F10 and choose a suggestion with Enter. Verify only that word changes, the cursor stays and one Undo restores it.
2. Open the menu on a word, change the text by dictation and choose the suggestion. Verify the text is untouched and the explanation appears. Repeat while switching to another tab.
3. Add "Cubit" to the dictionary and choose **Undo**. Verify the word is marked again in a second Cubit window and is gone from the system's dictionary.

## UI-03 Hover and focus

**Today** — Some buttons are invisible until you point at their surroundings or reach them with Tab. These are **Copy code**, the time and copy button under a message, the menu of a Conversation in the sidebar, the X on a tab, the button that collapses a board column, and split and close in the terminal list. The formatting tools of a Work Item description appear only while you edit it. Selecting a row or tab does not reveal its buttons. Most icons show their name on hover, keyboard focus and touch. Some show no name at all, for example the copy button under a message and the arrow for choosing a shell. Hover and keyboard focus look the same on sidebar buttons. · [Trace](evidence/common.md#iconbuttontsx)

**Without a mouse** — With the keyboard you can reach every one of these buttons, and each has a name for screen readers. On a touch screen there is no special rule. Most hidden buttons react to a tap although you cannot see them. A disabled button with a tooltip can still be focused, but its tooltip usually repeats the name and does not say why it is disabled. For example, without a Project the title bar still says "Show terminal panel (Ctrl+`)". Touch and screen readers were not tested. [Icon button](../../src/renderer/src/components/IconButton.tsx), [message actions](../../src/renderer/src/components/conversations/TurnView.tsx), [tab button](../../src/renderer/src/components/workbench/WorkbenchTabStrip.tsx) and [styles](../../src/renderer/src/assets/main.css).

**Possible problem** — On a laptop with a touch screen you want to copy a command from an answer. The copy button appears only when a mouse pointer is over the block. With the keyboard you reach a button in Settings, but its focus ring has almost the color of the background. A gray **Split terminal** button repeats its own name and does not say what it waits for.

**Option** — One rule for every control that hides, one visible focus mark and one way to explain a disabled control. The trade-off is slightly more visible icons on touch devices and in selected rows.

**Your decision** — Approved UI-03a to UI-03j.

### UI-03 recommendations for review

- **UI-03a · Keep** — Secondary row actions may appear on hover to keep lists calm. Name and tooltip of an icon button come from the same text, and tooltips also open on keyboard focus and touch.
- **UI-03b · Change** — Use one rule for hidden actions: show them on hover, on keyboard focus, on the selected row and always when the device has touch. This covers code blocks, sidebar rows, tabs, board columns and terminal rows. Messages follow [CHAT-09g](execution.md#chat-09-read-output).
- **UI-03c · Protect** — A hidden action keeps its space, so titles do not move or shorten when it appears. It stays visible while its own menu is open.
- **UI-03d · Protect** — Hiding is allowed only for actions that also exist in a menu or that are repeated on every row. A failure, a request, Stop, Send and Retry are always visible.
- **UI-03e · Change** — Mark keyboard focus with one 2 px outline in the main text color, on buttons, rows, tabs and dividers. Hover changes only the background. Today the standard ring of many buttons has a color close to the background.
- **UI-03f · Explain** — A disabled control says why, on hover, keyboard focus and to screen readers: "Split terminal. Wait until the new terminal has started." Disabled menu items show the reason in a second line, for example **Delete** "Stop the agent first."
- **UI-03g · Change** — Give every icon-only button a tooltip. Missing today are, among others, closing a tab, managing a Conversation, copying a message, the shell list and the terminal menu.
- **UI-03h · Change** — Make each icon button respond in an area of at least 24 × 24 px, even if the icon is smaller. Neighboring areas must not overlap.
- **UI-03i · Protect** — Escape closes a tooltip and leaves the dialog open. A tooltip never contains a button or information that exists nowhere else.
- **UI-03j · Verify** — Go through Sidebar, Conversation, board, terminal and Settings with Tab only, then with touch only, at 400 px width and 200% zoom. Every action in reach of a mouse must be reachable.

**Application work** — UI-03b extends [NAV-06](navigation.md#nav-06-managing-a-conversation) and [NAV-09](navigation.md#nav-09-view-selection), which approved hover and keyboard focus, by the selected row and touch. Many buttons do not use the shared icon button and must be changed one by one.

**Still to verify** — How visible the focus ring is on screen, and how Windows reports touch on a laptop that also has a mouse.

### UI-03 examples to verify

1. With only the keyboard, copy a code block, rename a Conversation, collapse a board column and split a terminal. Verify focus is always visible and each button is named before it is used.
2. On a touch laptop, open the same places without a mouse. Verify the actions are visible, titles do not move, and one tap runs an action instead of only showing its tooltip.
3. Open the menu of a running Conversation. Verify **Delete** is disabled with its reason. When the agent finishes in another window, verify it becomes available without reopening the menu.

## UI-04 Reading streamed Markdown

**Today** — New words fade in briefly while an agent writes. If your system asks for reduced motion, they appear at once. If you are at the end of the Conversation, the view follows. If you scrolled up, it stays where it is and shows **Scroll to latest message**. Each tab remembers its position. **Copy code** copies only that block and also works during the answer. The copy button under a finished message copies the whole message as Markdown. Long code lines scroll sideways inside their block. A single paragraph or code block of more than 4,096 characters appears as plain text first. It gets its formatting and **Copy code** only when the Turn ends, so the page can shift then. · [Trace](evidence/common.md#assistantmarkdowntsx)

**When it fails** — Copying shows no confirmation and no error. A failed copy only creates an entry under **Settings → Diagnostics**. If a Codex answer cites web pages, the copied Markdown contains invisible marks and source codes instead of the links you see. Links to files such as `src/launch.ts` are shown as plain text. An email link looks like a link, but a click does nothing. Images from the web are not loaded. The small icon of a cited site is loaded from that site as soon as the citation appears. [Markdown and Copy code](../../src/renderer/src/components/AssistantMarkdown.tsx), [streaming](../../src/renderer/src/components/StreamingMarkdown.tsx), [message copy](../../src/renderer/src/components/conversations/TurnView.tsx) and [following](../../src/renderer/src/components/conversations/ConversationScrollArea.tsx).

**Possible problem** — The agent writes "I changed launch.ts" with a link to `src/launch.ts`. In Cubit this looks like ordinary text, because links that are not web or mail addresses are removed. Further down it writes a long configuration file. While it is being written, a block over 4,096 characters loses its code style and its **Copy code** button. Both return when the answer ends, and the text can move.

**Option** — Keep the quiet streaming, make references to files work, and give long code its frame from the start. The trade-off is that file links need the workspace of the Conversation, so they cannot work in an Idea without a repository.

**Your decision** — Approved UI-04a to UI-04g and UI-04j to UI-04k. UI-04h and UI-04i are deferred.

### UI-04 recommendations for review

- **UI-04a · Keep** — New text fades in briefly, and not at all when the system asks for less motion. Finished paragraphs stay still. Reading position, copy confirmation and failure text follow [CHAT-09](execution.md#chat-09-read-output).
- **UI-04b · Explain** — Say what each button copies: **Copy code** copies only the code, **Copy message as Markdown** copies the whole message with its marks. Use these names in tooltips. Copying a selection copies what you see.
- **UI-04c · Add** — Make file references in answers open the file preview at the named line, for example `src/launch.ts:12`. Use the Conversation's worktree and show its name. If the file is missing, say "Not found in this worktree." Folders open **Files**.
- **UI-04d · Protect** — Link only paths inside the workspace. Show any other address as text with the address readable. Never open or run a local file directly from an answer.
- **UI-04e · Change** — While a long code block is still being written, show it in its code frame with **Copy code** and "Formatting when finished". Large blocks may stay without other formatting until the answer ends.
- **UI-04f · Explain** — Cubit does not load remote pictures in answers, which protects privacy. Show the description of the picture and **Open picture in browser** instead of a broken image.
- **UI-04g · Protect** — Text selected in the paragraph that is still growing must stay selected until the user copies it or clicks elsewhere. If that is not possible, wait with updating that paragraph.
- **UI-04h · Defer** — Add **Wrap lines** to code blocks and remember it for all of them. Off by default, because wrapping can hide indentation.
- **UI-04i · Defer** — Add **Put in terminal** to shell code. It places the text at the prompt of the matching terminal without pressing Enter and follows the paste rule in [TERM-03e](#term-03-keyboard-and-clipboard). T3 Code runs such a block directly, which is faster but less careful.
- **UI-04j · Change** — Copied answers contain normal links with title and address. Today an answer from Codex with web sources is copied with invisible marks and internal codes instead. A mail link opens your mail program, or is shown as plain text.
- **UI-04k · Protect** — Nothing in an answer may contact a website by itself, except the icon of a cited source as approved in [CHAT-09k](execution.md#chat-09-read-output). An image address must not be able to pass as such an icon.

**Application work** — UI-04c needs one safe way to turn a written path into a file of the workspace and to open it at a line. TERM-03j and [NAV-07n](navigation.md#nav-07n-repository-file-search) use the same one.

**Still to verify** — Selection during streaming and the change of layout at the end. Rendering of streamed text changed in dev. Whether an image address in an answer can load a site icon without a click.

### UI-04 examples to verify

1. Ask for a summary that links `src/launch.ts:12` and a missing file. Verify the first opens at line 12 of this worktree although another Work Item has the same file. The second explains itself.
2. Let the agent write a 9,000 character file. Copy the code halfway and again at the end. Verify the first copy holds all text received so far, the second the full file, and the reading position does not move.
3. Turn on reduced motion and select a sentence in the last paragraph while text arrives. Verify nothing fades, the selection remains and Ctrl/Cmd+C copies exactly that sentence.
4. Copy an answer from Codex that cites two web pages and paste it into a text editor. Verify both appear as readable links.

## UI-05 Notices and diagnostics

**Today** — Error notices appear in the bottom right corner, one below the other, and stay until you dismiss them or the error goes away. Dismissing hides the text. It does not fix the cause and leaves no entry behind. Apart from these notices, Cubit saves a diagnostic report when a Run fails, an unexpected error occurs, a window crashes, or the last session did not close normally. Nothing tells you during the session. At the next start a notice says "2 diagnostic reports from your previous session." and offers **Open Diagnostics**. The list in **Settings → Diagnostics** shows the ten newest reports with type, number of occurrences, last time and three lines of the error. There is no way to see more, and no link to the Work Item. · [Trace](evidence/diagnostics.md#diagnosticscontenttsx)

**What stays behind** — Dismissing the notice in one window clears it in all, and the reports remain. Each report is an unencrypted file on this computer. It can contain the complete Conversations and code changes of the Work Items that were running or viewed last. The oldest is removed when an eleventh arrives. **Delete diagnostic report** removes one immediately, without a question. Deleting "Detect first launch of the day" does not remove reports that contain it. Nothing is sent. **Save diagnostic report** only writes a file you choose. If Cubit cannot read its report storage, that notice cannot be dismissed. [Notices](../../src/renderer/src/components/GlobalNoticeStack.tsx), [diagnostics notice](../../src/renderer/src/components/diagnostics/DiagnosticNotice.tsx), [list](../../src/renderer/src/components/diagnostics/DiagnosticsContent.tsx) and [stored reports](../../src/main/diagnostics/DiagnosticService.ts).

**Possible problem** — An agent Run for "Detect first launch of the day" fails. You see it, retry and finish. Next morning Cubit says "1 diagnostic report from your previous session". You open Diagnostics and find "failed run · 1 occurrence" with three lines of error and no link to the Work Item. Ten later failures would also have pushed out the report of a real crash. Meanwhile an error that Cubit cannot clear stays in the corner without a way to close it.

**Option** — Give each message one place: beside the action, in the corner for a moment, or in Inbox until it is solved. Diagnostics then holds only problems of Cubit itself. The trade-off is that failed Runs leave the diagnostics count and depend on Inbox.

**Your decision** — Approved UI-05a to UI-05j and UI-05l. UI-05k is deferred.

### UI-05 recommendations for review

- **UI-05a · Keep** — Repeated errors are counted instead of repeated. Reports stay on this computer. The notice after a crash opens Diagnostics directly and closing it in one window closes it in all.
- **UI-05b · Change** — Use one order. An error appears beside the control that caused it. If that place is gone, use a corner notice. If the user must still act, the item is in [Inbox](navigation.md#nav-08-inbox-and-account) and its record carries the mark from [FLOW-04](journeys.md#flow-04-pick-up-assigned-work).
- **UI-05c · Change** — Use one kind of corner notice for all messages, at the top right below the tabs, so it never covers Send or a terminal prompt. Confirmations leave after four seconds, and hovering or focusing pauses this. Errors stay. Show three at most, then **2 more**.
- **UI-05d · Explain** — Closing a notice never solves the problem. If something is still open, the tooltip says "Hide. Stays in Inbox." Every notice can be closed, also when Cubit cannot repair its cause.
- **UI-05e · Protect** — Notices appear above open dialogs, never take the keyboard focus and are read once. From the source, a notice today lies below the dimmed area of an open dialog.
- **UI-05f · Change** — Remove failed Runs from the "previous session" notice, because Inbox already shows them. Keep it for crashes, unexpected exits and errors of Cubit: "Cubit closed unexpectedly. A report is ready." with **View report** and **Dismiss**.
- **UI-05g · Protect** — Keep the last ten reports of Cubit's own problems and, separately, the last ten of failed Runs. Mark reports not yet opened as **New**.
- **UI-05h · Change** — Replace internal names with **Cubit closed unexpectedly**, **A Cubit window crashed**, **Error in Cubit** and **Agent Run failed**. Show the affected Work Item with **Open Work Item**, or "Work Item was deleted".
- **UI-05i · Add** — **Show details** opens the complete error text with **Copy error**. For repeated errors add "First 09:12, last 09:40. Details are from the first time." Today only three lines are visible and nothing opens the rest.
- **UI-05j · Recover** — After deleting a report, show "Report deleted" with **Undo** for ten seconds. Today it is gone at once. Add **Delete all…** with one question.
- **UI-05k · Defer** — Live processes, memory history and timing traces, as on T3 Code's Diagnostics page. Helpful for developing Cubit, but not needed to solve a user's problem.
- **UI-05l · Protect** — Deleting a Work Item or Project also deletes the kept reports that contain its messages or code, and the question says so. Today those reports stay on the computer.

**Application work** — The two groups of reports need separate limits. The list needs the Work Item and an "opened" mark per report. [TASK-14k](tasks.md#task-14-assignment-and-routing) removes the task source notices from the corner.

**Still to verify** — Whether a notice is really covered by an open dialog.

### UI-05 examples to verify

1. Let one Run fail and retry it successfully. Restart. Verify no diagnostics notice, no entry in Inbox and one **Agent Run failed** report that opens the Work Item.
2. End Cubit's process while a dialog is open in a second window. Restart. Verify one notice in both windows. Close it in one, verify it goes in both, and the report still says **New** until opened.
3. Make the reports folder unreadable. Verify an understandable error that can be closed, no loop of notices, and normal work elsewhere.
4. Delete a Work Item that appears in two reports. Verify the question mentions them and both are gone, while reports of other Work Items remain.

## UI-06 Export evidence

**Today** — At the bottom of a Work Item, below **Delete Work Item**, a download icon exports a debug report. **Settings → Diagnostics** saves an automatic report in the same way. Cubit first says "Review this report before sharing." and offers **Save report** and **Cancel**. You cannot look at the report at that point. Then you choose where to save one JSON file. Nothing is sent. For "Detect first launch of the day" the file contains the whole Work Item, all its Conversations with prompts, answers and command output, the current code changes, and new files that Git does not ignore. Attached files are left out, but their names are included. After saving, Cubit shows neither a confirmation nor the path. Cancelling looks the same. · [Trace](evidence/diagnostics.md#diagnosticexporttsx)

**What redaction misses** — Cubit removes common passwords, tokens, email addresses and the name of your home folder by matching patterns. It misses, for example, `SECRET_KEY=…`, a password in `postgres://user:password@localhost`, `const password: string = "…"` and several kinds of token without a telling name. Project, branch and customer names stay. If `.env` is not in `.gitignore`, its content is exported too. A report holds about 2 million characters. Longer ones lose the newest Turns first and say "[truncated: report limit]". If Git takes too long or one diff is over 1 MB, all current changes are missing and the report says so. If saving fails, the reason appears below the icon. [Export](../../src/renderer/src/components/diagnostics/DiagnosticExport.tsx), [saving](../../src/main/diagnostics/registerDiagnostics.ts), [content](../../src/main/diagnostics/collectEvidence.ts) and [redaction](../../src/main/diagnostics/redact.ts).

**Possible problem** — You export a report for "Detect first launch of the day" to attach to a public issue. Cubit asks you to review the report before sharing, but it has not been collected yet and cannot be opened. The file contains your messages to the agent, its commands and the code changes, including new files that are not in Git. The text before saving says only that sensitive information may remain "in text or code". After saving, no message says where it is.

**Option** — Collect first, show exactly what will be saved, let the user leave parts out, then save that same text. The trade-off is one dialog instead of two system questions. A shorter report may also make some problems harder to solve.

**Your decision** — Approved UI-06a to UI-06f and UI-06h to UI-06m. Messages, task text and code are not preselected. UI-06g is deferred.

### UI-06 recommendations for review

- **UI-06a · Keep** — Cubit never sends a report. It removes likely passwords, keys, email addresses and user folders before shortening text. Contents of attachments and environment variables are never included.
- **UI-06b · Change** — Replace the single download icon at the end of the Work Item with **Save problem report…**. Use the same name and dialog in Settings → Diagnostics. "Save" must never sound like "send".
- **UI-06c · Add** — Open a preview with one checkbox per part and its size: **Cubit and system**, **Error**, **Status and steps**, **Task text and plans**, **Messages (214)**, **Agent commands and results**, **Code changes (5 files)**, **New files not in Git (2)** and **Timing**.
- **UI-06d · Protect** — Preselect only **Cubit and system**, **Error**, **Status and steps** and **Timing**. The user adds messages, task text and code on purpose. The alternative is everything preselected, which helps the person who investigates but shares more by default.
- **UI-06e · Protect** — Show the final text of each part, searchable. The saved file is exactly this text. Later changes in the Work Item do not enter it. **Refresh** collects again and says so.
- **UI-06f · Explain** — Say what was replaced and what remains: "Replaced 4 possible secrets and 2 email addresses. Names, file names and code can still be private." Never call the report safe or anonymous.
- **UI-06g · Defer** — Add **Also hide these words**, for example a customer's name. Cubit replaces them in all parts and updates the preview. The words are not stored.
- **UI-06h · Explain** — Name what is missing before saving: "Code changes could not be read in time" with **Try again**, or "Messages were shortened to fit." For an active Run say "The agent was still working at 14:32."
- **UI-06i · Change** — After saving show the full path with **Show in folder** and **Copy path**. **Cancel** changes nothing. If writing fails, name the folder and cause, keep the preview and offer **Choose another folder**.
- **UI-06j · Add** — **Copy summary** copies a short text for an issue: versions, system, what failed and when. It never includes messages, task text, code or names of Projects. Do not open or fill in a website.
- **UI-06k · Explain** — In Diagnostics state "Reports kept on this computer can contain messages and code." Unselected parts are left out of the saved file, not deleted from the kept report. **Delete** removes the kept report only, never a file you saved.
- **UI-06l · Protect** — Also replace values such as `SECRET_KEY=…`, passwords in database addresses and passwords in typed code. All three remain readable today. Never include the content of `.env` and key files, even if Git does not ignore them. List only their names.
- **UI-06m · Change** — If a report is too long, leave out the oldest Turns first. Today the newest are lost, and they usually contain the failure. One very large file must not remove all other code changes. Keep the list of files in every case.

**Application work** — Cubit must hold the collected report until it is saved, and the reply must tell saved from cancelled. An earlier storage error must not appear after a successful save. The diagnostics test expects task text in every export and must change with UI-06d.

**Still to verify** — How long collecting takes for a very long Work Item.

### UI-06 examples to verify

1. Put a fake key, an email address and a customer name into a Conversation and add an untracked `notes.txt`. Open the preview. Verify the first two are replaced, code and messages are not selected, and the saved file contains only the selected text.
2. Open the preview, let the agent add a message, then save. Verify the file equals the preview. Save to a full or protected drive and verify the cause, the unchanged selection and success in another folder without collecting again.
3. Cancel in the preview and in the file dialog. Verify no file, no success message and no change to the kept reports. In a second window delete the same report and verify the open preview can still be saved.
4. Add `SECRET_KEY=…` to a Conversation and leave a `.env` file that Git does not ignore. Verify the value is replaced and `.env` appears by name only.
