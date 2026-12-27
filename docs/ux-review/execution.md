# Conversation, planning, implementation and Review

[Flow map](README.md) · [conversations](evidence/conversations.md) · [modelTargets](evidence/modelTargets.md) · [richTextEditor](evidence/richTextEditor.md) · [common](evidence/common.md)

Follow [the Conversation view](../../src/renderer/src/views/ConversationView.tsx), [composer](../../src/renderer/src/components/conversations/composer/ConversationComposer.tsx), [Run contract](../../src/shared/workItems/runs.ts) and [workflow rules](../../CONTEXT.md). The rules describe intended guarantees. Verify runtime enforcement separately for each harness.

### Review status and first questions

All 21 sections contain recommendations. The user answered the 12 questions below on 2026-12-27 and chose the recommended answer each time. The user then decided every remaining recommendation. Each **Your decision** line lists what was approved, deferred or declined. The later decision in [GH-05](github.md#gh-05-automatic-branch-publication) to save finished work changed parts of RUN-04, RUN-06 and RUN-07. The [comparison with T3 Code and VS Code](comparison.md#cubit-beside-t3-code-and-vs-code) changed parts of CHAT-09 to CHAT-11, RUN-01, RUN-03, RUN-05 and RUN-06. The **Today** text was corrected from source at [development snapshot d4e0eda](https://github.com/Vistula-Dev/cubit/tree/d4e0eda). No one ran the app, its tests or a live provider for this review.

| Question                                                                        | Approved answer                                                                              | Where                                                   |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| May work be finished when a final check fails or findings remain?               | Stop, with a recorded **Finish anyway…**                                                     | [RUN-10e to RUN-10g](#run-10-finish)                    |
| What happens when an accepted implementation gets a question or needs no edits? | Warn before reopening and offer a way back to Review                                         | [RUN-09i and RUN-09j](#run-09-return-to-implementation) |
| Should every plan acceptance be confirmed, including revisions?                 | Yes                                                                                          | [RUN-03b and RUN-03c](#run-03-plan-iterations)          |
| What should a revised plan do after the item is Done?                           | Create a follow-up Work Item                                                                 | [RUN-03j](#run-03-plan-iterations)                      |
| Is the time limit per agent turn or per Run, and does waiting count?            | Per turn. After 90 minutes Cubit reminds you and the agent continues. Waiting does not count | [RUN-05f to RUN-05h](#run-05-capacity-and-duration)     |
| May planning continue without an estimate?                                      | Yes, after a failed estimate                                                                 | [RUN-02h](#run-02-estimate)                             |
| How far does **Allow for Run** reach for file changes?                          | Explain the current worktree scope. A narrower scope is deferred                             | [CHAT-10e and CHAT-10f](#chat-10-permission-pause)      |
| What happens to earlier messages when the harness changes?                      | Offer a visible handoff                                                                      | [CHAT-02b to CHAT-02d](#chat-02-select-a-target)        |
| Does **Retry** follow the selected access level?                                | Yes                                                                                          | [CHAT-06c](#chat-06-choose-access)                      |
| Should attached files stay readable after their Turn?                           | Yes, until the Conversation is deleted                                                       | [CHAT-05c](#chat-05-attach)                             |
| May two agents write in one checkout?                                           | One at a time                                                                                | [CHAT-07h](#chat-07-choose-branch)                      |
| When should quitting ask first?                                                 | During any active Turn                                                                       | [CHAT-11b](#chat-11-stop-retry-and-quit)                |

### Automatic compaction across workflows

**Today** — Project Conversations, Idea discussions and the three Run stages send Turns through [RuntimeConversation](../../src/main/conversations/RuntimeConversation.ts). Cubit has no compaction of its own and does not show how full a session is. A runtime may compact by itself, which was not checked. Each Turn tries to resume the saved provider session. If that fails for any reason, including a brief connection error, Cubit tries once more with a new session and adds the last 100,000 characters of user and assistant messages. Commands, tool output and diffs are left out, and the user is not told. The 100,000-byte Specification gate is a different limit and is specific to Ideas.

**Lost history today** — If the second attempt also fails, Cubit has already forgotten the saved session. The next Turn then starts with no earlier messages, although the screen still shows them. Three other situations share this cause. Changing the harness starts an empty session, as described in [CHAT-02](#chat-02-select-a-target). **Retry** after a first start that never reached the agent sends only “Retry the interrupted turn…”, without the accepted plan. **Retry planning** has the same gap. Accepted Idea input is attached separately and survives all of them.

**Shared decision** — Apply [IDEA-04](ideas.md#idea-04-evidence-budget) automatically by default. Prefer native compaction and recover from authoritative Cubit records if needed. Keep the same workflow and permissions. If an operation might already have run, reconcile its outcome before continuing. Stop, timeouts, concurrency limits and approval gates still apply. [Backend work #142](https://github.com/Vistula-Dev/cubit/issues/142) precedes the controls and notifications.

| Where                                                                              | Example to verify after compaction or session loss                                                                                                                                                      |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Project Conversation                                                               | The user says “inspect only” early on. Preserve the target, access restrictions, pending permission requests and draft. A new session cannot grant write access.                                        |
| Idea discussion                                                                    | A later correction supersedes the first proposal. Retain the correction, unresolved questions and source links even if the original Turn is outside the active window.                                  |
| [Planning](../../src/main/conversations/workflows/PlanningWorkflow.ts)             | The user rejects a schema change in iteration two. Restore the current plan, pinned skills and feedback. Keep planning read-only and wait for explicit acceptance.                                      |
| [Implementation](../../src/main/conversations/workflows/ImplementationWorkflow.ts) | An edit lands just before the session disappears. Inspect the same Run, worktree, branch and actual diff against the accepted plan before resuming. Never repeat the edit blindly.                      |
| [Review](../../src/main/conversations/workflows/ReviewWorkflow.ts)                 | Restore access to the scoped context file, standards, reviewed changes, checks and unresolved findings. A missing result stays unknown. A summary cannot establish a passing check or approval.         |
| Fresh requests                                                                     | An oversized first request has no earlier Turns to compact. Check the input budget first, then retrieve or stage evidence where supported. Explain any remaining limit without dropping required input. |

### COMPACT-01 recommendations for review

These concern recovery in the current build. They do not change the shared decision above.

**Your notes** — Approved COMPACT-01a to COMPACT-01d.

- **COMPACT-01a · Protect** — Keep the saved provider session until a replacement has received its context. A connection error alone must not discard it.
- **COMPACT-01b · Change** — Whenever a Conversation with earlier messages gets an empty session, include its history or the accepted plan in the next request. Apply one rule to lost sessions, retries and approved harness handoffs. Keep the deliberate fresh start of a new Run.
- **COMPACT-01c · Explain** — Show one quiet line in the Conversation: “The agent session was replaced. Earlier messages were sent again.” Name anything that was left out, such as command output.
- **COMPACT-01d · Protect** — If the context cannot be restored, say so before the agent acts. Offer **Resume** after reconnecting. Never let an agent with write access continue from an empty session.

### COMPACT-01 examples to verify

1. Disconnect the provider during a Daily Briefing Conversation and send. The Turn fails. Reconnect and send “Continue with the second approach.” The agent knows the earlier discussion.
2. Accept a plan while the provider is offline. Reconnect and resume. The agent receives the full accepted plan once, and no second Run or worktree appears.

## CHAT-01 Start in context

**Today** — File → New Conversation is available when a Project is focused. It opens a permanent tab titled **New Conversation** that has no saved Conversation yet. The first send creates the record. If it succeeds, the same tab continues with it. [CHAT-08](#chat-08-send-and-recover) covers a failed first send. If an unsent **New Conversation** is already open for that Project, the command focuses it instead of opening another. A stage link opens the Conversation of that Work Item instead. The header shows a badge and, for a Work Item, a link back to it. The badge reads **planning** for everything that is not Implementation or Review, so an ordinary Daily Briefing Conversation also says **planning**. An Idea discussion uses the Idea's own header. Project Conversations and Planning work in the Project's current checkout. Implementation and Review work in the Work Item's Workspace. The bar under the composer names that location. A new Conversation starts with **Restricted** access. [Header](../../src/renderer/src/components/conversations/ConversationHeader.tsx) · [View](../../src/renderer/src/views/ConversationView.tsx) · [Command](../../src/renderer/src/app/useEntityCommands.ts) · [Trace](evidence/conversations.md#conversationheadertsx)

**Possible problem** — You open the Daily Briefing Project and choose File → New Conversation to ask "How does startup work?". The header says "New Conversation" and shows a **planning** badge, although no Work Item or plan exists. Nothing names the Project or says that an agent with write access would edit the Project checkout directly. There is also no hint about what this Conversation is for.

**Option** — Name the kind of Conversation and the place it works in, before the first send. Keep it to one header line, because a larger panel would push messages down in small windows.

**Your decision** — Approved CHAT-01a to CHAT-01j. CHAT-01k is deferred.

### CHAT-01 recommendations for review

- **CHAT-01a · Keep** — The title comes from the first prompt and can be renamed. A Work Item Conversation links to its Work Item from the header.
- **CHAT-01b · Change** — Replace the **planning** badge with **Project Conversation** when no Work Item is bound. Keep **planning**, **implementation** and **review** for Work Item Conversations.
- **CHAT-01c · Add** — Show the Project name in the header, linked to the Project. Two open "New Conversation" tabs from different Projects must be distinguishable without opening the sidebar.
- **CHAT-01d · Explain** — Beside the Project name, show where work happens: **Project checkout** or **Work Item worktree**. The full path appears in a tooltip that also opens on keyboard focus. Access wording belongs to CHAT-06.
- **CHAT-01e · Add** — Give a new Project Conversation an empty state in the style of the Idea discussion: "Ask about Daily Briefing or request a small change. Files are changed in the Project checkout." Remove it after the first send.
- **CHAT-01f · Add** — In that empty state, offer one secondary link, **Create a Work Item instead**, for work that needs a plan, an isolated worktree and Review. It opens the existing creation form and leaves the unsent text in place.
- **CHAT-01g · Protect** — If an unsent new Conversation already exists in this Project, File → New Conversation opens a second, independent one. Today it focuses the existing tab. This brings the command in line with [NAV-12n](navigation.md#nav-12-two-views-of-one-record).
- **CHAT-01h · Explain** — When no Project is focused, keep the command disabled and say why in the menu: **New Conversation (open a Project first)**.
- **CHAT-01i · Change** — Keep title, kind and Project visible while messages scroll. In a narrow window, shorten the title first and never hide the kind.
- **CHAT-01j · Keep** — Old Idea generation Conversations stay read-only with the existing explanation. Add **Open Idea** beside that text so it leads somewhere.
- **CHAT-01k · Defer** — Add a command palette entry **New Conversation in Daily Briefing** through the shared command registry in [NAV-16](navigation.md#nav-16-shortcut-conflicts). Do not assign a default shortcut yet.

**Application work** — CHAT-01g needs a separate identity for each unsent Conversation. Tabs currently use one key per Project, and saved layouts contain it. The rest is interface work.

**Still to verify** — Header layout at the smallest window size.

### CHAT-01 examples to verify

1. Open Daily Briefing and choose File → New Conversation. The header shows Daily Briefing, **Project Conversation** and **Project checkout**. No Conversation record is saved until the first message is sent. After sending, the tab keeps its place and takes its title from the prompt.
2. Type "Compare two startup designs" without sending, then choose File → New Conversation again. A second empty Conversation opens. Restart Cubit. The first draft is still in its own tab and the second one is still empty.

## CHAT-02 Select a target

**Today** — Opening a Conversation asks Cubit to check all four providers again, even when only one is used. The picker groups available models by provider and has its own search. Choosing another model resets **Reasoning effort** to that model's default. A new Conversation with no choice shows **Select a model target** but can still send. Cubit then uses the default provider from Settings and its configured model. An existing Conversation keeps its own choice when defaults change. If that model is no longer offered, the picker says **unavailable** and Send is disabled without an explanation. The picker is disabled while an agent works and throughout Review. Between messages of an unfinished Implementation Run it looks usable, but Cubit rejects the change. [Picker](../../src/renderer/src/components/modelTargets/ModelPicker.tsx) · [Rules](../../src/main/conversations/ConversationService.ts) · [Trace](evidence/shell.md#conversationviewtsx)

**Current model change behavior** — Moving an existing Conversation to another provider starts a new provider session. Cubit does not hand the earlier messages to it, although they stay visible on screen. After an Implementation Run has failed or been accepted, the picker accepts a new model, but a follow-up in that Run still uses the Run's original model. [Session](../../src/main/conversations/RuntimeConversation.ts) · [Sending](../../src/main/conversations/ConversationTurns.ts)

**Possible problem** — You discuss first launch detection with Codex for ten messages, then pick a Claude model for the next one. The earlier messages stay on screen, but Claude starts a new provider session and does not receive them. It answers as if the discussion never happened, and nothing explains why. In an Implementation Conversation the picker can also look changeable when the Run will reject or ignore the change.

**Option** — Make the picker state what the next message will really use. When the harness changes, let the user decide whether the earlier messages go with it. A handoff costs tokens and shares the text with another provider.

**Your decision** — Approved CHAT-02a to CHAT-02m. Changing the harness offers a visible handoff, a new Conversation or keeping the current harness.

### CHAT-02 recommendations for review

- **CHAT-02a · Keep** — Each model row shows its harness icon and name. The choice is saved per Conversation. Changing model or effort inside the same harness continues the same provider session.
- **CHAT-02b · Change** — When the user picks another harness in a Conversation with messages, say "Claude Code has not seen this Conversation." Offer **Hand over this Conversation** (preselected), **Start a new Conversation** and **Keep Codex**. This applies [IDEA-04x](ideas.md#idea-04-evidence-budget).
- **CHAT-02c · Explain** — Show what a handoff includes and which provider receives it. If only part of the history fits, say which part. Never cut it silently.
- **CHAT-02d · Protect** — Choosing a harness alone sends nothing. Cancelling restores the previous model, provider session and draft.
- **CHAT-02e · Change** — In an Implementation Conversation show the Run's model as fixed text: "This Run uses GPT-5 on Codex." Do not offer a picker whose choice is rejected during the Run or ignored after it.
- **CHAT-02f · Add** — Beside that text, offer **Change model…**. It opens the new-attempt preview approved in [FLOW-09](journeys.md#flow-09-choose-an-agent-under-quota-pressure). Review keeps its original model and says so in the same way.
- **CHAT-02g · Change** — In a new Conversation, preselect the default model that Cubit would use and mark it **Default**. Today the field says "Select a model target" while sending works with a silent default.
- **CHAT-02h · Recover** — When the saved model is unavailable, explain the disabled Send button next to it: "Codex is signed out." Offer **Open Provider Settings** and **Choose another model**. Keep the draft and never pick a replacement automatically.
- **CHAT-02i · Explain** — List unavailable harnesses at the bottom of the picker as collapsed, disabled groups with a short reason. Today they disappear, so a signed-out Claude Code looks as if it were never installed.
- **CHAT-02j · Change** — Refresh the selected provider first and show only its problem in the composer. Problems with other providers appear in the picker and in Provider Settings, not as an error under this message.
- **CHAT-02k · Change** — While searching, show matching models from collapsed groups. Restore the user's collapsed groups when the search is cleared.
- **CHAT-02l · Explain** — When a model change resets the reasoning effort, briefly show the new value in the effort field and announce it to screen readers. Keep the chosen effort when the new model supports it.
- **CHAT-02m · Protect** — Keep the model and effort controls readable at the minimum window width. They may wrap to a second row, but the harness name must stay available without hover.

**Application work** — CHAT-02b and CHAT-02c need the main process to build and measure a handoff. See [COMPACT-01b](#compact-01-recommendations-for-review). CHAT-02f needs a new-attempt action with a changed model, which no user action offers today.

**Still to verify** — How each runtime behaves when a model disappears during a session.

### CHAT-02 examples to verify

1. Discuss startup with Codex, then select a Claude model. The choice names Claude Code and **Hand over this Conversation** is selected. After sending "Use the second approach", the answer refers to the earlier discussion. Repeat and choose **Keep Codex**. No request reaches Claude Code and the draft is unchanged.
2. Sign out of Codex while a Codex Conversation has a draft. Send is disabled and the reason names Codex. Sign in again from Provider Settings and return. The draft is unchanged and Send works without choosing the model again.

## CHAT-03 Compose

**Today** — The composer is a formatted text field without a toolbar. Type Markdown marks such as `**bold**`, a list marker or three backticks and they become formatting. The editor's usual keyboard shortcuts also work. Pasted text that looks like Markdown is converted once the converter has loaded. Before that, or if loading fails, it stays plain text without a notice. Pasted files become attachments. On send, Cubit turns the formatted text back into Markdown for the agent. The composer has no preview of that Markdown. A message may hold 100,000 characters. A longer one is refused with the general text "Invalid Conversation request." and returns to the composer. The draft is saved with its tab about 150 ms after typing pauses. The formatting toolbar and **Copy as Markdown** exist in Work Item and Specification editors, not here. [Composer](../../src/renderer/src/components/conversations/composer/ConversationComposer.tsx) · [Paste and keys](../../src/renderer/src/components/richTextEditor/editorEvents.tsx) · [Trace](evidence/richTextEditor.md#editorcontrolstsx)

**Possible problem** — Without a toolbar, a new user does not learn that "- " starts a list. You paste a log line that contains `__init__` or a line starting with "#", and it turns into bold text or a heading. The message the agent receives then differs from the log you copied.

**Option** — Keep the composer compact and send pasted text exactly as copied, even when the composer shows it formatted. A toolbar would teach formatting faster but takes space from every message.

**Your decision** — Approved CHAT-03a, CHAT-03b, CHAT-03d to CHAT-03h and CHAT-03j to CHAT-03l. Do not add formatting controls. Handle paste as T3 Code does. CHAT-03c is declined and CHAT-03i is deferred.

**Related decision** — Restore unsent text, files, mentions and model choices. Mark the Conversation as Draft and warn if persistence fails. See [NAV-14](navigation.md#nav-14-leaving-a-draft).

### CHAT-03 recommendations for review

- **CHAT-03a · Keep** — The composer grows to a limit and then scrolls. Typed Markdown such as "- " or "**bold**" formats as you type. Spelling suggestions and the edit context menu stay available.
- **CHAT-03b · Keep** — Do not add the full description toolbar to the composer. Short messages are the common case.
- **CHAT-03c · Declined** — No **Aa** button or other formatting controls. Typed Markdown and keyboard shortcuts remain.
- **CHAT-03d · Add** — **Paste as plain text** with Ctrl+Shift+V keeps a long paste in the message instead of attaching it. Offer the same action in the context menu.
- **CHAT-03e · Protect** — Inside a code block or inline code, always paste the text as is. Pasting `# install` followed by `pnpm test` into a code block must not create a heading.
- **CHAT-03f · Recover** — A paste is one undo step. Ctrl+Z removes it and leaves the rest of the draft unchanged.
- **CHAT-03g · Change** — Pasted Markdown may look formatted in the composer, but the agent receives the characters that were copied. `__init__` arrives as `__init__`. This follows T3 Code's [composer](https://github.com/pingdotgg/t3code/blob/a917b8c4a7a57230974fd6868b538b7c00d36408/apps/web/src/components/ComposerPromptEditorTiptap.tsx) and [its test for underscores](https://github.com/pingdotgg/t3code/blob/a917b8c4a7a57230974fd6868b538b7c00d36408/apps/web/src/composer-rich-text-doc.test.ts), read on 2026-12-27 and not run.
- **CHAT-03h · Protect** — A pasted table or other structure that the composer cannot format stays as its original text. No column is dropped.
- **CHAT-03i · Defer** — **Show what will be sent**, a read-only view of the final Markdown. It was planned for the declined **Aa** menu, and CHAT-03g removes most of the need.
- **CHAT-03j · Add** — Attach a paste as `pasted-text.txt` when it is 32 KB or larger, or when it would exceed the message limit. These are [T3 Code's rules](https://github.com/pingdotgg/t3code/blob/a917b8c4a7a57230974fd6868b538b7c00d36408/packages/client-runtime/src/textPaste.ts). For typed text, show "92,400 of 100,000 characters" from 90,000 characters. Above the limit, disable Send and suggest attaching a file.
- **CHAT-03k · Protect** — Exact text must not depend on whether a converter has loaded. Never reformat a paste later while the user is typing.
- **CHAT-03l · Verify** — Shift+Enter inside a code block should add a line and stay in the block. Also test Undo, Select All, dictation, an input method editor and right-to-left text.

**Application work** — CHAT-03g is the main cost. Cubit turns a paste into HTML and converts it back to Markdown on send, so the composer must keep the original text instead.

**Still to verify** — Table loss on paste today, the effect of Ctrl+Shift+V today and Shift+Enter inside a code block. These come from reading the editor source.

### CHAT-03 examples to verify

1. Copy a Python traceback with `__init__` from the terminal and paste it with Ctrl+V. After sending, the saved message contains the same traceback.
2. Paste a plan with a heading, a list and a table right after opening the Conversation. Send it. The saved message has the same characters, including every table column. In a second attempt press Ctrl+Z once after pasting. The paste is gone and the rest of the draft is unchanged.
3. Paste a 40 KB log. It appears as `pasted-text.txt`. Remove it and press Ctrl+Shift+V. The text is in the message.

## CHAT-04 Mention skills

**Today** — Type `$`, `/` or `/skill:` at the start of a word, outside code, to open the **Skills** menu. It searches name, description, scope and path, and puts matching names first. Use the arrow keys with Enter or Tab, or click. The skill becomes a chip and the message is not sent. Hover shows the file path. Escape closes the menu until the next edit. While the menu is open, Enter and Tab belong to it even when it says **No matching skills.** If the list cannot load, **Retry loading skills** tries again. Cubit checks every `$name` again on send, including one typed by hand. A missing or ambiguous skill stops the send and returns the draft. [Menu](../../src/renderer/src/components/richTextEditor/SkillMenu.tsx) · [Check on send](../../src/main/conversations/ConversationMethods.ts) · [Trace](evidence/richTextEditor.md#skillmenutsx)

**Current limits by stage** — Planning, Implementation and later Idea messages keep the method chosen at the start, so a different skill is refused. A Review follow-up treats a skill mention as plain text.

**Possible problem** — You type `Check why the updater loses $PATH` and press Enter. The **Skills** menu is open, so Enter does not send and can insert an unrelated skill whose description contains "path". If you escape the menu and send, Cubit reads `$PATH` as a skill and refuses the message with "Skill PATH is missing." The same happens for `$HOME` inside a pasted shell script. In the opposite case, an inserted skill followed directly by a comma appears not to be recognized at all.

**Option** — Only a skill inserted from the menu counts as a skill. Any other `$word` is ordinary text. Users who type a skill name from memory must then confirm it in the menu.

**Your decision** — Approved CHAT-04a to CHAT-04l. Only a skill inserted from the menu counts as a skill request.

### CHAT-04 recommendations for review

- **CHAT-04a · Keep** — `$` and `/` open the menu at the start of a word. Arrow keys move, Enter or Tab inserts, Escape closes and a failed catalog offers **Retry loading skills**.
- **CHAT-04b · Change** — Treat only inserted skills as skill requests. Send `$PATH`, `$5` and shell variables as plain text, both in sentences and in code blocks.
- **CHAT-04c · Protect** — An inserted skill always applies, whatever character follows it. "Use $code-review, then summarize" must request the same skill as "Use $code-review then summarize".
- **CHAT-04d · Change** — When nothing matches, close the menu after a short "No matching skills." message and let Enter send as usual. While the catalog loads, Enter also keeps its normal meaning. Never swallow the key silently.
- **CHAT-04e · Change** — Rank name matches first and preselect a row only for a name match. Matches in description, scope or path appear under **Related** and need an arrow key or click first.
- **CHAT-04f · Protect** — After Escape, keep the menu closed for that word, even if the user continues typing it. A new `$` or `/` opens it again.
- **CHAT-04g · Change** — Replace the eight-character ID in each row with the source, for example **Project · .claude/skills** or **Personal**. Show an ID only if two rows would otherwise look identical.
- **CHAT-04h · Change** — Show the skill as a readable label in sent messages and in the Conversation title. The long internal ID must not appear there or in copied text.
- **CHAT-04i · Explain** — In a Conversation whose attempt already fixed its method, show skills outside that method as disabled with "Not part of this attempt". Today the menu offers them and sending fails.
- **CHAT-04j · Recover** — After changing harness, mark an inserted skill that the new harness lacks: "Not available in Claude Code." Disable Send with that reason and offer **Remove**. Keep the text.
- **CHAT-04k · Protect** — `/` followed by a path, such as `/src/main`, stays text. Verify Windows paths, URLs and a lone `/` at the start of a message.
- **CHAT-04l · Keep** — Screen readers get the menu as a list with the active row announced. Also announce the result count and the empty state.

**Application work** — CHAT-04b and CHAT-04c change how the main process recognizes skills. It should receive the inserted skills as data instead of searching the text for `$word`.

**Still to verify** — How the long skill ID looks in a sent message, and screen reader output of the menu.

### CHAT-04 examples to verify

1. Paste a script with `cd $HOME` in a code block, add "Why does this fail on first launch?" and press Enter once. The message is sent. The saved Turn requests no skill and the script is unchanged.
2. Insert `$code-review` from a Codex catalog, switch to a harness without that skill and press Enter. Nothing is sent. The label shows the problem. Remove it and send. Exactly one Turn is created.

## CHAT-05 Attach

**Today** — Add files with the paperclip, by dropping them on the composer or by pasting. A message takes up to eight files, 10 MiB per image and 50 MiB per other file. A model can set tighter limits. If one file in a batch breaks a rule, none of that batch is added and the reason appears below the composer. Each file shows reading progress, **Ready to send** or an error with **Retry**. Send waits until every file is ready. Changing the model keeps the files, checks them again and explains any that no longer fit. Ready files return after a restart. Files that were still loading do not. A message with only files is sent as "Please inspect the attached files." Images go inline. Other files are copied to a temporary folder outside the Project, and that copy is deleted when the Turn ends. [Policy](../../src/shared/attachmentPolicy.ts) · [Queue](../../src/renderer/src/components/conversations/composer/AttachmentQueue.ts) · [Checks](../../src/renderer/src/components/conversations/composer/useMessageAttachments.ts)

**Possible problem** — You attach `startup.log` to the Daily Briefing Conversation and ask for the first error. The agent answers. You then ask about line 200. The file is still listed in the transcript, but the copy that the agent could read was deleted when the first Turn ended. The agent has to guess, or says that it cannot find the file. A file sent under **Restricted** may not be readable at all, because it is stored outside the working directory. That last point still needs a run.

**Option** — A file shown in the Conversation remains readable for later messages in that Conversation. This uses disk space until the Conversation is deleted.

**Your decision** — Approved CHAT-05a to CHAT-05l. Attached files stay readable until the Conversation is deleted. CHAT-05m is deferred.

### CHAT-05 recommendations for review

- **CHAT-05a · Keep** — Files can be picked, dropped or pasted. Each card shows its progress, error, **Retry**, **Remove** and preview. Send waits until reading finishes. Unsent files return after a restart.
- **CHAT-05b · Keep** — When the model changes, files stay attached and unsupported ones show their problem on the card. Send stays disabled until the user removes the file or changes the model.
- **CHAT-05c · Change** — Keep sent files readable for the agent in later Turns, including after **Retry** and restart. Reuse the copy Cubit already saves for previews. Delete it with the Conversation.
- **CHAT-05d · Protect** — Reading a file that the user attached must work at every access level without an extra permission request. This grants reading of those files only, not of their folder.
- **CHAT-05e · Explain** — If a file cannot be passed to the agent, say so on the sent message: "startup.log could not be read by the agent." Offer **Send again with this file**.
- **CHAT-05f · Change** — When nine files are dropped, add the first ones that fit and name the rest: "1 file was not added: screenshot-9.png. The limit is 8." Today one extra file rejects the whole drop.
- **CHAT-05g · Explain** — In the **Attach files** tooltip, show the limits of the selected model: "Images up to 10 MB, other files up to 50 MB, 8 per message." Audio is named as not supported.
- **CHAT-05h · Change** — Files added while the agent works join the draft for the next message, which can be steered or queued under [CHAT-08k](#chat-08-send-and-recover). If a file cannot be added, show the reason on the drop area instead of ignoring the drop.
- **CHAT-05i · Explain** — For a message with files and no text, show the placeholder "Cubit will ask: Please inspect the attached files." The user can type over it. Name a new Conversation after the first file instead of that sentence.
- **CHAT-05j · Change** — When the clipboard holds both text and an image, as with a copied spreadsheet range, attach the image and also insert the text. One undo step removes the text.
- **CHAT-05k · Explain** — A retried planning or implementation step does not resend files today. List them in the retry summary approved in [FLOW-06](journeys.md#flow-06-recover-an-interrupted-day), with a choice to include them.
- **CHAT-05l · Protect** — Adding, failing and removing a file are announced to screen readers. After **Remove**, focus moves to the next card or back to the message.
- **CHAT-05m · Defer** — Text extraction, image resizing and automatic splitting of long files. Accurate limits come first.

**Application work** — CHAT-05c and CHAT-05d need a lasting file location, read access per runtime and cleanup on deletion. Cubit already saves a copy for previews.

**Still to verify** — Whether each runtime can read a file in the temporary folder, above all under **Restricted**.

### CHAT-05 examples to verify

1. Send `startup.log` with "Find the first error" under **Restricted**. The agent reads it without a permission request. Restart Cubit and ask "What is on line 200?". The agent can still read the same file.
2. Drop nine screenshots. Eight are attached and one is named as not added. Switch to a model without image support. All eight cards show the problem and nothing is sent. Switch back and send. The Turn contains eight files once.

## CHAT-06 Choose access

**Today** — The composer offers **Restricted**, **Always ask**, **Allow safe** and **Allow all**. An ordinary Project Conversation starts **Restricted**. A Conversation with a Run starts at **Allow all** and no longer offers **Restricted**. An Idea shows a fixed **Read-only** label. **Always ask** asks about each command or file change that the runtime reports. **Allow safe** asks unless Cubit recognizes a read or a file change inside the workspace. Requests from external tools for extra permission are declined in every mode. Any choice except **Allow all** shows the same warning for every runtime: commands may run without an approval request. The choice belongs to the tab and stays for later messages. [Selector](../../src/renderer/src/components/conversations/composer/PermissionSelect.tsx) · [Decision](../../src/main/conversations/RuntimeConversation.ts) · [Trace](evidence/conversations.md#permissionselecttsx)

**Current stage behavior** — Planning always runs **Restricted**, even if its selector says otherwise. The first Implementation Turn, its retry and a revised plan always start with **Allow all**. Codex adds a sandbox. Claude Code, OpenCode and Antigravity depend on the requests they choose to raise, and Claude Code also follows existing personal and Project allow rules. [Turn access](../../src/main/conversations/ConversationTurns.ts) · [Implementation](../../src/main/conversations/workflows/ImplementationWorkflow.ts)

| Runtime     | How access differs today                                                                                                                                        |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codex       | Runs in a sandbox. **Restricted** cannot write. Network is off for **Restricted** and **Allow safe**, on for the other two.                                     |
| Claude Code | **Restricted** exposes reading tools only. File edits outside the directory are refused. Commands are not sandboxed, and personal or Project allow rules apply. |
| OpenCode    | File changes outside the directory are refused. Cubit controls only the requests OpenCode raises.                                                               |
| Antigravity | Requests with paths outside the workspace are refused. Reading, searching and thinking are allowed without asking.                                              |

The [provider rules](../provider-settings.md#network-access) explain the network setting.

**Possible problem** — In a Planning Conversation you select **Allow all** because you expect the agent to run `pnpm test`. Cubit ignores the choice and runs Planning read-only. Later you set the Implementation Conversation to **Always ask**, the Run fails and you press **Retry**. That Retry runs with **Allow all**. In both cases the selector tells you something other than what happens.

**Option** — The selector always shows the access the next Turn will really have. Where a stage fixes the access, show it as text and explain why.

**Your decision** — Approved CHAT-06a to CHAT-06l. **Retry** uses the access level shown in the selector. **Allow all** stays the default for implementation, with a Project setting to change it. The user can answer external tool requests and questions from the agent.

### CHAT-06 recommendations for review

- **CHAT-06a · Keep** — A plain Project Conversation starts at **Restricted**. Idea discussions show a **Read-only** label instead of a selector. A changed level stays selected for the next message in that tab.
- **CHAT-06b · Change** — Replace the selector in Planning Conversations with the same **Read-only** label. Its tooltip says "Planning never changes files. Implementation starts after you accept a plan."
- **CHAT-06c · Change** — **Retry** in an Implementation Conversation uses the level shown in the selector. Today it always uses **Allow all**, although [CONTEXT.md](../../CONTEXT.md) promises the composer's choice after the first Turn. [RUN-06i](#run-06-inspect-implementation) proposes renaming it to **Resume**.
- **CHAT-06d · Explain** — Give each level one line in the open menu. **Restricted**: reads only. **Always ask**: asks before commands and file changes. **Allow safe**: changes files in the working directory and asks before other commands. **Allow all**: does not ask.
- **CHAT-06e · Explain** — Above the levels, show the directory they apply to, using the wording from CHAT-01d. The full path is selectable text, not only a tooltip.
- **CHAT-06f · Change** — Make the warning icon depend on the harness and level, and name the real limit, for example "Claude Code commands are not confined to this folder." Include **Allow all**, the widest level, which shows no warning today.
- **CHAT-06g · Change** — Share the access choice between views of one Conversation, like the rest of the composer in [NAV-12l](navigation.md#nav-12-two-views-of-one-record). Today each tab keeps its own level.
- **CHAT-06h · Explain** — State network access per level where Cubit controls it, for example "No network" for Codex under **Allow safe**. For harnesses without that control, say "Network not limited".
- **CHAT-06i · Add** — Let the user answer permission requests from external tools and questions from the agent, such as "Which time zone decides a new day?" Use the same card as other permission requests. Today Cubit declines both, even under **Allow all**. Until this is built, or where a harness does not support it, say "Declined. Cubit cannot answer this request yet."
- **CHAT-06j · Explain** — Tell the user in Provider Settings that Claude Code's own allow rules can approve commands before Cubit sees them. Link there from the selector.
- **CHAT-06k · Protect** — Raising the level affects only Turns sent afterwards. It never answers a pending request and never carries over to another Conversation or Work Item.
- **CHAT-06l · Add** — Add a Project setting **Default access for implementation** with **Allow all** as its starting value. Show the level in the start confirmation from [RUN-03c](#run-03-plan-iterations), and which Work Items a change affects before saving.

**Application work** — CHAT-06c needs the retry request to carry the access level. CHAT-06l needs a new Project setting. CHAT-06i needs an answer form and support in each harness adapter.

**Still to verify** — Actual enforcement by each runtime. The table comes from Cubit’s adapters, not from observed commands.

### CHAT-06 examples to verify

1. Open the Planning Conversation of "Detect first launch of the day". It shows **Read-only** and no selector. Send a message. The saved Turn is restricted and no branch confirmation appears.
2. Set the Implementation Conversation to **Always ask**, let the Turn fail and press **Retry**. The first command waits for an answer. Open the same Conversation in a second window. Both show **Always ask** as the level of the running Turn.
3. The agent asks "Which time zone decides a new day?" during implementation. The question appears as a card. Answer "Local time". The same Turn continues with that answer, and the history shows both.

## CHAT-07 Choose branch

**Today** — The bar under the composer shows the working location and a **Branch** list. Cubit reads the branches when the Conversation opens and after each Turn, and then returns to the default choice. An ordinary Project Conversation defaults to the branch that is checked out. A writable message for a Work Item defaults to that Work Item's branch. Sending with write access runs `git switch` in the actual checkout and does not switch back. If the chosen branch does not contain the work's base commit, Cubit first asks to **Switch and send**. **Cancel** changes nothing and keeps the draft. A branch that does contain it is switched without a question. A **Restricted** message on another branch reads committed files in a temporary copy, so the checkout stays as it is. [Bar](../../src/renderer/src/components/conversations/composer/WorktreeBar.tsx) · [Switching](../../src/main/conversations/turnBranch.ts) · [Trace](evidence/conversations.md#worktreebartsx)

**Current failure order** — The switch happens before Cubit checks skills and starts the provider. If one of those fails, the draft returns but the checkout stays on the new branch. A branch changed in a terminal after the Conversation loaded is not noticed. A writable message then switches the checkout back or is refused without a dialog. A **Restricted** message reads a temporary copy of the old branch. [Send order](../../src/main/conversations/ConversationTurns.ts)

**Possible problem** — The Daily Briefing Conversation is open while you switch the checkout from `main` to `spike/tray` in a terminal. The composer still shows `main`, because it reads Git only when the view opens and after a Turn. Your next writable message can switch the checkout back to `main` without asking. If the old branch needs confirmation, sending can fail with a message that gives you no way to confirm.

**Option** — Check the branch again at the moment of sending and never move the user's checkout to a stale choice. This adds a short Git read to each send.

**Your decision** — Approved CHAT-07a to CHAT-07l. Ask before sending if the branch changed outside Cubit. Only one agent may write in a checkout at a time. Read-only messages still work.

### CHAT-07 recommendations for review

- **CHAT-07a · Keep** — The branch cannot be changed while the agent works. Cancelling the **Switch branch** confirmation keeps the draft and changes nothing. A steered message uses the branch and access of the running Turn.
- **CHAT-07b · Protect** — Before sending, read the current branch again. If it changed outside Cubit, stop and ask: "The checkout is now on spike/tray." Offer **Continue on spike/tray**, **Switch to main and send** and **Cancel**.
- **CHAT-07c · Change** — Refresh the branch when the window regains focus and when the menu opens, not only after a Turn. If reading fails, show "Branch unknown" with **Retry** instead of the last known name.
- **CHAT-07d · Protect** — Keep a branch the user chose for an unsent message through restart and refresh, as [NAV-14o](navigation.md#nav-14-leaving-a-draft) requires. Today loading the Git information clears it. If the branch no longer exists, say so and require a new choice.
- **CHAT-07e · Explain** — When a writable message will switch the checkout, show "main → spike/tray in the Project checkout" beside Send. Do this for every switch, not only for branches that need confirmation.
- **CHAT-07f · Change** — In the confirmation, replace "unowned". Say "spike/tray does not contain the work on main. Uncommitted changes may move with you." Keep **Switch and send** and focus **Cancel** first.
- **CHAT-07g · Explain** — Under **Restricted**, say that another branch is read from a temporary copy: "Reads committed files on spike/tray. Your checkout stays on main." Uncommitted changes are not visible to the agent there.
- **CHAT-07h · Protect** — Allow one Turn with write access per checkout at a time. Block a second one, and any branch switch, while another Conversation's Turn is using that checkout. **Restricted** messages still work. Name the blocker, "Startup research is working here", and offer **Open Conversation**, following [FLOW-07](journeys.md#flow-07-work-in-parallel).
- **CHAT-07i · Recover** — If Git refuses the switch because of local changes, keep the draft, name the affected files when Git reports them and offer **Open Changes**. Never stash or discard automatically.
- **CHAT-07j · Change** — Replace the **Worktree** selector, which has only one choice, with plain text and a copyable path. Restore a selector only when there is a second worktree to choose.
- **CHAT-07k · Change** — In Review, show the Work Item branch as fixed text. Other branches are rejected there today after sending.
- **CHAT-07l · Verify** — Test a repository with no commits, a detached HEAD, a deleted branch and a long branch name at minimum window width. Each needs a readable label and a safe disabled state.

**Application work** — CHAT-07b, CHAT-07h and CHAT-07i need a fresh Git check, a “confirmation needed” reply and a guard per checkout in the main process.

**Still to verify** — Two Conversations writing in one checkout. No guard was found in source, but the collision was not reproduced.

### CHAT-07 examples to verify

1. Open a Project Conversation on `main` with **Allow safe**, then run `git switch spike/tray` in a terminal and send. Cubit asks which branch to use. Cancel. The checkout is on `spike/tray`, the draft is unchanged and no Turn exists.
2. Two windows show two Daily Briefing Project Conversations. The agent works in the first. In the second, choose another branch and send with write access. The send is blocked with the first Conversation's name. The checkout does not change.
3. An agent is editing the Project checkout from one Conversation. In another, send a message with **Allow safe** on the same branch. It is blocked with the first Conversation's name and the draft stays. Change to **Restricted** and send. It works.

## CHAT-08 Send and recover

**Today** — Enter sends from anywhere in the composer, including a list or code block. Shift+Enter continues a list or adds a line break. Ctrl+Enter and Cmd+Enter add a line break and do not send. Cubit rejects an empty message and ignores a second press. It clears the composer at once and shows **Starting agent...** before the provider has accepted the message. The user can already type the next one. If the start fails, the text and files return above the newer text. When the provider itself refused, the failed Turn also stays in the history. While an agent works, the button becomes **Stop**. Text, skill chips, ready files, access and a new Conversation's model are saved with the tab and return after a restart. The branch choice does not. [Sending](../../src/renderer/src/components/conversations/composer/useMessageSending.ts) · [Conversation state](../../src/renderer/src/components/conversations/useConversation.ts)

**Current draft ownership** — A draft belongs to one tab, not to the Conversation. Closing that tab offers only **Cancel** or **Discard**. A send has no identity of its own. If Cubit's answer is lost while the Turn did start, the draft returns and sending it later creates a second Turn. [Send handler](../../src/main/conversations/ConversationTurns.ts)

**Possible problem** — You start a new Conversation with a long request and the provider fails to start. The text returns to the composer, which is right. But the sidebar now also shows a failed Conversation with the same title. You press Send again and get a second Conversation, so one request has two records. When the outcome of a send is unknown, resending can also create the same Turn twice.

**Option** — One request creates one record. A failed start stays in the same Conversation and can be tried again from there with the same text and files.

**Related decision** — Share the existing Conversation’s prompt, files and skill mentions across views. Submit or restore the shared draft once. Keep unrelated new Conversations independent. See [NAV-12](navigation.md#nav-12-two-views-of-one-record).

**Your decision** — Approved CHAT-08a to CHAT-08m. Offer three send keys and a choice between queueing and steering, as T3 Code does. **Steer** is the default.

### CHAT-08 recommendations for review

- **CHAT-08a · Keep** — Enter sends and Shift+Enter adds a line or continues a list. Choosing a character in an input method editor never sends. A second Enter during sending has no effect.
- **CHAT-08b · Keep** — The user can write the next message while the agent works. If a send fails, the failed text and files return before the newer text.
- **CHAT-08c · Change** — When a new Conversation fails to start, keep the view on that saved Conversation. Trying again adds to it. It must not leave a second copy in the sidebar.
- **CHAT-08d · Change** — After a failed start, show the text in one place only. Return it to the composer and mark the failed Turn "Not started". Do not show the same request as both a sent message and a draft.
- **CHAT-08e · Add** — Show the send steps in words near the button: **Sending**, **Starting agent**, **Working**. After 10 seconds keep the existing "Still starting. This can take a while." message.
- **CHAT-08f · Recover** — If Cubit cannot tell whether the message arrived, do not offer a plain resend. Show "Checking whether the message was sent", read the Conversation again and then restore either the Turn or the draft. This follows [FLOW-08](journeys.md#flow-08-recover-from-a-partial-remote-write).
- **CHAT-08g · Explain** — When Enter cannot send, show the reason once under the composer: a file is still reading, or the model is unavailable. Today the key does nothing.
- **CHAT-08h · Add** — Add **Try again** to a failed Turn in Project Conversations and Idea discussions. It resends the original text and files with the model and access shown in the composer. Work Item stages keep the retry summary from FLOW-06.
- **CHAT-08i · Protect** — **Try again** is available once per failed Turn and is disabled in every window as soon as one of them uses it. A failed Turn that already changed files says so before retrying.
- **CHAT-08j · Add** — Add the setting **Send messages with**: **Enter** (default), **Ctrl+Enter for multiline messages** or **Ctrl+Enter always**. On macOS use Cmd. The button tooltip shows the active key.
- **CHAT-08k · Add** — Add the setting **While the agent works**: **Steer** (default, as in T3 Code) or **Queue**. A queued message starts when the Turn ends. A steered message goes to the running Turn. If a harness cannot steer, the message is queued and says so. **Stop** or a failed Turn holds the queue until the user resumes it. Queued messages can be edited, reordered, removed or sent now. A shortcut does the opposite for one message. These rules come from its [queue](https://github.com/pingdotgg/t3code/blob/a917b8c4a7a57230974fd6868b538b7c00d36408/apps/server/stories/QueueAndHolds.story.ts) and [steering](https://github.com/pingdotgg/t3code/blob/a917b8c4a7a57230974fd6868b538b7c00d36408/apps/server/stories/SteeringAndStop.story.ts) scenarios.
- **CHAT-08l · Protect** — After sending, focus stays in the composer. Errors are announced to screen readers without moving focus.
- **CHAT-08m · Protect** — A queued message keeps the access level and branch shown when it was queued. Check both again before it starts, as in [CHAT-07b](#chat-07-choose-branch), and hold it if anything changed. It never reopens an accepted Implementation or takes the Run slot from other work without asking.

**Application work** — CHAT-08c needs a failed first send to return the Conversation ID. CHAT-08f and CHAT-08i need an ID on every send so that a repeat can be recognized. CHAT-08j and CHAT-08k need one setting each. For CHAT-08k, the shared runtime interface has no way to add input to a running Turn, so steering needs work in every harness adapter. Queued messages also need to be saved.

**Still to verify** — How often an answer is really lost between the window and the main process, and which harnesses can accept input during a Turn.

### CHAT-08 examples to verify

1. Start a new Conversation with one file while the provider executable is missing. The view shows one Conversation with a "Not started" Turn and the text and file in the composer. Fix the provider and send. The sidebar has one Conversation and the file was sent once.
2. Send a message and force a lost reply after the main process has saved the Turn. The composer shows that it is checking. It then shows the running Turn and an empty composer. The Conversation contains one copy of the message.
3. Choose **Queue** and send two messages while the agent works. Press **Stop**. Both are held and none starts. Resume the queue. They run in order, once each.
4. Choose **Steer** with a harness that cannot steer. The message is shown as queued with the reason and starts after the Turn ends.

## CHAT-09 Read output

**Today** — The answer streams into the current Turn. Above it, Cubit shows the elapsed time and one line with the current step or **Thinking...**. Full activity becomes available afterwards under **Worked for …**. It lists command and tool titles without their output. Prompts written by Cubit are folded under **Show injected prompt**. File changes appear as a card with **Open diff**. Hover or focus a message to copy it as Markdown. Copying gives no confirmation. In an Idea, a finished agent message can also be saved as a finding. The view follows new text only while the reader is near the end. Scrolling up pauses following and shows **Scroll to latest message**, without a count of new messages. Each tab remembers its position. Citations open their sources. [Turn](../../src/renderer/src/components/conversations/TurnView.tsx) · [Scrolling](../../src/renderer/src/components/conversations/ConversationScrollArea.tsx) · [Trace](evidence/conversations.md#turnviewtsx)

**Possible problem** — The agent runs `pnpm test` and reports "Tests failed." You expand "Worked for 4min 12s" and see only a status and the command. The output and exit code are missing, and nothing says that they are in the **Agents** panel. You copy an error message and get no sign that copying worked. While reading, the view already stops following new output, but the button to return does not say that anything new arrived.

**Option** — Show important results where the user reads them, and keep successful routine work compact. Long output still opens in the panel, so the transcript stays readable.

**Approved for global Search** — From Search, open the matching message, highlight it and support previous and next matches. [NAV-07j](navigation.md#nav-07j-jump-to-the-match)

**Your decision** — Approved CHAT-09a to CHAT-09m. The later decision in [CMP-09](comparison.md#cmp-09-how-much-agent-activity-to-show) adds a setting for the steps that are shown.

### CHAT-09 recommendations for review

- **CHAT-09a · Keep** — Following stops when the user scrolls up and starts again at the bottom. The reading position returns after a restart. **Scroll to latest message** stays in place.
- **CHAT-09b · Add** — When new content arrives below, change that button to **New output**. Do not count words or tokens. When a Turn needs an answer, show **Answer needed** instead.
- **CHAT-09c · Change** — After the user sends a message, move to it even if they had scrolled up. Then follow the answer as usual.
- **CHAT-09d · Add** — For a failed command, show **Exit code 1** and the last lines of output in the activity. Add **Show full output**, which opens the exact command in the **Activity** panel, today called **Agents** ([TOOL-03j](tools.md#tool-03-task-context-and-agents)). Successful commands stay on one line.
- **CHAT-09e · Change** — Replace raw states such as "inProgress" with **Running**, **Waiting for you**, **Done**, **Failed**, **Declined** and **Stopped**. Do not rely on color alone.
- **CHAT-09f · Change** — Confirm copying with the existing "Copied to clipboard" notice. If it fails, show "Could not copy. Select the text and try again." Apply this to messages and code blocks.
- **CHAT-09g · Change** — Keep the message actions visible on the last answer and on touch input. Elsewhere they appear on hover and keyboard focus, as today.
- **CHAT-09h · Protect** — Opening a source message scrolls and highlights once. New output must not pull the view back to it. Today the jump can repeat whenever the Conversation updates.
- **CHAT-09i · Add** — After jumping from a finding, a citation or Search, show **Back** to return to the previous position. Hide it after use or after the user sends a message.
- **CHAT-09j · Explain** — Label the file summary after a Turn **Changes during this Turn**. Explain in a tooltip that it can include edits the user made in the same directory meanwhile.
- **CHAT-09k · Keep** — Citations open in the browser and show their title. The site name stays readable before opening, and a missing site icon does not break the layout.
- **CHAT-09l · Protect** — Announce only the start, end, failure and requests of a Turn to screen readers. Do not announce each streamed fragment. Verify with a real screen reader, because this is inferred from the markup.
- **CHAT-09m · Verify** — Check long code lines, wide tables and a very long streamed code block at minimum window width. The page must not scroll sideways and a finished answer must not lose the reading position when formatting appears.

**Application work** — None for most items. The output and exit code for CHAT-09d are already saved with the Conversation.

**Still to verify** — Screen reader announcements, touch input and long code blocks in a narrow window.

### CHAT-09 examples to verify

1. A Turn runs `pnpm test` with one failing test. After it ends, the activity shows **Failed**, **Exit code 1** and the last lines. **Show full output** opens the same command in the **Activity** panel. The full output is still there after a restart.
2. Open a finding's source message while the agent is streaming. The message is highlighted once. Scroll away and wait for more output. The view stays where the user put it. **Back** returns to the finding.

## CHAT-10 Permission pause

**Today** — A permission request opens in the running Turn and the agent waits. The sidebar marks the Conversation for attention. The choices are **Allow once**, **Allow for Run** and **Deny**. **Allow for Run** is disabled in an ordinary Project Conversation because it has no Run, but Cubit does not say so. The card shows the runtime's explanation, or raw request data when there is none. It does not always show the exact command or file. The answer stays in the activity as **Allowed once**, **Allowed for Run** or **Denied**. Answering a request is separate from accepting a plan, accepting changes or publishing. Cubit sets no time limit on the request itself, but waiting uses up the 90-minute Run timer, which starts again with each continued Turn. [Buttons](../../src/renderer/src/components/conversations/ConversationActivityTimeline.tsx) · [Handling](../../src/main/conversations/RuntimeConversation.ts) · [Trace](evidence/conversations.md#conversationactivitytimelinetsx)

**Current scope of Allow for Run** — For a command it covers the same command in the same directory. For a file change inside the workspace it covers **every** later file change there during the Run. It lasts across Turns, cannot be listed or withdrawn, and is forgotten on restart or with a new Run. After a crash, an unanswered request keeps its buttons and its sidebar mark, although answering can only fail.

**Possible problem** — The agent asks for permission during "Detect first launch of the day". The request says "Permission requested" and "Run the unit tests", which is the agent's own description. The request itself does not show the command. For a file change it shows only internal IDs. **Allow for Run** looks the same as **Allow once**, but for one workspace file change it approves all later file changes in the workspace during that Run.

**Option** — Show what will happen in Cubit's own words, taken from the real operation. Put the agent's description second, marked as its explanation.

**Related Inbox decision** — Answer a permission request from [Inbox](navigation.md#nav-08-inbox-and-account) or its exact Conversation location. Both views reflect the same resolution.

**Your decision** — Approved CHAT-10a to CHAT-10e and CHAT-10g to CHAT-10m. **Allow for Run** keeps covering the whole worktree and says so. CHAT-10f is deferred. The later decision in [CMP-05](comparison.md#cmp-05-answer-a-permission-request) adds **Deny and explain…** and commands with the same beginning.

### CHAT-10 recommendations for review

- **CHAT-10a · Keep** — A pending request opens expanded in the Conversation. The answer stays in the history with the request. Ending the Turn declines anything still open.
- **CHAT-10b · Change** — Replace the title with the operation: **Run command**, **Change files** or **Read outside the working directory**. For a command show the full text and directory. For files show each path and a link to the proposed change.
- **CHAT-10c · Explain** — Show the agent's description below as **Agent's explanation**. If Cubit has no details of the operation, say "Details are not available" and never present the explanation as the operation.
- **CHAT-10d · Change** — Make **Allow once** the primary button. Give **Allow for Run** and **Deny** a secondary style with visible borders. Do not preselect or focus an approving button automatically.
- **CHAT-10e · Explain** — Write the scope under **Allow for Run**. For a command: "This exact command in this directory, until the Run ends or Cubit restarts." For a file: "All later file changes in this worktree, until the Run ends." For a simple command also offer **Allow commands starting with `pnpm test`** with the same end, as decided in [CMP-05b](comparison.md#cmp-05-recommendations-for-review).
- **CHAT-10f · Defer** — Narrow the file scope to the named files and offer the whole worktree as a separate, wider choice. This is safer but causes more requests in a large change. It would extend the labels agreed in [NAV-08g](navigation.md#nav-08-inbox-and-account).
- **CHAT-10g · Explain** — Outside a Run, hide the scope text and explain the disabled button: "Available only during a Work Item Run." The explanation must also be reachable by keyboard.
- **CHAT-10h · Protect** — After a click, disable all three buttons and show **Sending answer**. If another window or Inbox answered first, show that answer in place of the buttons, not as an error. This supports [NAV-08g](navigation.md#nav-08-inbox-and-account).
- **CHAT-10i · Add** — While waiting, replace the animated status with **Waiting for your answer** and how long it has waited. Mark the Conversation as **Needs answer** in the sidebar, distinct from a failure.
- **CHAT-10j · Explain** — Say what waiting costs. Under [RUN-05h](#run-05-capacity-and-duration) the time pauses, but the Run still uses one of the available places. If all places are taken, show "Other Work Items wait until a place is free."
- **CHAT-10k · Recover** — After an unexpected exit, mark an unanswered request **Expired** and remove its buttons and sidebar mark. [NAV-08f](navigation.md#nav-08d-through-nav-08f--counts-and-resolution) already forbids offering expired approvals.
- **CHAT-10l · Explain** — When Cubit declines a request itself, name the rule: "Declined because this Turn is Restricted" or "Declined because the file is outside the worktree." Offer no automatic retry with wider access.
- **CHAT-10m · Protect** — Announce a new request to screen readers once, with its operation. Enter in the composer never answers a request. No single-key shortcut approves.

**Application work** — CHAT-10b needs the command, directory, paths and diff inside the permission record. Inbox needs the same data, so build it once. CHAT-10k belongs in restart recovery.

**Still to verify** — What each runtime writes in its explanation, and whether the command is visible elsewhere at that moment.

### CHAT-10 examples to verify

1. Under **Always ask**, the agent requests `pnpm test -- first-launch`. The request shows this exact command and the worktree. Choose **Allow once**. The command runs once. The history shows the command and **Allowed once**. The next command asks again.
2. Show the same request in Inbox and in two windows. Choose **Deny** in Inbox. Both windows show **Denied** without an error, and the command never runs. Quit during another pending request. After restart it cannot be approved and the Turn is marked stopped.

## CHAT-11 Stop, retry and quit

**Today** — **Stop** interrupts the current Turn, keeps the partial answer and declines a waiting permission. Files stay as the agent left them. Cubit records their diff and undoes nothing. A stopped Run becomes paused. **Retry** continues the same Implementation Run with **Allow all** access. Closing a tab leaves the agent working. Quitting during a Run asks **Keep working** or **Stop Run and close**. The dialog calls every Run an Implementation Run, including Review. Quitting during an ordinary Project Conversation, an Idea discussion or a planning follow-up interrupts it without a question. After a normal quit, a Run is usually paused and can continue, although the dialog says it will end. With Antigravity the same quit marks the Run failed. After a crash, Cubit marks the Turn interrupted and the Run failed. It keeps the last saved text and the files. [Stop](../../src/main/conversations/RuntimeConversation.ts) · [Quit](../../src/main/AppLifecycle.ts) · [Recovery](../../src/main/workItems/WorkItemRuns.ts) · [Trace](evidence/conversations.md#conversationstageactionstsx)

**Possible problem** — A Project Conversation is editing Daily Briefing files and you quit Cubit. The quit question appears only for Work Item Runs, so this Turn is stopped without asking and leaves half of its edits. After you press **Stop** yourself, the Turn shows "Worked for 2min 5s", exactly like finished work. You could assume that the edits are complete, or that Stop undid them.

**Option** — Name stopped work as stopped, say that file changes remain, and ask before quitting whenever an agent is working. The cost is one more question when quitting during harmless read-only work.

**Your decision** — Approved CHAT-11a to CHAT-11l. Ask before quitting during any active Turn. **Send** replaces **Stop** while the composer has text, as in T3 Code. CHAT-11m is deferred. The later decision in [CMP-11](comparison.md#cmp-11-restart-while-agents-work) lets agents continue by themselves after an update or a crash.

### CHAT-11 recommendations for review

- **CHAT-11a · Keep** — Closing a view leaves the agent working. Stop keeps partial text and the record of changed files. Quit asks before ending a Run. Window and view rules stay in [NAV-13](navigation.md#nav-13-floating-windows) and [NAV-14](navigation.md#nav-14-leaving-a-draft).
- **CHAT-11b · Change** — Ask before quitting during any active Turn, including Project Conversations, Planning and Idea discussions.
- **CHAT-11c · Change** — Name the work in the quit question: "Cubit is implementing Detect first launch of the day." Use **Keep working** (default) and **Stop and quit**. Do not call a Review an Implementation Run. List more than one active Conversation.
- **CHAT-11d · Explain** — State the result in the question: "Changed files stay in the worktree. You can retry after reopening Cubit." For a Project Conversation, say Project checkout.
- **CHAT-11e · Change** — Label a stopped Turn **Stopped after 2min 5s**. Show "File changes made before stopping remain" when files changed, with the existing **Open diff**. Do not show "No response." for a stopped Turn.
- **CHAT-11f · Add** — After clicking Stop, show **Stopping…** until the agent has ended. Disable further clicks. If it takes longer than a few seconds, say "Still stopping" instead of returning to **Stop**.
- **CHAT-11g · Add** — Let the user stop a new Conversation while the agent is still starting. Today the button stays on **Sending** until the provider answers. Return the text and files to the composer.
- **CHAT-11h · Protect** — While the agent works, an empty composer shows **Stop**. Once it has text or files, **Send** takes that place, as in [T3 Code](https://github.com/pingdotgg/t3code/blob/a917b8c4a7a57230974fd6868b538b7c00d36408/apps/web/src/components/chat/ComposerPrimaryActions.tsx). Add a **Stop** shortcut that works in both states and name it in the button tooltip. Choose the key under [NAV-16](navigation.md#nav-16-shortcut-conflicts). Ignore clicks for a short moment after the buttons change, so a double click does not trigger the other one.
- **CHAT-11i · Explain** — After a restart, distinguish **Stopped when you quit**, **Continued after a restart** and **Interrupted because Cubit ended unexpectedly**. All keep partial output and say whether files changed.
- **CHAT-11j · Recover** — After an update, a crash or a restart of the computer, work continues by itself under the rules of [CMP-11](comparison.md#cmp-11-recommendations-for-review). Work that you stopped or ended with **Stop and quit** waits. For a Work Item, place **Resume** next to the stopped Turn with the retry summary from [FLOW-06](journeys.md#flow-06-recover-an-interrupted-day). In a Project Conversation, the user continues with a normal message.
- **CHAT-11k · Change** — Treat Stop during startup as a stop. Today stopping a follow-up while its agent starts marks the whole Run failed instead of paused.
- **CHAT-11l · Verify** — For each harness, test Stop and Quit during a running command. Confirm that the command has ended, the Turn is saved as stopped and **Resume** is available. Only the source was read for this.
- **CHAT-11m · Defer** — A window-level bar with **Return**, **Stop** and **Inspect changes**. The sidebar state, Inbox and the notice in NAV-13 may be enough. Decide after those ship.

**Application work** — CHAT-11b and CHAT-11c need the quit check to know every active Turn by name. CHAT-11g needs an ID before the provider answers. CHAT-11i needs a saved stop reason.

**Still to verify** — Stop and quit on every runtime. If an agent ignores Stop for five seconds, Cubit ends its process, which may also end other Conversations on that process.

### CHAT-11 examples to verify

1. A Project Conversation with **Allow safe** has changed one of three files. Quit Cubit. The question names the Conversation. Choose **Keep working**. The Turn continues. Quit again and choose **Stop and quit**. After reopening, the Turn says it stopped when Cubit closed and the one changed file is still changed.
2. Press Stop during `pnpm test` in an Implementation Conversation that is open in two windows. Both show **Stopping…** and then **Stopped**. The Run is paused and is not accepted. Press **Resume** once. One new Turn starts and the second window cannot start another.
3. While the agent works, type a message. **Send** replaces **Stop**. Use the Stop shortcut. The Turn stops, the text stays in the composer and nothing is sent.

## RUN-01 Start planning

**Today** — **Start planning** appears on a draft with Assistance mode on. Clicking it saves the details first and stops if saving fails. The **Start planning** dialog then offers two model choices, **Difficulty estimate** and **Planning**, with no explanation of either. Defaults come from settings. If a model is unavailable the confirm button is disabled, and the only hint is the label in the picker. Confirming sends one request. Cubit creates the Planning Conversation, moves the item to Planning and opens the Conversation. The estimate runs first and planning starts only if it succeeds. If all places are taken, the dialog shows “The concurrent Agent Run limit has been reached.” without naming the Runs. **Cancel** leaves the item a draft but keeps the saved details. Planning is read-only in the Project checkout, including its uncommitted files. No branch or worktree exists yet. [Dialog](../../src/renderer/src/components/conversations/stages/StartPlanningModal.tsx) · [Workflow](../../src/main/conversations/workflows/PlanningWorkflow.ts) · [Trace](evidence/conversations.md#startplanningmodaltsx)

**Possible problem** — You open the draft "Detect first launch of the day" and choose **Start planning**. The dialog shows two model pickers named "Difficulty estimate" and "Planning" with no explanation. Nothing says that two requests run in order, that no code will change, or that a failed estimate stops planning. If all places for Runs are taken, you learn it only after confirming.

**Option** — Keep one short dialog and explain the sequence in it. Name anything that blocks the start before the user confirms. The trade-off is a slightly taller dialog for people who already know the flow.

**Your decision** — Approved RUN-01a to RUN-01j. RUN-01k is deferred. The later decision in [CMP-02](comparison.md#cmp-02-small-tasks-without-a-plan) adds **Start without a plan** beside **Start planning** and makes the estimate optional.

### RUN-01 recommendations for review

- **RUN-01a · Keep** — Save the Work Item before opening the dialog and stop if saving fails. Cancel starts nothing and leaves the item in Backlog. A successful start opens the Planning Conversation.
- **RUN-01b · Explain** — Put one sentence above the pickers: "Cubit estimates the difficulty, then plans with you. Both steps only read the repository. Implementation starts after you accept a plan."
- **RUN-01c · Change** — Label the pickers **1. Estimate difficulty** and **2. Plan the work**. Show under each where its default comes from, such as "From Settings" or "Default provider".
- **RUN-01d · Explain** — When a saved model is unavailable, name the provider and the reason beside that picker with a **Reconnect** link. Move focus to the first picker that needs attention. Never replace the saved choice silently.
- **RUN-01e · Explain** — If all places are taken, say so in the dialog before the user confirms. Use the message and link from [RUN-05](#run-05-capacity-and-duration) and offer **Start when one finishes**. Keep the chosen models while the user waits.
- **RUN-01f · Explain** — State that planning reads the current Project checkout, including uncommitted edits, while implementation later starts from a commit. Show this only when the checkout has uncommitted changes. It is a notice, not a blocker.
- **RUN-01g · Explain** — For a linked ClickUp or GitHub task, say "Cubit will check the linked task first." If that check fails, name the task service in the error instead of implying a model problem.
- **RUN-01h · Protect** — If planning already started in another window, replace the form with **Open Planning Conversation**. A stale dialog must not request a second estimate or retire an existing proposal.
- **RUN-01i · Recover** — On a failed start keep the dialog open with both selections and the error next to the action. **Start planning** retries the same request.
- **RUN-01j · Keep** — Confirm with a clear text button and let Escape or Cancel close the dialog before submission. Return focus to **Start planning** on the Work Item. While submitting, hide the close icon as the other start dialogs do.
- **RUN-01k · Defer** — Add **Use the same model for both steps** for people who never split them. Off by default when the two saved defaults differ.

**Application work** — RUN-01e needs a limit that knows which Runs use it. See RUN-05b. RUN-01f needs a read of the checkout status. RUN-01h needs a lifecycle check when planning starts.

**Still to verify** — A stale dialog in a second window. Source shows no check for an item that already left Draft.

### RUN-01 examples to verify

1. Edit the description of "Detect first launch of the day", then choose **Start planning** immediately. Verify the edit is saved first, the dialog explains two read-only steps, and confirming opens the Planning Conversation with the item in Planning.
2. Sign out of the saved estimate provider. Open the dialog. Verify the first picker has focus and a reason, the planning choice is untouched, and no request was sent.
3. Open the dialog in two windows. Confirm in the first and wait for a plan. Return to the second and verify it offers **Open Planning Conversation**. Exactly one estimate exists and the plan is still current.

## RUN-02 Estimate

**Today** — The Planning Conversation opens with “Preparing the difficulty estimate…” and the composer shows Stop. A separate read-only agent must list and read repository files, then return the estimate within 180 seconds. The collapsed result shows **Difficulty**, **Model category**, **Reasoning effort** and **Uncertainty**. Expanding it adds the rationale, missing context and “Wall clock: N minutes”. Planning starts automatically after a successful estimate. The estimate is passed to the planning agent. It does not choose the implementation model and is not shown in the dialog where that model is chosen. The suggested wall-clock time is not applied to any Run either. If the estimate fails or is stopped, the error stays with **Retry**. Retry repeats the estimate and then planning with the two models chosen at the start. They cannot be changed at that point. [Estimate](../../src/renderer/src/components/conversations/stages/PlanningEstimate.tsx) · [Details](../../src/renderer/src/components/conversations/stages/DifficultyEstimateView.tsx) · [Agent run](../../src/main/providers/readOnlyRun.ts) · [Trace](evidence/conversations.md#planningestimatetsx)

**Possible problem** — The estimate for "Detect first launch of the day" says Difficulty medium, Model category strong, Wall clock 240 minutes. "Strong" is not a model you can pick, and the 240 minutes sits under "Execution limits" although the Run will stop after 90. If the estimate fails because its provider is signed out, **Retry** repeats the same model and you cannot plan at all.

**Option** — Present the estimate as advice, show it where a model is chosen, and always leave a way forward when it fails. The trade-off is one extra decision after a failure.

**Your decision** — Approved RUN-02a to RUN-02k. Planning may continue without an estimate after a failed one. RUN-02l is deferred.

### RUN-02 recommendations for review

- **RUN-02a · Keep** — Show difficulty, model category, reasoning effort and uncertainty as separate text values, with color as a secondary cue. Keep the rationale in the expandable details. Never change a model automatically.
- **RUN-02b · Change** — Title the result **Difficulty estimate** with the subtitle "Advice for choosing an implementation model". Rename **Model category** to **Suggested model strength** and **Reasoning effort** to **Suggested effort**.
- **RUN-02c · Change** — Rename "Execution limits, Wall clock" to **Estimated time**. Add "This does not change the Run's time limit." The actual limit is set and shown in [RUN-05](#run-05-capacity-and-duration).
- **RUN-02d · Explain** — When uncertainty is high or context is missing, show the missing context without expanding the card. For example: "Which time zone decides a new day?" The user answers it in the Planning Conversation.
- **RUN-02e · Explain** — While estimating, show the model, elapsed time and "Planning starts automatically when this finishes." Say that the composer is unavailable until then. Keep Stop available.
- **RUN-02f · Change** — Rename the failure action to **Retry estimate and plan**, because success continues straight into planning. Keep the original error visible until the new attempt starts.
- **RUN-02g · Recover** — Beside Retry add **Change models…**. It reopens the two pickers from RUN-01 with the failed choices filled in. This works after the provider signs out, runs out of allowance or removes a model.
- **RUN-02h · Add** — After a failure offer **Plan without an estimate**. Record "No estimate" on the item. A missing estimate must never appear as an easy or low-risk result.
- **RUN-02i · Explain** — If the Work Item text changes after the estimate, show **Estimated before your latest edit**. Keep the old values readable. Re-estimating stays the user's choice.
- **RUN-02j · Change** — Show the "Absurd" result as **Does not match this repository** with the rationale open. Let the user edit the item or continue. The word "Absurd" reads as a judgment of the person.
- **RUN-02k · Protect** — A stopped or timed-out estimate counts as failed and never starts planning by itself. If an update or a crash interrupted it, Cubit repeats the estimate once and then plans, as in [CMP-11](comparison.md#cmp-11-restart-while-agents-work).
- **RUN-02l · Defer** — Let Settings map each suggested strength to a preferred model, then show "Suggested: Strong. Your strong model: …" in the picker. It remains a suggestion.

**Application work** — RUN-02h needs planning without an estimate, which the planning prompt requires today. RUN-02i needs the estimated text to be compared with the current text.

**Still to verify** — Which recovery the user can reach after the provider signs out during an estimate.

### RUN-02 examples to verify

1. Finish an estimate of 240 minutes with high uncertainty. Verify the missing context is visible at once, the time is labelled as an estimate, and the later start dialog shows the real limit separately.
2. Sign out of the estimate provider and start planning. Choose **Change models…**, pick another provider and retry. Verify one new estimate, the same Work Item text and no duplicate Planning Conversation.
3. Quit during an estimate. Reopen and verify the card shows a failure with recovery actions. No planning Turn started by itself.

## RUN-03 Plan iterations

**Today** — A planning reply becomes a proposal only if it has the eight required sections in order. **Open plan** shows it. Accepted versions are listed by number and date and cannot be accepted again. The first **Accept plan** opens **Start implementation**, which asks for a model. **Accept plan and implement** then creates the workspace, saves the plan as version 1, creates the Implementation Conversation and starts the agent with **Allow all** access. The dialog does not mention the branch, worktree or access. Later acceptances have no dialog. Accepting plan v2 for “Detect first launch of the day” immediately sends v1 and v2 to the same Implementation Conversation with its original model, even if that Run had completed. Acceptance is blocked while planning or implementation is active, or if the proposal has changed. [Plans](../../src/renderer/src/components/conversations/stages/ImplementationPlans.tsx) · [Dialog](../../src/renderer/src/components/conversations/stages/StartImplementationModal.tsx) · [Workflow](../../src/main/conversations/workflows/ImplementationWorkflow.ts) · [Trace](evidence/conversations.md#implementationplanstsx)

**If the start fails** — The workspace is created before the plan is saved, and the plan is saved before the agent starts. A workspace or skill error leaves the proposal open, and trying again reuses any workspace already created. If the agent itself cannot start, the plan is already accepted. Accepting again reports “The plan proposal changed. Review the current proposal.” The user must open the Implementation Conversation and choose **Retry**. [Workflow](../../src/main/conversations/workflows/ImplementationWorkflow.ts)

**Possible problem** — On your first plan, **Accept plan** opens a model dialog and nothing starts until you confirm. After you ask for changes, the same **Accept plan** button on the revised plan starts the implementation agent at once with write access. The label is identical, so the second click does more than you expect. Accepting a revised plan can also pull a Work Item out of Review or Done.

**Option** — Use one confirmation for every acceptance, showing the plan version, what changed, the model, the workspace and what starts next. Revised plans gain one extra click in exchange for predictable behavior.

**Your decision** — Approved RUN-03a to RUN-03l. Confirm every plan version. A revised plan for a Done item creates a follow-up Work Item. RUN-03m is deferred. The later decision in [CMP-03](comparison.md#cmp-03-answer-a-plan) adds comments on selected plan text and **Accept plan only**.

### RUN-03 recommendations for review

- **RUN-03a · Keep** — Discussion alone never accepts a plan. Only the current proposal offers acceptance. Older accepted versions stay readable without an accept button, and a changed proposal is refused.
- **RUN-03b · Change** — Add an ellipsis and the version to the button: **Accept plan v1…** and **Accept plan v2…**. Both open a confirmation. Use the same label in the Conversation and the plan viewer.
- **RUN-03c · Add** — Show one confirmation for both cases with the plan version, model and effort, permission level, the reminder time from [RUN-05f](#run-05-capacity-and-duration) and the [workspace summary](#run-04-workspace-and-dependencies). Confirm with **Accept v2 and continue implementation** or **Accept plan only**. Cancel records nothing.
- **RUN-03d · Change** — Number proposals before acceptance. Show **Proposal for v2** and list accepted versions with their acceptance date. Mark the version the agent last received as **In use**.
- **RUN-03e · Add** — Offer **Compare with v1** in the viewer and confirmation. Highlight added and removed steps. For Daily Briefing, show "Remove the database column. Store the last launch date in settings."
- **RUN-03f · Explain** — If the plan still lists unresolved questions, show their count and text in the confirmation. Let the user return to the discussion or continue. Do not treat this as a blocker.
- **RUN-03g · Change** — Preselect the saved implementation model, then the planning model. Today's last resort is the first available model of any provider. Show the estimate's suggestion beside the picker as advice.
- **RUN-03h · Explain** — For a revision, show the Run's existing model as fixed and say that work continues in the same Conversation and worktree. Link **Use a different model…** to the new-attempt preview in [FLOW-09](journeys.md#flow-09-choose-an-agent-under-quota-pressure).
- **RUN-03i · Explain** — If the item is in Review, state that continuing returns it to Implementation and that the earlier Review will not cover the new changes. List any Review edits that are not committed yet.
- **RUN-03j · Protect** — After local completion or a merged pull request, do not offer to continue the old Run. Offer **Create follow-up Work Item** with the revised plan attached. Keep the completed item in Done.
- **RUN-03k · Protect** — If a newer proposal arrives while the confirmation is open, keep the dialog but disable confirmation. Show **The plan changed** with a comparison and require confirming the new version.
- **RUN-03l · Recover** — If the workspace cannot be prepared, say that the plan was not accepted and keep the choices for retry. If the plan was accepted but the agent never started, link to the Implementation Conversation. Its **Resume** must send the accepted plan again.
- **RUN-03m · Defer** — Direct editing of the plan text. For now users ask for changes in the discussion, which produces a complete new version with its reason in the history.

**Application work** — RUN-03c needs a preview reply for revised plans, as first plans already have. RUN-03j needs a lifecycle guard and a way to create the follow-up. An existing test expects a completed item to reopen, so this is a deliberate behavior change.

**Still to verify** — Whether the start dialog disappears together with its error when the agent cannot start.

### RUN-03 examples to verify

1. Reject the schema change in v1 and receive a revision. Open **Compare with v1**, confirm v2, and verify the confirmation names the model and worktree before anything starts. History shows v1 and v2.
2. Open the acceptance confirmation for v2 in one window and request another revision in a second. Verify v2 can no longer be confirmed, no Run started and the new proposal is one click away.
3. Merge the item, then ask the old Planning Conversation for a weekend mode. Verify the plan leads to a follow-up Work Item and the merged item stays in Done.
4. Make the agent fail to start after acceptance. Verify v1 is recorded as accepted once and the error links to the failed Run instead of asking to accept again.

## RUN-04 Workspace and dependencies

**Today** — The workspace is created after the first plan is confirmed. Cubit checks the primary Project checkout, and any uncommitted or untracked file blocks the start. It then fetches. If the branch is only behind, Cubit fast-forwards the user's own checkout. Diverged branches, failed fetches and submodule updates block with an explanation. Local commits that are only ahead are used as they are. The resulting commit becomes the fixed base of a new `cubit/…` branch and a separate worktree. Later Runs reuse both and never update the base. If the Project is connected to GitHub, **Automatically publish new task branches** is on by default and pushes that starting commit in the background. The dialog mentions none of this. A failed push appears only in the Work Item’s **GitHub** section and the pull request panel. [Workspaces](../../src/main/workItems/WorkItemWorkspaces.ts) · [Update](../../src/main/repository/updateFromUpstream.ts) · [Publication](../../src/main/integrations/github/GitHubBranchPublication.ts)

**Late blockers** — A repository with no commits is refused only here, after planning. A detached checkout is accepted here, but a later local merge is refused because no source branch was recorded. Blockers from an Idea breakdown must be present in the base commit, not just marked Done. [Prerequisites](../../src/main/workItems/codeDependencyReadiness.ts)

**Possible problem** — You confirm implementation while your checkout contains one untracked scratch file. Cubit refuses, and you find out only after choosing a model. On a clean checkout the same click can fast-forward your `main`, create a worktree and publish a new branch to GitHub before the agent writes a line. The dialog mentions none of this.

**Option** — Show a compact workspace summary in the start confirmation and recheck it on confirm. A preview needs a fetch to be exact, so it may take a moment or fall back to "last known".

**Your decision** — Approved RUN-04a to RUN-04n. Start from the newest remote commit without touching the user's checkout. Uncommitted files are listed but do not block the start. A Project may define a setup command for new worktrees. RUN-04o is deferred. RUN-04h to RUN-04j were later changed by the decision in [GH-05](github.md#gh-05-automatic-branch-publication): nothing is pushed at the start.

### RUN-04 recommendations for review

- **RUN-04a · Change** — Work in a dedicated branch and worktree that starts from a commit. Never include uncommitted files from the Project checkout, and never change that checkout. Refuse to guess when the local branch and the remote have diverged.
- **RUN-04b · Add** — In the start confirmation show **Starts from** `main` at `4b64fa7`, **Working branch** `cubit/detect-first-launch-of-the-day`, and the worktree path. Make the commit ID and path copyable.
- **RUN-04c · Change** — If the local branch is only behind, start from the newest remote commit and leave the branch as it is. Say "Your `main` is 3 commits behind. Work starts from `9c1d2ef` on `origin/main`. Your checkout stays as it is." If the user has local commits that are not on the remote, start from them. A later local merge also brings the newer remote commits into `main`.
- **RUN-04d · Change** — Uncommitted and untracked files do not block the start. List them and say "These are not included in the new worktree." Offer **Open changes**, **Check again** and **Continue**. Point out that the plan may rely on them, because planning reads uncommitted files. Never stash, discard or commit them for the user.
- **RUN-04e · Explain** — Give separate messages for no commits yet, fetch failed, diverged branch and changed submodule. State the branch, the reason and the next step. Keep the plan and model choice intact.
- **RUN-04f · Protect** — If no branch is checked out and the Project uses **Merge locally**, block the start with "Check out the branch that should receive this work." Today the missing branch surfaces only when finishing.
- **RUN-04g · Explain** — List required Work Items with one status each: **Delivered and included**, **Delivered, not in the starting commit** or **Not delivered**. Link to each blocker. See [IDEA-12n](ideas.md#idea-12-coverage) for how these requirements are defined.
- **RUN-04h · Explain** — Starting pushes nothing. If the Project saves and pushes work when the agent finishes, add "When the agent finishes, Cubit commits the work and pushes it to `cubit/detect-first-launch-of-the-day` in `owner/repo`." Link to the setting in [GH-05](github.md#gh-05-automatic-branch-publication).
- **RUN-04i · Protect** — Never push for a Project set to **Merge locally** or without a connected repository. Do not record a failure for a push that never applied.
- **RUN-04j · Recover** — A failed push never stops implementation. Show "Saved on this computer, not pushed" with the reason and **Try again** in the GitHub section, after checking what GitHub already has.
- **RUN-04k · Verify** — Repeat the checks on confirm. If the base commit or blocker status differs from the preview, stop, show old and new values and ask again. Nothing may be created before that point.
- **RUN-04l · Recover** — If a worktree was created but not saved, show its path and branch with **Use this worktree** or **Remove**. Retrying must not leave a second numbered branch unnoticed. Do the same for a moved or missing worktree.
- **RUN-04m · Explain** — Say that a new worktree contains only committed files. Ignored files such as `node_modules` or `.env` are absent, so the first check may fail until dependencies are installed.
- **RUN-04n · Add** — Add an optional **Workspace setup command** per Project, such as `pnpm install`. It runs once after the worktree is created. If it fails, show its output before the agent starts and offer **Run again** or **Continue anyway**. Show the command in the start confirmation, because it runs without a permission request. Never infer it.
- **RUN-04o · Defer** — Choosing a base other than the checked-out branch. Showing the base clearly covers the common mistake without a second branch picker.

**Application work** — A read-only preflight must return checkout status, upstream comparison, dependencies and publication target. RUN-04k binds the start to that result. RUN-04l needs a way to adopt an existing worktree. RUN-04c needs a worktree based on the fetched remote commit instead of the checked-out one. RUN-04n needs a Project setting.

**Still to verify** — What the user sees when automatic publication runs in a Project without a GitHub connection, and planning in a repository with no commits.

### RUN-04 examples to verify

1. Be three commits behind with a clean checkout. Confirm implementation. Verify the confirmation named the remote starting commit and GitHub destination, and that the saved item records the same commit. Local `main` has not moved and nothing was pushed.
2. Edit `startup.ts` without committing and leave `notes.txt` untracked. Verify the confirmation lists both as not included. Continue. The new worktree contains neither change and the checkout still has both.
3. Set the Project to push when the agent finishes. Lose the network after the worktree is created. Verify the agent keeps working. When it finishes, the version shows "Saved on this computer, not pushed", and a later retry creates only one remote branch.
4. Start with a detached checkout in a **Merge locally** Project. Verify the start is refused before any agent runs.
5. Set the setup command to `pnpm install` and make it fail. Verify its output is shown and the agent has not started. Choose **Run again** after fixing it. It runs in the same worktree.

## RUN-05 Capacity and duration

**Today** — Up to four governed Runs work at the same time across all Projects. **Maximum concurrent Runs** in Settings → Agents accepts 1 to 16, since [#153](https://github.com/Vistula-Dev/cubit/pull/153). A place is used by the estimate and first planning Turn, implementation Turns, Review and its checks, commit-message and change-prompt generation, finalization and pull request descriptions. It is released when the Turn ends, so work waiting for acceptance does not use one. Later planning messages, Project Conversations and Idea discussions do not count. Buttons stay enabled at the limit. After the click the user sees “The concurrent Agent Run limit has been reached.” with no name or link. Each implementation or Review Turn has a fixed 90-minute limit. It includes time spent waiting for a permission answer. No setting changes it and nothing shows the time left. When it runs out the Turn fails with “Run exceeded its wall-clock limit.” Edits stay, and every retry or new message gets a full 90 minutes. [Limit](../../src/main/AgentRunSlot.ts) · [Runs](../../src/main/workItems/WorkItemRuns.ts)

**Possible problem** — In Daily Briefing you accept finished work and read "The concurrent Agent Run limit has been reached." Four Runs in other Projects are active. The message names none of them, and accepting starts no new agent work. Time is just as unclear. The estimate says 240 minutes, the agent stops at 90, and every follow-up message quietly restarts the 90.

**Option** — Count only agent work, name the Runs that use the places, and remind the user about long work instead of ending it.

**Your decision** — Approved RUN-05b to RUN-05e, RUN-05g, RUN-05h and RUN-05j to RUN-05l. The later decisions in [CMP-01](comparison.md#cmp-01-several-runs-at-once) and [CMP-04](comparison.md#cmp-04-time-limit) replaced RUN-05a, RUN-05f, RUN-05i, RUN-05m and RUN-05n. Several Runs may work at once. After 90 minutes Cubit reminds you and the agent continues.

### RUN-05 recommendations for review

- **RUN-05a · Keep** — Allow several governed Runs across Projects, 4 by default and at most 16. Project Conversations and Idea discussions do not count. Never stop or replace an active Run to make room.
- **RUN-05b · Change** — When all places are taken, replace the generic error with the Runs that use them: "4 Runs are working. Payments is implementing “Refund export”. Started 12 minutes ago." Use it wherever a Run can start.
- **RUN-05c · Add** — Offer **Go to Run** beside that message. Keep the original dialog and its choices for return. Disable the blocked action with the reason as visible text, not only a tooltip.
- **RUN-05d · Change** — Count only agents that estimate, plan, implement or review. Accepting work, checks, commit messages, preparing changes, finishing and pull request descriptions always start.
- **RUN-05e · Add** — Show the elapsed time, such as **38 minutes**, in the active Conversation and Run details. If the user set **Stop after…**, show **38 of 90 minutes** and announce to screen readers only at ten minutes left, one minute left and at the end.
- **RUN-05f · Change** — After 90 minutes remind the user: "“Detect first launch of the day” has worked for 90 minutes." Offer **Keep going** and **Stop**. Without an answer the agent continues. The start confirmation offers a fixed **Stop after…**, off by default, with the estimate beside it.
- **RUN-05g · Change** — Count time **per agent turn**, which is how it works today. Each follow-up or resume starts again. Show total time across the Run separately. [CONTEXT.md](../../CONTEXT.md) currently defines the limit per Run and must be updated.
- **RUN-05h · Change** — Stop the clock while the agent waits for a permission answer and show **Waiting for you**. A request left overnight should still be pending in the morning. The Run keeps its place meanwhile.
- **RUN-05i · Recover** — Only if the user set **Stop after…**: when that time ends, show "Stopped after 90 minutes. Files changed so far are kept." Offer **Resume** and **View changes**, with the limit editable before resuming.
- **RUN-05j · Explain** — Before Resume or a new attempt, use the retry summary approved in [FLOW-06](journeys.md#flow-06-recover-an-interrupted-day). Show which model, plan version, worktree and time limit apply.
- **RUN-05k · Protect** — If two windows start work and one place is left, exactly one wins. The other keeps its choices and shows the Runs that are working. The blocked action becomes available as soon as a place is free, without a manual refresh.
- **RUN-05l · Explain** — Say that automated checks have their own ten-minute limit each and are not part of the agent's time. Planning has no time limit today, so show elapsed time only.
- **RUN-05m · Add** — Offer **Start when one finishes** at the limit. It uses exactly the confirmed choices, can be cancelled and expires when Cubit closes.
- **RUN-05n · Add** — If the agent has produced no output and changed no file for 15 minutes, show "No activity for 15 minutes" in the Conversation and in Inbox. If **Stop after…** is set, offer **Add 30 minutes** in its last ten minutes and record each extension in the timeline.

**Application work** — RUN-05b, RUN-05c and RUN-05k need the limit to publish its Runs and their activity to every window. RUN-05f needs a reminder and an optional limit in start requests. RUN-05h needs a timer that can pause. RUN-05m needs a saved start request that is checked again before it runs.

**Still to verify** — Timer behavior after the computer sleeps.

### RUN-05 examples to verify

1. Set the limit to 1 and implement "Refund export" in Payments. Accept finished work in Daily Briefing. It succeeds. Accept a plan there. Verify the working Run and a link are shown, then choose **Start when one finishes**. It starts once with the same model.
2. Let "Detect first launch of the day" work past 90 minutes. Verify a reminder appears and the agent continues. Repeat with **Stop after** 45 minutes and let it expire. Verify the files remain, the Run shows why it stopped, and Resume states the limit it will use.
3. Leave a permission request unanswered for two hours. Verify it is still pending, the clock did not advance, and the list of working Runs says **Waiting for you**.
4. Put the computer to sleep during a Run and wake it. Verify elapsed time and the remaining limit agree. This behavior is unverified today.

## RUN-06 Inspect implementation

**Today** — After an implementation Turn the Conversation shows **View all changes** and **Accept implementation**. Cubit checks the worktree every three seconds while the tab is visible. **View all changes** opens a snapshot of everything since the base commit: commits, staged, unstaged and untracked files. Very large new files are listed without content. **Accept implementation** is enabled when there are uncommitted changes and no Turn is active. It is also enabled after a failed or stopped Turn, so partial work can be accepted. When it is disabled no reason is shown. **Retry** appears only after a failed or stopped Turn. Sending any message to an implementation that was already accepted moves the item from Review back to Implementing, even if the message is only a question. If that Turn changes no files, acceptance stays disabled and nothing leads back to Review. [Actions](../../src/renderer/src/components/conversations/stages/ImplementationActions.tsx) · [Changes](../../src/main/repository/workspaceChanges.ts) · [Lifecycle](../../src/shared/workItems/workItemLifecycle.ts) · [Trace](evidence/conversations.md#implementationactionstsx)

**Possible problem** — The agent finishes and **Accept implementation** is gray. The reason could be no changes, a status that is still loading, or the wrong branch. Nothing on screen tells you which. When it does work, **View all changes** opens a snapshot. If the agent or you edit another file afterwards, acceptance still commits everything in the worktree, including the part you never saw.

**Option** — Show one status line above the buttons and tie acceptance to the change set the user can see. The trade-off is a refresh when files changed since viewing.

**Your decision** — Approved RUN-06a to RUN-06q. RUN-06n to RUN-06q were added with the decision in [GH-05](github.md#gh-05-automatic-branch-publication). Going back restores both files and Conversation. A file that looks like a secret or is very large stops the save until the user decides.

### RUN-06 recommendations for review

- **RUN-06a · Keep** — Check the worktree automatically while the view is visible. Keep earlier commits viewable even when there is nothing new to accept. Keep both actions side by side.
- **RUN-06b · Explain** — Show one plain status: **Checking changes**, **3 files ready to accept**, **No new changes**, **Agent is working** or **Changes unavailable** with the reason. Read it out when it changes.
- **RUN-06c · Recover** — For **Changes unavailable**, add **Check again** and keep **Resume** visible for a failed Turn. Today a failed status check hides Retry. Never describe an unavailable result as "no changes".
- **RUN-06d · Change** — Rename the button to **View changes (3 files)**. Group the view into **New since last acceptance** and **Already accepted**. Mark new files, deletions and renames.
- **RUN-06e · Explain** — State above the list: "Accepting covers every file below." If some files are not in a saved version yet, add "1 file will be committed when you accept, whether staged or not." List untracked files by name.
- **RUN-06f · Protect** — Bind acceptance to the listed change set. If a file changed after the view opened, show "2 files changed since you looked" and require **Refresh changes** before accepting.
- **RUN-06g · Change** — Add **All changes** as the default in the Changes side panel. Its current default, **Unstaged**, leaves out new untracked files that acceptance would commit. Keep the narrower filters. Settle this together with [TOOL-07](tools.md#tool-07-inspect-changes).
- **RUN-06h · Explain** — For a file too large to display, show its name, size and "Content not shown". Require one explicit acknowledgment before accepting unseen content. Offer **Open in editor**.
- **RUN-06i · Change** — Rename **Retry** to **Resume** where the same Run continues. Show the [FLOW-06](journeys.md#flow-06-recover-an-interrupted-day) summary first. State that files changed so far are kept.
- **RUN-06j · Change** — Never show a newly picked model as active when the Run will still use its original one. After a failure offer **Resume with original model** or **New attempt with…**, following [FLOW-09](journeys.md#flow-09-choose-an-agent-under-quota-pressure). If an allowance ran out, also offer **Continue at 02:00** as decided in [CMP-10](comparison.md#cmp-10-when-an-allowance-runs-out).
- **RUN-06k · Change** — Replace raw status words in the side panel. Use **Working**, **Ready for your review**, **Stopped**, **Failed** and **Accepted**. Show access as **Can edit this worktree**.
- **RUN-06l · Recover** — If the worktree is on another branch, name both branches beside the disabled action. Offer **Switch back to `cubit/…`** only when the worktree is clean. Otherwise explain what to do first.
- **RUN-06m · Protect** — Do not label Stop or Cancel in a way that suggests files are rolled back. Undoing work is possible only through **Go back…** in RUN-06p. See [CHAT-11](#chat-11-stop-retry-and-quit).
- **RUN-06n · Add** — When the agent finishes an implementation Turn normally and files changed, Cubit commits them to the Work Item's branch as a numbered **saved version**. The agent itself never commits. After a stopped or failed Turn offer **Save version** instead. The setting, and when versions are pushed, are in [GH-05](github.md#gh-05-automatic-branch-publication). Saving is not acceptance.
- **RUN-06o · Protect** — If a new file looks like a secret, such as `.env` or a private key, or is very large, save and push nothing. Name the file and offer **Add to `.gitignore`**, **Include it** and **View file**. Say that this check finds common cases, not every secret.
- **RUN-06p · Add** — Offer **Go back…** on every saved version. It restores the files and removes the later messages from the Conversation. Show both before confirming, including the user's own edits. Save those edits as a version first. Restore the files with a new commit and never force-push. Keep the removed messages readable under **Earlier attempt**, with a way to return to the later version. Disable it while the agent works.
- **RUN-06q · Recover** — If a Git hook rejects a saved version, keep the files and show "Not saved" with the hook output and **Try again**. Never skip hooks. If only the commit message cannot be generated, use the Work Item name and version number.

**Application work** — RUN-06b to RUN-06f need a status reply with the file list, counts and an identifier for the exact change set, and acceptance must check it. RUN-06j needs a new-attempt action. RUN-06n needs a saved list of versions, separate from acceptance. RUN-06p needs a rewind of the provider session. Where a provider has none, start a new session with the shortened history, as for a lost session in [COMPACT-01](#automatic-compaction-across-workflows), and check this before touching files. [CONTEXT.md](../../CONTEXT.md) allows commits only on acceptance today and must change.

**Still to verify** — The message and recovery for a moved worktree or a very large staged file.

### RUN-06 examples to verify

1. Finish an implementation with one edited file, one staged file and one new untracked file. Verify the count is three, the panel lists all three and the resulting commit contains exactly those files.
2. Open the changes, then edit a file in the terminal. Choose **Accept implementation**. Verify nothing is committed until the refreshed list is shown.
3. Let the provider run out of allowance, pick another model and return. Verify the screen states which model Resume will use and that a different model starts a separate attempt in the same worktree.
4. Rename the worktree folder. Verify **Changes unavailable** with a reason, no false "No new changes", and recovery after the folder returns.
5. Save two versions, edit `startup.ts` yourself and go back to version 1. The files match version 1, your edit is kept as its own version, the later messages are under **Earlier attempt**, and GitHub lost no commit. Return to the later version and verify your edit is back.
6. Let the agent create `.env` without ignoring it. Nothing is committed or pushed. Add it to `.gitignore` and verify the other files are saved.
7. Add a pre-commit hook that fails. The version is **Not saved**, the files are unchanged and the hook output is shown.

## RUN-07 Accept and review

**Today** — The first **Accept implementation** opens **Start review**, which asks for the Review model. **Accept and review** then lets an agent write the commit message from the full diff, commits, runs the automated checks and starts Review. Later acceptances skip the dialog and reuse the same Review Conversation and model. The commit includes every file Git does not ignore, including untracked files and the user’s own edits in the worktree. The message is not shown for approval, but Cubit stops if files change while it is being written. If message generation or a commit hook fails, nothing is accepted and the user can try again. A hook’s output is not shown. Nothing is pushed. [Dialog](../../src/renderer/src/components/conversations/stages/StartReviewModal.tsx) · [Workflow](../../src/main/conversations/workflows/ImplementationWorkflow.ts) · [Commit](../../src/main/conversations/workflows/commitWorkspace.ts) · [Trace](evidence/conversations.md#startreviewmodaltsx)

**After the commit** — The commit is created before acceptance is saved and before Review starts. If saving the acceptance fails, Cubit reports the commit ID and asks the user to inspect it before trying again. **Accept implementation** is then disabled because no uncommitted changes remain. If only the Review start fails, the item is already in Review. [Workflow](../../src/main/conversations/workflows/ImplementationWorkflow.ts)

**Possible problem** — You choose **Accept implementation** to look at the reviewer's opinion. A dialog called **Start review** appears. Confirming asks a model for a commit message, commits every file, runs the checks and starts the reviewer. If something fails after the commit, the button turns gray because there are "no changes to accept", and the first Review may not exist yet.

**Option** — Name the commit in the title and button, and make each step visible and resumable. This adds one more state, "Accepted, Review not started".

**Your decision** — Approved RUN-07a to RUN-07m. The commit message stays automatic, with a setting to review it first. The reviewer may start as the implementation model if this is clearly labelled. The decision in [GH-05](github.md#gh-05-automatic-branch-publication) later changed RUN-07a to RUN-07c, RUN-07g and RUN-07m: work is committed when the agent finishes, and acceptance starts Review.

### RUN-07 recommendations for review

- **RUN-07a · Change** — Human acceptance still decides when Review starts, but no longer when the first commit is made. Accept the latest saved version from [RUN-06n](#run-06-inspect-implementation) and commit only what changed since. Agents never commit. Reuse the same Review Conversation and model for later acceptances, and refuse if files change while the message is written.
- **RUN-07b · Change** — Title the dialog **Accept and start Review**. Label the button **Accept 3 files and start Review**. If some files are not saved yet, say "Also commits 1 file" in the dialog. Keep the explanatory sentence in the dialog today.
- **RUN-07c · Add** — List what will happen: branch, number of files with **View changes**, the checks by name, and the review model. Say "Nothing is merged." If accepting also pushes, name the branch, and pull request #42 if it is open. Otherwise say "Nothing is pushed." The file set follows [RUN-06f](#run-06-inspect-implementation).
- **RUN-07d · Explain** — Say which model writes the commit message and that it follows the Project's commit instructions. Show the resulting message and commit ID in the Review Conversation and timeline as readable text.
- **RUN-07e · Explain** — When no Review default is saved, the reviewer starts as the same model that wrote the code. Say "Same model as implementation" beside the picker. Do not block it or switch automatically.
- **RUN-07f · Explain** — With no checks configured, show "No automated checks. Only the agent will review." Link to [Project checks](projects.md#prj-09-automated-checks). Never present an empty list as passed.
- **RUN-07g · Change** — On a repeat acceptance skip the model dialog but show the effect beside the button: "Accepts 2 changed files and repeats Review with the same model." The existing Review model stays fixed.
- **RUN-07h · Add** — Show the current step: **Writing commit message**, **Committing**, **Starting Review**. Allow Stop until committing begins. The step stays visible after closing and reopening the view.
- **RUN-07i · Recover** — If anything fails before the commit, state "Nothing was committed" and keep **Accept implementation** available. For a rejected Git hook show its output. For a failed message offer **Try again** or **Write it myself**.
- **RUN-07j · Recover** — If the commit exists but acceptance was not saved, show the commit ID and **Finish acceptance**. Verify the branch still points to that commit first. Never create a second commit for the same files.
- **RUN-07k · Recover** — If acceptance is saved but Review could not start, show **Accepted, Review not started** with **Start Review** and a model choice. It must work without new file changes.
- **RUN-07l · Protect** — Treat the button, **Run → Accept Implementation…** and Inbox as the same action with the same dialog and result. A second click or window reports the acceptance in progress.
- **RUN-07m · Add** — Add a setting to read and edit the generated commit message before committing on acceptance. Off by default, because it adds a wait and a second confirmation. Saved versions never wait for it.

**Application work** — RUN-07a must allow acceptance when everything is already committed. Today it is refused without uncommitted changes. RUN-07h and RUN-07j need saved acceptance steps. RUN-07k needs a request that starts Review for an accepted commit. RUN-07i needs an optional message written by the user.

**Still to verify** — What a rejected Git hook leaves on screen, and how often another Run takes the last place between commit and Review.

### RUN-07 examples to verify

1. Set the Project to save **When I accept**. Accept three files with `pnpm test` configured. Verify the dialog names the commit, check and reviewer. Afterwards one commit exists, the message is readable, and Review opens with the check running.
2. With the same setting, make the commit message model time out. Verify "Nothing was committed", the same three files are still listed and a retry produces one commit.
3. Set the limit to 1 and start a Run in another Project between the commit and the Review start. Verify the item shows **Accepted, Review not started**, and **Start Review** works later without touching a file.
4. Double-click the confirm button while a second window shows the same Conversation. Verify one commit and one Review Run.
5. Use the default setting and accept a version that is already saved. Review starts for exactly that commit and no second commit is created.

## RUN-08 Checks and verdict

**Today** — Review runs the Project’s automated checks one by one in the worktree, up to 10 minutes each. **Automated checks** shows counts and expands to the command, output and exit code. A failure does not stop the other checks or the agent. For “Detect first launch of the day”, a failing `pnpm test` is passed to the agent as evidence. The agent then reports on compliance with standards and on fulfillment of the requirements. Cubit stores no verdict such as Approved. It records only whether the agent says changes are required, which enables **Generate implementation changes** in **Review options**. The finish button needs only a completed latest Turn. Failing checks and unresolved findings neither block it nor add a warning. **Re-run review** immediately repeats all checks and the assessment with the same model. Follow-up messages can edit files but do not repeat checks. [Checks](../../src/renderer/src/components/conversations/stages/ReviewChecks.tsx) · [Actions](../../src/renderer/src/components/conversations/stages/ReviewActions.tsx) · [Workflow](../../src/main/conversations/workflows/ReviewWorkflow.ts)

**Possible problem** — `pnpm test` fails, the reviewer finishes its report, and the Conversation looks complete. The failure is one small count inside a closed "Automated checks" row. The report is ordinary prose, so "finished" and "passed" look alike. If Review stops before the reviewer gets its first message, for example because the worktree is on another branch, the Conversation shows no error at all.

**Option** — Show three separate results at the top of Review: checks, reviewer verdict and your decision. Passing results stay quiet and failures open themselves. The verdict must be stored, not guessed from text, for this to be reliable.

**Related Inbox decision** — Surface failures and actionable findings in [Inbox](navigation.md#nav-08-inbox-and-account) with links to the affected check or Review.

**Your decision** — Approved RUN-08a to RUN-08n. Store the verdict first. Separate findings, RUN-08o, are deferred.

### RUN-08 recommendations for review

- **RUN-08a · Keep** — Run checks before the reviewer and give the reviewer their full output. Continue with the remaining checks after one fails. Preserve earlier findings for a repeated Review.
- **RUN-08b · Add** — Show three labelled lines: **Checks** 1 failed, 3 passed. **Reviewer** Changes needed. **Your decision** Not finished. Each has text and an icon, never color alone.
- **RUN-08c · Change** — Use exactly **No changes needed**, **Changes needed** and **No verdict** for the reviewer. A missing or unreadable verdict is **No verdict**. A completed response is not a pass.
- **RUN-08d · Change** — Open the checks panel automatically when a check fails and list failures first. Keep passing checks visible but subtle, as decided in [PRJ-07](projects.md#prj-07-save-boundaries). Show only non-zero counts.
- **RUN-08e · Explain** — Distinguish **Failed**, **Timed out after 10 minutes**, **Cancelled** and **Did not finish**. Show exit code and duration. All four currently appear as failed.
- **RUN-08f · Change** — Show the end of the output first and combine normal and error output into one labelled view. Offer **Copy output**. Say when earlier output was cut off or secrets were hidden.
- **RUN-08g · Explain** — State what was judged: commit, plan version, Work Item text and the standards files read. If a standards file is missing or the Work Item changed after planning, say so beside the verdict.
- **RUN-08h · Explain** — If the reviewer edits files afterwards, mark results **From before the latest edits**. Offer **Run checks again**. Edits made in Review are part of what finishing will commit.
- **RUN-08i · Recover** — If Review stops before a report, show the reason in the Conversation with **Run full Review again**. After a restart, replace an unfinished check's spinner with **Did not finish**.
- **RUN-08j · Change** — Split the repeat action into **Run checks again** and **Run full Review again**. State the scope: all checks, the same model and the current worktree. Do not offer a single-check rerun as proof of a pass.
- **RUN-08k · Explain** — Allow discussion of findings in the same Conversation. When an answer changes the verdict, show **Verdict updated after your message** and keep the earlier report readable.
- **RUN-08l · Explain** — Beside the disabled model picker say "Review keeps its original model." If that model is unavailable, offer a new Review attempt with another model through [FLOW-09](journeys.md#flow-09-choose-an-agent-under-quota-pressure). Keep the earlier report.
- **RUN-08m · Keep** — Stop works during checks and during the report. A stopped Review has no verdict and can be run again.
- **RUN-08n · Verify** — Announce "Check failed: pnpm test" and the final verdict once to screen readers. In a narrow window stack the three lines and keep command output scrollable by keyboard.
- **RUN-08o · Defer** — Separate finding records that can be resolved one by one and linked to lines. Start with file links in the report. Structured findings need a new saved format.

**Application work** — RUN-08c needs a verdict saved per Review. RUN-08i needs failure and recovery events for Review. RUN-08j needs a checks-only run. RUN-08g needs a copy of the accepted Work Item text, in line with [IDEA-14m](ideas.md#idea-14-change-accepted-scope).

**Still to verify** — An endless spinner for a check interrupted by a crash. Source suggests it, but no one has reproduced it.

### RUN-08 examples to verify

1. Run Review for "Detect first launch of the day" with a failing `pnpm test`. Verify the failure is open with its last lines visible, the reviewer says **Changes needed**, and your decision is still open.
2. Switch the worktree to another branch while checks run. Verify the finished checks are kept, the reason appears in the Conversation and **Run full Review again** works after switching back. Repeat with a signed-out provider.
3. Force-close Cubit while a check runs. Reopen and verify **Did not finish**, no endless spinner and no passing result.
4. Ask a follow-up question and stop the answer. Verify the previous verdict is still shown with its report, and the screen explains what is needed before finishing.

## RUN-09 Return to implementation

**Today** — When Review reports that changes are required, **Review options → Generate implementation changes** opens **Post-review implementation changes** and starts generating at once. The Review model writes a prompt from the Work Item, accepted plan, Review messages and check results. This is read-only, takes up to 90 seconds and cannot be closed while it runs. The user can edit the text. **Cancel** discards it, and reopening generates a new one. **Send to implementation** sends it to the existing Implementation Conversation with that Conversation’s original model, opens the Conversation and moves the item back to Implementing. If sending fails, the text stays. Edits already made during Review remain in the same worktree. Accepting again commits, repeats all checks and reruns Review without another dialog. [Dialog](../../src/renderer/src/components/conversations/stages/ReviewChangesModal.tsx) · [Prompt](../../src/main/conversations/workflows/generateReviewChanges.ts) · [Trace](evidence/conversations.md#reviewchangesmodaltsx)

**Possible problem** — The report asks for a time zone fix. The way back is hidden under **Review options → Generate implementation changes**. Opening it immediately sends a request, and you cannot close the dialog until it ends. If you then cancel, the text is lost. After you send, the agent may answer that the finding is wrong and change nothing. **Accept implementation** then stays gray and the item cannot return to Review.

**Option** — Make **Request changes** a visible next step, keep the draft, and always provide a way back to Review. The trade-off is one more button next to the finish action.

**Your decision** — Approved RUN-09a to RUN-09m. Warn before reopening Implementation and allow a return to Review without changes.

### RUN-09 recommendations for review

- **RUN-09a · Keep** — Let the user edit the request before sending. Nothing changes until it is sent. Sending opens the existing Implementation Conversation and continues with its model, branch and worktree.
- **RUN-09b · Change** — When the verdict is **Changes needed**, show **Request changes…** beside the finish action and make it the primary one. With no findings keep it in the menu, disabled with "Reviewer found no required changes".
- **RUN-09c · Change** — Open the dialog without sending anything. Offer **Draft from findings** and an empty editor for the user's own words. Say that drafting uses the review model.
- **RUN-09d · Recover** — While drafting show **Stop drafting** and allow the dialog to close. Stopping or failing keeps anything already typed. A failed draft leaves the empty editor usable.
- **RUN-09e · Protect** — Keep the unsent request with this Review and restore it after closing or restarting. Mark it **Draft request** and retain it until sent or discarded. Apply the draft rules in [NAV-14](navigation.md#nav-14-leaving-a-draft).
- **RUN-09f · Explain** — Under the editor show the destination: "Sends to Implementation, same model, can edit this worktree. Review starts again after you accept the new changes." Keep the button **Send to Implementation**.
- **RUN-09g · Change** — In the Implementation Conversation show the sent text openly as **Changes requested from Review**, with a link back to the report. Today it is collapsed under "Show injected prompt" even after the user edited it.
- **RUN-09h · Explain** — Offer the two routes clearly. **Request changes** hands work to the implementer and repeats Review. Asking the reviewer to edit is quicker, but the reviewer then judges its own edit.
- **RUN-09i · Add** — If the implementer finishes without new changes, offer **Return to Review without changes**. Include its explanation for the reviewer. Do not create an empty commit or require a dummy edit.
- **RUN-09j · Protect** — A question in the Implementation Conversation after acceptance must not silently withdraw the item from Review. Warn "Sending reopens Implementation" and offer **Ask in Review instead**.
- **RUN-09k · Recover** — If the agent fails to start after sending, keep the request in Implementation with **Resume**. Do not tell the user that the item "is not in Review" when they retry from the dialog.
- **RUN-09l · Protect** — If the verdict changes or another window sends first, keep the text but disable sending. Show the newer verdict or a link to the request already sent.
- **RUN-09m · Verify** — After reacceptance show the previous report and the new one together. The reviewer states which earlier findings are resolved. Exact finding links depend on [RUN-08o](#run-08-checks-and-verdict).

**Application work** — RUN-09e needs a saved request draft. RUN-09i needs a return to Review without a commit. RUN-09j needs a guard before a message reopens the Run.

**Still to verify** — What the dialog shows when the implementation agent cannot start after sending.

### RUN-09 examples to verify

1. Choose **Request changes…**, draft from findings and edit it to "Use the system time zone." Close the dialog, restart Cubit and reopen. Verify the edited text returns and no agent ran.
2. Send it. Verify the Implementation Conversation opens with the request readable, one new Turn starts and the item shows Implementation.
3. Let the implementer reply that the time zone is already correct. Choose **Return to Review without changes**. Verify no commit is created and the reviewer receives the explanation.
4. Ask "Why did you use settings here?" in the accepted Implementation Conversation. Verify the warning. Cancel and check that the finished Review and its actions are still available.

## RUN-10 Finish

**Today** — The finish button depends on the Project’s push remote. With a valid GitHub.com address it is **Open PR details**. Otherwise it is **Accept and merge locally**, including for other Git hosts. Neither asks for confirmation. Both first commit any edits made during Review and run every check again. Failing checks do not stop them. Files changed by a check do. **Open PR details** then opens the pull request panel. It does not push or create a pull request, and the item stays in Review until the PR is merged. **Accept and merge locally** merges into the source branch in the user’s own Project checkout and marks the item Done. That checkout must be clean and on the source branch, and conflicts are tested before any file changes. The merge is not pushed. The worktree and task branch are kept. [Actions](../../src/renderer/src/components/conversations/stages/ReviewActions.tsx) · [Finalization](../../src/main/conversations/workflows/ReviewWorkflow.ts) · [Merge](../../src/main/conversations/workflows/mergeLocalReview.ts) · [Trace](evidence/conversations.md#reviewactionstsx)

**Current recovery behavior** — A dirty checkout or wrong branch is reported only after the commit and the second check run. Trying again keeps the commit but repeats the checks. Every click on **Open PR details** also repeats them, even when nothing changed. During finalization the composer offers Send, not Stop, so a slow check cannot be cancelled from there. If remote discovery fails, the error appears but the button stays disabled as “Loading remote status”. It is checked again when the window regains focus. [Finalization](../../src/main/conversations/workflows/ReviewWorkflow.ts)

**Possible problem** — The final button changes with the repository's remotes. In one Project it says **Open PR details**, yet it commits the reviewer's edits and reruns every check before showing anything, and it does so again on each click. In another it says **Accept and merge locally** and merges into `main` even when the final `pnpm test` fails. Neither mentions unresolved findings.

**Option** — Follow the Project's saved delivery setting and show one summary before finishing. Stop on failing checks unless the user explicitly overrides. This is stricter than today and adds one confirmation to an important action.

**Your decision** — Approved RUN-10a to RUN-10p. Failed checks, **Changes needed** or **No verdict** stop finishing unless the user records an override. Offer to remove the worktree afterwards. The later decision in [CMP-15](comparison.md#cmp-15-prepare-and-clean-up-worktrees) adds a list of worktrees and automatic cleanup, which is off by default.

### RUN-10 recommendations for review

- **RUN-10a · Keep** — Merge locally only into the recorded source branch, only when that checkout is clean, and test for conflicts before touching it. Agents never merge, push or commit by themselves.
- **RUN-10b · Change** — Choose the action from the Project's delivery setting in [FLOW-05](journeys.md#flow-05-deliver-locally-or-through-github). Show **Merge into `main`…** or **Prepare pull request…**. Adding a remote changes neither the button nor the result.
- **RUN-10c · Add** — Open a short summary first: destination, commits, files edited during Review that will be committed, checks to run, reviewer verdict and what happens next. Confirm with **Merge into `main`** or **Prepare pull request**. For a local merge, also list newer remote commits that it brings into `main`, as described in [RUN-04c](#run-04-workspace-and-dependencies).
- **RUN-10d · Verify** — Check the destination before committing or running tests. For a local merge confirm the branch, clean checkout and conflicts. For GitHub confirm the repository connection. Repeat these checks just before the merge.
- **RUN-10e · Protect** — Stop if a final check fails. Keep any commit made, show the output and offer **Request changes**, **Run checks again** or **Finish anyway…**. Today a failing check does not stop a local merge.
- **RUN-10f · Protect** — **Finish anyway…** requires naming what is being accepted, such as "1 failed check, reviewer says Changes needed". Findings are not counted until [RUN-08o](#run-08-checks-and-verdict) exists. Record the override in the timeline and later pull request text. It never counts as a successful Review.
- **RUN-10g · Protect** — Allow automatic merge only when the final checks passed and the verdict is **No changes needed** for that exact commit. An override or **No verdict** requires a manual merge under [GH-12](github.md#gh-12-merge-method).
- **RUN-10h · Add** — Show the current step: **Committing Review edits**, **Running checks 2 of 4**, **Merging**. Offer Stop until the merge begins. The progress survives closing the view and appears in every window.
- **RUN-10i · Change** — After preparation, offer **View pull request details** without repeating work. Prepare again only if files, the commit, the verdict or the checks changed. Pull request creation and pushing stay in [GH-07](github.md#gh-07-publish-manually) and GH-09.
- **RUN-10j · Recover** — For local problems name the exact cause and offer **Check again**: another branch is checked out, uncommitted files, conflicting files, or no recorded source branch. Confirm that nothing was merged. Never switch branches or stash automatically.
- **RUN-10k · Recover** — If the GitHub lookup fails, show **Could not check GitHub** with **Try again**, not a permanent "Loading remote status". If no repository is connected, show **Set up pull requests** before preparing anything.
- **RUN-10l · Explain** — If `main` moved since the work began, say "`main` has 3 newer commits. Checks ran on this branch, not on the merged result." Offer **Run checks after merge** as an optional step.
- **RUN-10m · Explain** — When finishing is unavailable, show why beside the button: Review is running, the last response was stopped, or there is no report yet. Link to the action that fixes it.
- **RUN-10n · Add** — Leave a lasting receipt in Review and on the Work Item: **Merged into `main` at `a1b2c3d`**, or **Ready for pull request at `a1b2c3d`**. Done for GitHub still waits for the observed merge.
- **RUN-10o · Recover** — If the merge happened but saving failed, detect that `main` already contains the commit and offer **Mark as done**. Do not merge again. Apply the receipt rules in [FLOW-08](journeys.md#flow-08-recover-from-a-partial-remote-write).
- **RUN-10p · Add** — Once the item is Done, offer **Remove worktree** in the receipt. Show its path and size. Refuse while it contains uncommitted files, a terminal is open in it or an agent is using it. Keep the branch. Remove a worktree automatically only if the user turned on cleanup under [CMP-15](comparison.md#cmp-15-recommendations-for-review). Afterwards say "Worktree removed. The branch is kept."

**Application work** — RUN-10b needs the FLOW-05 setting in the main process as well as the button. Today remote discovery also decides the finalization, the merge check and the dependency check. RUN-10e to RUN-10g need blocking final checks, a recorded override and the saved verdict from RUN-08c. RUN-10d and RUN-10i need a preflight and reuse of a prepared commit. RUN-10p needs Work Items, Changes and Conversations to stay readable without a worktree.

**Still to verify** — Publishing requires two separately recorded times to match to the millisecond. If they differ, the panel asks the user to prepare the Review again although they just did. How often this happens is unknown. Comparing the Run and commit would remove the risk.

### RUN-10 examples to verify

1. Set Daily Briefing to **Merge locally** and add a GitHub remote. Finish a clean Review. Verify the button still says **Merge into `main`…**, one merge happens, nothing is pushed and the receipt shows the commit.
2. Make `pnpm test` fail in the final run. Verify `main` is unchanged and the item stays in Review. Choose **Finish anyway…** and verify the exception is recorded and automatic merge is unavailable.
3. Have another branch checked out in the main folder. Verify the problem appears before any commit or check. Switch back, choose **Check again** and finish once.
4. Prepare a pull request, close the view and open it again. Verify **View pull request details** opens at once and no check runs a second time. Edit a file and verify preparation is required again.
5. Start finishing in two windows. Verify both show the same progress and one result.
6. Finish an item and leave an uncommitted file in its worktree. **Remove worktree** is refused and names the file. Commit or delete it and try again. The folder is gone, the branch remains and the Conversations still open.
