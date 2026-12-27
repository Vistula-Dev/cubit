# ClickUp and GitHub Issues from connection to delivery

[Flow map](README.md) · [clickup](evidence/clickup.md) · [github](evidence/github.md) · [taskSources](evidence/taskSources.md) · [shell](evidence/shell.md)

Trace [ClickUp requests](../../src/main/integrations/clickup/ClickUpClient.ts), [Issue requests](../../src/main/integrations/github/GitHubIssuesClient.ts), [shared reconciliation](../../src/main/integrations/taskSources/TaskSourceService.ts) and [publication](../../src/main/integrations/taskSources/TaskSourcePublication.ts). A Project can use both sources. A Work Item can have only one authoritative external task. Repository publishing is [separate](github.md).

### Review status and first questions

All 20 sections are decided. The user answered the first seven questions below on 2026-12-27 and approved the other recommendations. Each **Your decision** line lists what was approved or deferred. The **Today** text was corrected from source at [development snapshot d4e0eda](https://github.com/Vistula-Dev/cubit/tree/d4e0eda). No one ran the app or its tests, and no one contacted ClickUp or GitHub. Statements about how those services react still need a test.

These answers affect several sections.

| Question                                                            | Approved answer                                              | Where                                                                                                                   |
| ------------------------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| When should Cubit send ClickUp statuses?                            | Right after each stage change, after asking once per Project | [TASK-05b](#task-05-map-progress)                                                                                       |
| Should a new mapping or comment setting change existing tasks?      | No, offer that separately                                    | [TASK-05d](#task-05-map-progress), [TASK-06d](#task-06-pr-comment-fallback) and [TASK-09g](#task-09-import-versus-link) |
| Should the import dialog list your assigned ClickUp tasks?          | Yes                                                          | [TASK-07d](#task-07-import-a-clickup-task) and [TASK-10h](#task-10-board-refresh)                                       |
| May work that has not started take over a changed description?      | Yes, after a preview                                         | [TASK-19c](#task-19-scope-drift)                                                                                        |
| What if the task of started work moves out of the Project?          | Keep the link and pause updates                              | [TASK-14f and TASK-14g](#task-14-assignment-and-routing)                                                                |
| May another account take over a Project's links?                    | Yes, after checking access                                   | [TASK-01e](#task-01-account-scope)                                                                                      |
| Should Ideas publish batches to GitHub Issues too?                  | Yes, without blocker links                                   | [TASK-18i](#task-18-idea-batches-and-dependencies)                                                                      |
| May Cubit create a task again after a complete check found nothing? | Yes, after confirmation                                      | [TASK-17e](#task-17-unknown-publication-outcome)                                                                        |
| Should opening an old linked item read it again?                    | Yes, that one task, without polling                          | [TASK-11c](#task-11-freshness-and-limits)                                                                               |
| One refresh button or one per service?                              | One, with a menu                                             | [TASK-10b](#task-10-board-refresh)                                                                                      |

## TASK-01 Account scope

**Today** — In **Settings → Integrations** you paste a personal ClickUp API token and choose **Connect ClickUp**. Cubit asks ClickUp who owns the token, then saves the token encrypted by the operating system. The card then shows the account name and "Connected to ClickUp". That text comes from the saved record. Cubit does not check the token again when you open Settings. **Disconnect** works at once and has no confirmation. Work Items and links stay, but Cubit will not start an agent on a Work Item linked to ClickUp until the original account is back. GitHub Issues has no token of its own. It uses the account signed in to GitHub CLI, shared with pull requests. Each Project remembers which account it was connected with, so a different account does not take over its tasks. · [Trace](evidence/clickup.md#clickupaccountsettingstsx)

**When it fails** — A rejected token shows "ClickUp access denied. Check the token and task permissions." If the operating system cannot decrypt the saved token, the message is "ClickUp token could not be decrypted. Enter it again." Settings still says "Connected to ClickUp" in both cases, and the token field appears only after **Disconnect**. After a disconnect or a change of account, the board button **ClickUp** stays visible, runs without an error and updates nothing. [Account settings](../../src/renderer/src/integrations/clickup/ClickUpAccountSettings.tsx), [saved token](../../src/main/integrations/clickup/ClickUpCredentials.ts), [account checks](../../src/main/integrations/taskSources/TaskSourceService.ts) and [GitHub account](../../src/main/integrations/github/GitHubIssuesCredentials.ts).

**Possible problem** — You choose **Disconnect** in Settings to paste a newer token. It happens at once. The note says that work is preserved and syncing is paused. It does not say that agents can no longer start on "Detect first launch of the day" and every other linked Work Item. If the saved token can no longer be read, the card still says "Connected to ClickUp" and has no place to enter it again.

**Option** — Replace a token without disconnecting. Name the affected Projects and Work Items before a disconnect. Show an account problem as a problem with one matching action. The trade-off is one more dialog before disconnecting.

**Your decision** — Approved TASK-01a to TASK-01i. Another account may take over the links after Cubit checked its access. TASK-01j is deferred.

### TASK-01 recommendations for review

- **TASK-01a · Keep** — Check the token with ClickUp before saving it, encrypt it on this computer and never show it again. If the check fails, keep the typed token in the field. Reconnecting the same ClickUp account brings all its links back.
- **TASK-01b · Protect** — Before **Disconnect** ask "Disconnect ClickUp? 2 Projects and 5 linked Work Items stop updating. Agents cannot start on these 5 until you reconnect or unlink them." Mention unsent edits. **Cancel** is the default. Nothing changes in ClickUp.
- **TASK-01c · Add** — Offer **Replace token…** on the connected account. Check the new token first and swap only if it works. If it belongs to someone else, say "This token belongs to Ola, not Anna" before anything changes.
- **TASK-01d · Explain** — Replace "Connected to ClickUp" when it is not usable: "Cubit cannot read the saved token", "ClickUp no longer accepts this token" or "ClickUp could not be reached". The first two offer **Enter token again**, the last **Try again**. Mark only failures, as in [FLOW-04](journeys.md#flow-04-pick-up-assigned-work).
- **TASK-01e · Recover** — If a Project was connected by another account, say "Lists connected by Anna. You are signed in as Ola." Offer **Reconnect as Anna** or **Use Ola for this Project**, for ClickUp and GitHub Issues alike. The second checks every List and linked task first and names what Ola cannot open.
- **TASK-01f · Explain** — After connecting say "Connected as Anna. Next, choose Lists in a Project" and link to the Projects. If the user came from a board, return there as decided in [ITEM-01](projects.md#item-01-create-or-import).
- **TASK-01g · Explain** — Say beside **Disconnect** that the token stays valid in ClickUp, with a link to **Manage tokens in ClickUp**. Replace "Individual/testing use" with "This token acts as you in ClickUp."
- **TASK-01h · Explain** — In the GitHub section say "Used for pull requests and GitHub Issues." Sign-in and account changes follow [GH-01](github.md#gh-01-sign-in). There is no separate Issues account to connect or disconnect.
- **TASK-01i · Change** — Let Enter submit the token. Show **Checking token…** on the button. Announce the account name or the error, and keep focus in the field after an error.
- **TASK-01j · Defer** — Several ClickUp accounts at once, and signing in through a browser instead of a personal token.

**Application work** — TASK-01c needs a token swap that checks first. TASK-01d needs separate reasons for an unreadable, refused and unreachable token. TASK-01e needs a check of every List and linked task before the links move to another account.

**Still to verify** — Whether ClickUp answers a revoked token differently from a missing permission.

### TASK-01 examples to verify

1. Disconnect ClickUp with five linked Work Items in two Projects. Verify that the dialog names both Projects and the effect on agents, that **Cancel** changes nothing, and that reconnecting the same account restores all five links after a restart.
2. Replace the token with a mistyped one. Verify the old connection still works and the typed text is still there. Repeat with Ola's token and verify the warning appears before any Project changes.
3. Switch GitHub CLI to another account and open Daily Briefing. Verify the Project names both accounts and no linked Issue is reported as deleted.

## TASK-02 Connect Lists

**Today** — In Project settings → **ClickUp** choose **Add list** and paste List links or numeric IDs. Spaces and commas separate several entries, and repeated entries count once. One entry that Cubit cannot read disables the button for the whole paste. The message does not say which entry it is. There is no preview. A single click on **Add list** reads the Lists, saves them to the Project and refreshes its linked tasks. That refresh is the same one the board button runs, so it can also send waiting status updates and pull request comments for Lists that were already connected. Tasks from the new List do not appear on the board. You import them one at a time. A List can belong to one Project only, and a Project can have up to 50 Lists.

**When it fails** — If ClickUp rejects one List, nothing is saved, and the error does not name the List. If the List is saved but the refresh fails, the dialog stays open with an error even though the List is already connected. Adding a List reads all Lists of the Project again within the limit of 60 requests a minute, so pasting about 30 or more at once cannot finish. After you remove a List that still has linked Work Items, adding another List is refused with "Review the linked Work Items before disconnecting or changing their destination.", but there is nothing here to confirm that review. [List dialog](../../src/renderer/src/integrations/clickup/ClickUpProjectLists.tsx), [link reader](../../src/renderer/src/integrations/clickup/parseClickUpLists.ts) and [saving the connection](../../src/main/integrations/taskSources/TaskSourceService.ts).

**Possible problem** — You paste three links, and the second one is a task link. All three are refused with "Paste a ClickUp List link or a numeric List ID", and nothing says which one is wrong. When you fix it, "App backlog" appears in the table with **0** imported tasks. You expected your assigned tasks to appear, because the page says "Syncing tasks assigned to Anna."

**Option** — Show one line per pasted entry with its own result and let the good ones through. Say plainly that connecting a List imports nothing, and offer the next step. The trade-off is that a short dialog becomes a small list.

**Your decision** — Approved TASK-02a to TASK-02i. TASK-02j is deferred.

### TASK-02 recommendations for review

- **TASK-02a · Keep** — Accept several links or IDs separated by spaces, commas or lines. Ignore duplicates and stop at 50 Lists per Project. Check each List with ClickUp before saving. Adding a List does not change the mappings of the others.
- **TASK-02b · Change** — Show one row per entry: "App backlog", "Not a List link" or "Could not be opened". Every row keeps the pasted text so it can be found and corrected.
- **TASK-02c · Recover** — If some entries fail, offer **Add 2 Lists** and leave the failed ones in the field. Today one bad link or one List without access stops the whole set.
- **TASK-02d · Change** — Check after a paste, on Enter or when leaving the field. Today the error appears after the first typed letter of a link.
- **TASK-02e · Explain** — Name what was pasted. For a task link say "This is a task. Use **Import a task**." For a Space, Folder or saved view say "Open the List itself and copy its address." For another website say so.
- **TASK-02f · Explain** — If a List belongs to another Project, say "'App backlog' is already connected to Wedding App" with **Open its settings**. Today the message names neither the List nor the Project. For GitHub it also says "List" instead of "repository".
- **TASK-02g · Change** — Allow a List you can read but not edit. Mark it **Read only**, let its tasks be imported and offer no mappings or publishing. GitHub Issues already works this way for importing, while ClickUp refuses the List.
- **TASK-02h · Explain** — After saving, say "Connected 'App backlog'. No tasks were imported." Offer **Import a task**. Replace "Syncing tasks assigned to Anna" with "Cubit checks only tasks linked to a Work Item." Use the same message for Issue repositories.
- **TASK-02i · Explain** — If the Lists were saved but the first check of linked tasks failed, close the dialog and show the check as failed. Today the dialog stays open with an error, as if nothing was added.
- **TASK-02j · Defer** — Add **Browse Lists** to pick from Workspaces and Spaces. It avoids copying links but adds several requests and a new picker.

**Application work** — TASK-02b and TASK-02c need a result per entry instead of one error. TASK-02g needs a read-only List. Checking new and saved Lists twice should be avoided, because about 30 new Lists already exceed the limit of 60 requests a minute.

**Still to verify** — Which List links ClickUp produces today.

### TASK-02 examples to verify

1. Paste two List links and one task link. Verify three rows, **Add 2 Lists**, two saved Lists and the task link still in the field.
2. Lose the connection after the Lists are saved but before the first check ends. Verify that both Lists are in the table after a restart, the failure is named separately, and trying again adds no duplicate.
3. Add a List that Wedding App already uses. Verify the Project is named and neither Project changes.

## TASK-03 Remove a List

**Today** — The table lists each connected List with its name, ClickUp ID and number of imported tasks. The bin button opens **Remove App backlog?** with the text "Imported Work Items and their development history will be kept." The dialog does not repeat the number or name the Work Items. After **Remove list** the Work Items stay on the board and keep their link to ClickUp, but refresh skips them. An opened one shows "ClickUp: disconnected". Cubit also refuses to start an agent on them until you connect the List again or unlink the task. The dialog does not mention this, even when an agent is working or an edit is waiting to be sent. The saved status mappings of that List are deleted. Nothing changes in ClickUp, and the ClickUp account stays connected. · [Trace](evidence/clickup.md#clickupprojectliststsx)

**When it fails** — Errors appear in the dialog and you can try again. Before saving, Cubit reads all remaining Lists from ClickUp. If another List of the Project was deleted, or one of its mapped statuses no longer exists, the removal is refused too. The message does not name that List. While linked Work Items from the removed List remain, saving status mappings and adding other Lists are refused in this Project. Work Items archived in Cubit also count, although the table does not include them. [Removing a List](../../src/renderer/src/integrations/clickup/ClickUpProjectLists.tsx) and [connection checks](../../src/main/integrations/taskSources/TaskSourceService.ts).

**Possible problem** — You remove "App backlog" because the team moved elsewhere. The dialog promises that Work Items and history are kept. That is true. The next message to the agent on "Detect first launch of the day" is refused with "Reconnect the original account and List", because agents cannot work on a linked task whose List is not connected. The dialog gives only a number and no names. The four status mappings are deleted without a word.

**Option** — One dialog for Lists and Issue repositories. It names the affected Work Items and asks whether to keep the links paused or continue the work locally. The trade-off is one extra choice when a List has linked items.

**Your decision** — Approved TASK-03a to TASK-03j. The default keeps the links and pauses updates.

### TASK-03 recommendations for review

- **TASK-03a · Keep** — Ask before removing, keep every Work Item and its history, and change nothing in ClickUp or GitHub. A failed removal keeps the dialog open with the reason and leaves the List connected.
- **TASK-03b · Explain** — List the affected Work Items by name with their stage. Say "They will stop updating. Agents cannot start on them until you reconnect this List or unlink them." With no linked items, ask only for confirmation.
- **TASK-03c · Add** — Offer **Keep links, pause updates** as the default and **Unlink and continue locally**. The second follows [TASK-15](#task-15-unlink) for each item. **Cancel** changes nothing.
- **TASK-03d · Explain** — Say what is not kept: "Its 4 status mappings will be removed." For the last List add that the pull request comment setting is removed too. Connecting the List again starts with empty mappings.
- **TASK-03e · Protect** — If an agent is working on an affected item, say so and do not stop it. Say that its next message will need the List or an unlink. Edits that were not sent stay saved and are listed by name.
- **TASK-03f · Change** — Use this dialog when an Issue repository is removed too. Today GitHub lists the names and asks for a checkbox, while ClickUp shows only a count.
- **TASK-03g · Recover** — On an affected Work Item say "'App backlog' is no longer connected to Daily Briefing" with **Connect List again** and **Unlink**. Today the label says "disconnected" and nothing leads to a repair.
- **TASK-03h · Change** — Rename the column **Imported tasks** to **Linked Work Items**, because it also counts published tasks. Items archived locally are listed separately in the dialog.
- **TASK-03i · Verify** — After removal, focus moves to the next List or to **Add List**, and the result is announced. In a narrow window the remove button stays reachable without scrolling sideways.
- **TASK-03j · Recover** — After removing a List with linked Work Items, adding other Lists and saving mappings must keep working. Today both are refused with "Review the linked Work Items before disconnecting…", and this page offers no way to confirm that review.

**Application work** — TASK-03e needs to know which agents are active. TASK-03j needs the refusal to look only at newly affected Work Items.

**Still to verify** — How the dialog behaves with many affected Work Items in a narrow window.

### TASK-03 examples to verify

1. Remove a List with three linked Work Items and choose **Keep links, pause updates**. Verify the names, three kept items, the message on each and no change in ClickUp. Connect it again and verify the links work and the mappings are empty.
2. Remove a List while an agent is answering. Verify the answer finishes, the next message explains the missing List, and **Unlink and continue locally** lets work go on in the same workspace.
3. Remove the same List in two windows. Verify one removal and no error in the second window.
4. Remove a List with one linked Work Item and choose **Keep links, pause updates**. Then add another List and save a mapping. Verify both work.

## TASK-04 Connect Issue repositories

**Today** — In Project settings → **GitHub Issues** choose **Load repository remotes**, select one or more repositories and choose **Save Issue repositories**. Only GitHub repositories that are Git remotes of this Project can be chosen, for example `origin` and `upstream`. The list is empty until you load it. This choice is separate from the repository used for pull requests, which has its own card. If you remove a repository that has linked Work Items, Cubit names them and asks you to tick "I reviewed the linked Work Items affected by this change." They stay on the board, but they stop refreshing and Cubit will not start an agent on them until the repository is connected again. Labels, import and export are separate sections on the same card. Saving does not import or refresh any Issue. · [Trace](evidence/github.md#githubissuesprojectsettingstsx)

**When it fails** — Cubit looks up every GitHub remote, both when loading and when saving. One remote that was deleted or that you cannot access makes both fail, even if you did not select it. If the Project has no GitHub remote, the list stays empty without an explanation. When GitHub CLI is not signed in, **Save Issue repositories** is disabled and no reason is shown beside it. A repository already used by another Project is refused with "A selected List already feeds another Project.", without naming that Project. [Issue settings](../../src/renderer/src/integrations/github/GitHubIssuesProjectSettings.tsx), [remotes](../../src/main/integrations/github/GitHubIssuesService.ts) and [connection checks](../../src/main/integrations/taskSources/TaskSourceService.ts).

**Possible problem** — Pull requests already work for `owner/repo`, so you open **GitHub Issues** to import #17. The **Issue repositories** field is empty and does not open. You must first find a small refresh icon called "Load repository remotes". If one of the remotes no longer exists, the loading fails for all of them.

**Option** — Load the repositories when the section opens and offer the one already used for pull requests with one button. The two connections stay separate. The trade-off is one GitHub request per remote each time the section opens.

**Your decision** — Approved TASK-04a to TASK-04h.

### TASK-04 recommendations for review

- **TASK-04a · Keep** — Issues and pull requests have separate connections. Several repositories can supply Issues, and only repositories from the Project's Git remotes are offered. Connecting one capability never turns on the other.
- **TASK-04b · Change** — Load the choices when the section opens and show **Loading repositories…**. Keep the icon as **Refresh repositories**. Never show an empty field without a reason.
- **TASK-04c · Add** — If `owner/repo` is connected for pull requests, offer **Use `owner/repo` for Issues too**. Do the same in the other direction next to [GH-02l](github.md#gh-02-detect-repository). Save nothing before the click.
- **TASK-04d · Change** — Place **GitHub** and **GitHub Issues** next to each other in Project settings. Show one line in each: "Pull requests: `owner/repo`" and "Issues: not connected". Do not add indicators to the board, because [FLOW-04](journeys.md#flow-04-pick-up-assigned-work) shows only failures there.
- **TASK-04e · Recover** — If one remote cannot be read, still offer the others. Name the failed one with its reason, such as "`upstream`: repository not found or no access". Use the causes from [GH-02g](github.md#gh-02-detect-repository).
- **TASK-04f · Change** — Rename **Save Issue repositories** to **Save** and enable it only after a change. Show **Saved** or the reason it failed. Unsaved choices follow [NAV-14](navigation.md#nav-14-leaving-a-draft).
- **TASK-04g · Explain** — If GitHub gives only read access, say "You can import Issues here. Cubit cannot change labels or publish." This matches [TASK-02g](#task-02-connect-lists).
- **TASK-04h · Verify** — Repositories can be added and removed by keyboard. Each chosen repository announces its remote name and a named remove action. Long names wrap instead of being cut off.

**Application work** — TASK-04e needs a result per remote, both when loading and when saving.

### TASK-04 examples to verify

1. Open the section with `owner/repo` connected only for pull requests. Verify the suggestion, one click to connect it for Issues, an unchanged pull request setup, and **From GitHub** in the board menu after a restart.
2. Add a remote that points to a deleted repository. Verify `owner/repo` can still be connected and only the broken remote shows a reason.
3. Remove a repository with linked Issues. Verify the dialog from [TASK-03](#task-03-remove-a-list) appears before anything is saved.

## TASK-05 Map progress

**Today** — For each ClickUp List or Issue repository you can choose what Planning, Implementation, Review and Completed mean outside Cubit. ClickUp offers the statuses of the List. GitHub offers the labels of the repository and never closes or reopens the Issue. An empty row says "No automatic update". The two services behave differently. A GitHub label changes as soon as the Work Item changes stage, also when you drag its card. A ClickUp status is sent only at the next refresh, by the board button **ClickUp**, by a refresh inside the Work Item or after **Add list**. A new mapping also applies to stages that Work Items are already in. The first refresh after saving can therefore update many tasks at once, including finished ones. No list of these updates is shown before or after. · [Trace](evidence/taskSources.md#listsyncfieldstsx)

**When it fails** — If someone changed the status in ClickUp after your last refresh, Cubit does not overwrite it. It keeps the update as a conflict in the Work Item. Other failures, including a rate limit, wait there until you choose **Retry approved edit**. Moving to a stage without a mapping leaves the previous status or label in place. A single linked task that cannot be read stops all status updates from the board button for that Project. If a mapped status was renamed in ClickUp, saving fails with "A configured status no longer exists. Refresh Lists before saving.", but there is no such button. Clear that row first. [Mapping form](../../src/renderer/src/integrations/taskSources/ListSyncFields.tsx), [sending updates](../../src/main/integrations/taskSources/TaskSourceService.ts) and [automatic Issue labels](../../src/main/integrations/github/GitHubIssuesService.ts).

**Possible problem** — You map Review to "in review" and press **Save**. At the next refresh Cubit also changes the ClickUp status of every linked task whose Work Item is already in Review. Nothing warned you, and nobody asked for those changes. GitHub labels change as soon as the stage changes, but ClickUp statuses wait until someone refreshes. The settings page explains neither in the place where you choose.

**Option** — Describe each mapping as a sentence about a future update, use the same timing for both services and ask before touching existing tasks. The trade-off is more ClickUp requests, because updates no longer wait for a manual refresh.

**Your decision** — Approved TASK-05a to TASK-05i and TASK-05k. ClickUp statuses are sent right after each stage change, after asking once per Project. A new mapping applies only from now on. TASK-05j is deferred.

### TASK-05 recommendations for review

- **TASK-05a · Keep** — An empty row sends nothing. Backlog never sends an update. A change in ClickUp or GitHub never moves the card. For GitHub, Cubit replaces only the mapped labels and leaves all others alone.
- **TASK-05b · Change** — Send every mapped update right after the stage changes, for ClickUp as for GitHub Issues. Use the one permission per Project from [GH-14d](github.md#gh-14-downstream-completion) and name all mapped stages in it. Until it is given, updates wait for a refresh as today.
- **TASK-05c · Explain** — Title the section **Updates Cubit sends**. Show a sentence for each row, such as "When work enters Review, set 'in review' in ClickUp." Add once that everyone with access to the task sees it, and that going back to an earlier stage sends that stage's status again.
- **TASK-05d · Protect** — Saving a mapping affects only later stage changes by default. If tasks already differ, offer **Update 4 linked tasks…** with names, current and new status. Today the next refresh changes them without asking, including finished work.
- **TASK-05e · Recover** — If a mapped status or label no longer exists, mark that row with "'in review' was removed from App backlog" and ask for a new choice. The other rows can still be saved. Today **Save** fails without naming the row.
- **TASK-05f · Change** — Read the available statuses or labels when the section opens and offer **Reload statuses**. Today a new status appears only after an unrelated change is saved.
- **TASK-05g · Explain** — For GitHub say "Labels do not open or close the Issue. Merging a pull request that says 'Closes #17' does." Today the page says only that the Issue state does not follow Cubit's stage.
- **TASK-05h · Add** — Record each sent, skipped or failed update once in the timeline, with task, old and new value. Failures use the badge from [FLOW-04](journeys.md#flow-04-pick-up-assigned-work) and the **Try again** rules from [GH-14e](github.md#gh-14-downstream-completion). Conflicts belong to [TASK-13](#task-13-conflicts-and-pending-edits).
- **TASK-05i · Change** — Show **Not saved**, **Saving…** and **Saved** for each List. A failed save keeps the choices. Announce the result to screen readers.
- **TASK-05j · Defer** — Suggest rows with matching names, such as Review and "in review". Mark them **Suggested** and send nothing until the user saves.
- **TASK-05k · Protect** — For GitHub, compare only the mapped labels before an update. Today any other label change since the last read, such as a new `bug` label, counts as a conflict. Retry is then disabled, and the progress label is not sent.

**Application work** — TASK-05b needs updates that start from a stage change, as GitHub Issues already has. One ClickUp status update takes about 8 requests today, because account, List and task are read again. Reduce this first. TASK-05d needs a saved starting point for each new mapping.

**Still to verify** — Who is notified about status and label changes.

### TASK-05 examples to verify

1. Map Review to "in review" with four linked tasks already in Review. Save without updating them, refresh and restart. Verify no status changed. Then move one Work Item to Review and verify one update and one timeline entry.
2. Lose the connection while the update is sent. Verify the Work Item is still in Review and the failure is visible. Restore the connection, choose **Try again** in two windows and verify one change in ClickUp.
3. Delete a mapped status in ClickUp, then edit another row. Verify the broken row is named and the other change can be saved.
4. Add the label `bug` to Issue #17 on GitHub, then move its Work Item to Review. Verify the progress label is set and `bug` stays.

## TASK-06 PR comment fallback

**Today** — **Post PR links as ClickUp comments (fallback)** is off by default. It is meant for teams that do not use ClickUp's own GitHub integration. The checkbox appears in the card of every List, but it is one setting for the whole Project, and **Save** in any card stores it. When it is on, Cubit adds the comment "Cubit pull request: " with the link. It does this at the next ClickUp refresh and not when the pull request is created. The first refresh after switching it on covers every linked Work Item that already has a pull request, including finished ones. The label warns that assignees and watchers may be notified. No preview or list of posted comments is shown. GitHub Issues does not have this option, because new pull requests mention the Issue in their description. · [Trace](evidence/clickup.md#clickupprojectsettingstsx)

**When it fails** — Cubit remembers each posted link and searches the existing comments before posting, so a lost response should not create a second comment. A new pull request gets a new comment. The status is sent before the comment, so the status can be updated while the comment is missing. The notice then shows the error, and **Refresh task** tries again. An error on one task also stops the updates that were waiting for the tasks after it. Switching the option off does not remove comments that were already posted. [Project setting](../../src/renderer/src/integrations/clickup/ClickUpProjectSettings.tsx), [posting once](../../src/main/integrations/clickup/ClickUpClient.ts) and [refresh order](../../src/main/integrations/taskSources/TaskSourceService.ts).

**Possible problem** — You have two Lists. You tick **Post PR links as ClickUp comments (fallback)** under "App backlog" and save. It now applies to the other List too. At the next refresh Cubit comments on every linked task that has a pull request, including finished ones, and watchers may be notified. If ClickUp's own GitHub integration is on, they see the same link twice.

**Option** — Make this one Project setting with its own save, an exact sample and a clear start: only new pull requests. The trade-off is that old tasks get a link only if you ask for it.

**Your decision** — Approved TASK-06a to TASK-06i. Turning comments on covers only pull requests linked from now on.

### TASK-06 recommendations for review

- **TASK-06a · Keep** — Off by default. Before posting, Cubit looks for the same link in the task's comments, so a repeated attempt does not post it twice. A failed comment does not undo a status that was already sent.
- **TASK-06b · Change** — Move it out of the List cards into its own section, **Pull request comments in ClickUp**, with "Applies to all Lists in Daily Briefing" and its own **Save**. Saving a mapping no longer saves this setting.
- **TASK-06c · Explain** — Show the exact comment: "Cubit pull request: https://github.com/owner/repo/pull/42". Say "Everyone with access to the task can read it. ClickUp decides who is notified."
- **TASK-06d · Protect** — Turning it on covers only pull requests linked from now on. Offer **Comment on 3 existing tasks…** as a separate step with their names. This is the same rule as [TASK-05d](#task-05-map-progress).
- **TASK-06e · Explain** — Say when it is needed: "Leave this off if ClickUp's GitHub integration is set up. Cubit already adds `CU-86a1` to new pull requests, which links them there." Say that Cubit cannot check whether that integration works.
- **TASK-06f · Change** — Post when a pull request is created or linked, not at the next refresh. Use the permission from TASK-05b. Show the setting in the pull request preview: "Also posts this link to ClickUp task `CU-86a1`."
- **TASK-06g · Add** — Record **Posted**, **Not posted: reason** or **Not confirmed** once in the timeline. After a lost response, check the comments first as in [FLOW-08](journeys.md#flow-08-recover-from-a-partial-remote-write).
- **TASK-06h · Explain** — Say that turning it off leaves existing comments in ClickUp. If another pull request is linked later, a second comment is posted and the first one stays.
- **TASK-06i · Keep** — GitHub Issues has no such setting. New pull requests already mention the Issue with "Closes". Delivery evidence stays separate in [TASK-20](#task-20-delivery-evidence).

**Application work** — TASK-06d needs a starting point like TASK-05d. TASK-06f needs the comment to follow the pull request instead of the refresh. TASK-06g needs saved results.

**Still to verify** — Whether watchers are notified, although Cubit asks ClickUp not to notify everyone.

### TASK-06 examples to verify

1. Turn the setting on with three linked tasks that have pull requests. Verify no comment is posted. Create #42 for a fourth and verify one comment, the exact text and one timeline entry.
2. Lose the response after ClickUp saved the comment. Verify **Not confirmed**, then **Try again**, and still one comment. Repeat from a second window.
3. Change a mapping without touching this setting. Verify the comment setting stays as it was.

## TASK-07 Import a ClickUp task

**Today** — On the board open **Work Item options** beside **New Work Item** and choose **From ClickUp**, or use **Import ClickUp task** in Project settings. Paste a task link or ID and choose **Preview task import**. Nothing is created yet. The preview shows the List, title, description, status, priority and assignees, but not the due date. **Import reviewed task** is enabled after you confirm that ClickUp owns the title, assignees and other task details. Cubit then reads the task again and stops if it changed. The result is one draft Work Item with assistance switched on. No agent starts and nothing is written to ClickUp. The dialog closes without opening the new Work Item. The task must be in a List connected to this Project, but it does not have to be assigned to you. · [Trace](evidence/clickup.md#clickuptaskimporttsx)

**When it fails** — A task from another List gives "Choose a connected ClickUp destination.", without naming the List. A task that is already linked gives "This ClickUp task is already linked.", without a way to open that Work Item. This includes Work Items in other Projects and ones archived in Cubit, which the board hides. **From ClickUp** is missing from the menu when no List is connected or another account is signed in. Only links of the form `app.clickup.com/t/` followed by the ID are accepted. A task title over 200 characters is rejected with "ClickUp returned unsupported task data. Local work was preserved." [Import dialog](../../src/renderer/src/integrations/clickup/ClickUpTaskImport.tsx), [link reader](../../src/renderer/src/integrations/clickup/parseClickUpTask.ts) and [preview and import](../../src/main/integrations/taskSources/TaskSourcePublication.ts).

**Possible problem** — You copy `CU-86a1` from a pull request that Cubit wrote and paste it into **Import ClickUp task**. Cubit asks ClickUp for a task with that exact text and does not remove the prefix. You try the right ID, but the task is in a List that is not connected. The answer is "Choose a connected ClickUp destination", without the name of the List. For GitHub you could simply have browsed.

**Option** — Two clearly named steps, a picker of your assigned tasks and errors that lead to the next action. The picker uses data that Cubit already reads during a refresh. The trade-off is that opening it costs at least one request per List.

**Approved for global Search** — ClickUp tasks are discoverable in the optional external scope before import. [NAV-07m](navigation.md#nav-07m-external-search)

**Your decision** — Approved TASK-07a to TASK-07j. The import dialog lists the ClickUp tasks assigned to the user. Nothing is imported by itself. TASK-07k is deferred.

### TASK-07 recommendations for review

- **TASK-07a · Keep** — Finding a task creates nothing. Changing the input clears the old preview. On confirmation Cubit reads the task again and stops if it has changed. Importing changes nothing in ClickUp and starts no agent.
- **TASK-07b · Change** — Name the steps **Find task**, **Review** and **Create linked Work Item**. They replace **Preview task import** and **Import reviewed task**. Use the same words for GitHub Issues.
- **TASK-07c · Change** — Accept `86a1`, `CU-86a1` and task links, including links with a Workspace ID. For a custom ID such as `APP-12` that Cubit cannot use, say "Paste the task link instead." Accept the same forms when linking an existing Work Item, which today takes only the plain ID.
- **TASK-07d · Add** — Above the field show **Assigned to you**: open tasks from this Project's connected Lists that are not linked yet, with List, status and a filter. It uses the same results as [external Search](navigation.md#nav-07m-external-search). Pasting still works while it loads or fails.
- **TASK-07e · Recover** — For a task outside the connected Lists say "This task is in 'Marketing', which is not connected to Daily Briefing." Offer **Connect 'Marketing' and continue** and **Cancel**. The preview stays while the List is added.
- **TASK-07f · Recover** — For a task that is already linked say "Linked to 'Detect first launch of the day' in Daily Briefing" with **Open**. Say if that item is archived locally. Today the message names neither the item nor the Project.
- **TASK-07g · Explain** — Point out a finished task or one assigned to someone else, for example "This task is Complete in ClickUp." It can still be imported, and importing does not assign it to you. Later assignment changes belong to [TASK-14](#task-14-assignment-and-routing).
- **TASK-07h · Explain** — Say in the review that comments, attachments, subtasks and checklists are not imported, with **Open in ClickUp**. Name the Project, List and account name. Today the account is shown as a number.
- **TASK-07i · Explain** — Use separate messages for not found, no access, no connection, a request limit with the next time, and a title over 200 characters. GitHub already names the title limit. ClickUp says "unsupported task data".
- **TASK-07j · Change** — Enter starts the search. Focus then moves to the heading of the review, and errors are announced beside the field. In a narrow window the final buttons stay visible under a long description.
- **TASK-07k · Defer** — Importing several tasks in one step. Each imported task still needs its own review.

**Application work** — TASK-07d needs assigned tasks that are not linked yet. Cubit already reads them during a refresh and drops them. TASK-07f needs the linked Work Item in the reply.

**Still to verify** — Which task links ClickUp produces today, and whether titles can be longer than 200 characters.

### TASK-07 examples to verify

1. Paste `CU-86a1`, review it and create the Work Item. Verify one card, the ClickUp link, no change in ClickUp and the same result after a restart.
2. Paste a task from an unconnected List and choose **Connect 'Marketing' and continue**. Verify the List is saved once and the same preview returns. Fail the connection and verify nothing was imported.
3. Import the same task in two windows. Verify one Work Item. The second window offers **Open**.

## TASK-08 Find an Issue

**Today** — **From GitHub** on the board, **Browse and import Issues** in Project settings and **Link GitHub Issue** in a Work Item open the same dialog. It selects the first connected repository and immediately lists its open Issues, most recently updated first. You can change the repository, search by text, choose open, closed or all, and tick **Assigned to me**. Text and filters apply after **Search**. You can also enter `17`, `#17` or the full Issue link and choose **Preview**. Each row shows the number, title and state. An Issue already linked to a Work Item in any Project says "Imported" and cannot be chosen, but the row does not link to that Work Item. Results come in pages of 30. Choosing an Issue opens a preview and creates nothing. · [Trace](evidence/github.md#issuebrowsertsx)

**When it fails** — GitHub returns at most 1,000 results for one search. After the last of them the next-page button is disabled, with no message that there may be more. "No matching Issues." is shown only when a page is empty. A link must belong to the selected repository, even if another connected one matches, and a link to a comment is not accepted. Searching shares a limit of 45 requests a minute with refresh and label updates, and each page uses at least two. A title over 200 characters is listed but cannot be previewed, and the message asks you to shorten it in GitHub. [Issue browser](../../src/renderer/src/integrations/github/IssueBrowser.tsx), [search](../../src/main/integrations/github/GitHubIssuesClient.ts) and [accepted references](../../src/shared/integrations/github/issues.ts).

**Possible problem** — You search for "first launch" and choose the third of 30 results. The preview appears below the whole list, outside the visible area, so nothing seems to happen. You scroll down, see that it is the wrong Issue and press **Cancel**. The dialog closes and your search is gone. A row marked "Imported" cannot be opened, even though its Work Item exists.

**Option** — Keep search and review as two steps in one dialog, with a way back to the same results. Let an imported Issue open its Work Item. The trade-off is that results and preview are no longer visible at the same time.

**Approved for global Search** — GitHub Issues are discoverable in the optional external scope before import. [NAV-07m](navigation.md#nav-07m-external-search)

**Your decision** — Approved TASK-08a to TASK-08j.

### TASK-08 recommendations for review

- **TASK-08a · Keep** — Start with open Issues, newest changes first, in pages of 30. **Search** runs only on Enter or a click. A number or link finds an Issue directly, even when it is outside the search results. Pull requests are left out.
- **TASK-08b · Change** — Choosing an Issue opens the review in place of the list. **Back to results** returns to the same search, page and row. Only closing the dialog ends the search.
- **TASK-08c · Change** — For an imported Issue replace the disabled button with **Open Work Item** and name its Project. Say **Archived locally** if that is the case.
- **TASK-08d · Explain** — Show the repository above the results and in the review as `owner/repo #17`. With one connected repository, show it as text instead of a picker. Write the states as **Open** and **Closed**.
- **TASK-08e · Explain** — Say why the list is empty or ends: "No open Issues match 'first launch'" with **Include closed**, or "GitHub shows only the first 1,000 of 3,412. Narrow the search." Today **Next** just turns off.
- **TASK-08f · Recover** — Accept a link with a comment or extra parameters. If it points to another connected repository, switch to it. If the repository is not connected, offer **Connect repository**. For `/pull/42` say "This is a pull request."
- **TASK-08g · Recover** — If a page fails to load, keep the previous one visible, show the reason and offer **Try again** for that page. A failed search never says "No matching Issues", and a new search clears the old error.
- **TASK-08h · Protect** — While an import is being saved, Escape or a click outside does not close the dialog. ClickUp already works this way. While only a search is loading, closing is allowed.
- **TASK-08i · Add** — Remember **Assigned to me** and the last repository for each Project. The first time it is off, so that unassigned Issues are visible. Do not remember the search text.
- **TASK-08j · Verify** — All steps work by keyboard. Each row is one named button. After a search announce "30 Issues, page 1". **Back to results** returns focus to the chosen row.

**Application work** — TASK-08c needs the linked Work Item instead of only "imported". TASK-08e needs the total number of results.

**Still to verify** — Whether switching tabs clears an open preview.

### TASK-08 examples to verify

1. Search, go to page 2, open an Issue and choose **Back to results**. Verify the same page, filters and focus. Import another one, search again and verify **Open Work Item** on its row.
2. Lose the connection on page 3. Verify page 2 stays visible with **Try again**, and the retry loads page 3 once.
3. Paste a link to an Issue in a second connected repository. Verify the repository changes and the review shows its full name.

## TASK-09 Import versus link

**Today** — Importing creates a new draft from the external task. Linking connects a task to the Work Item you already have. In a local Work Item you enter a ClickUp task ID, or use **Link GitHub Issue** to find an Issue. Both show the same preview and need the same confirmation that the service owns the title, assignees and other task details. When you link, the Work Item takes the external title and your local title is not kept. Your description stays as the accepted scope for agents and moves to the card **Cubit description**. The main editor then shows the external description. The preview says that the local description will be preserved, but it does not show the two texts together or mention the title change. One Work Item can have one external task, and a task can be linked only once. · [Trace](evidence/taskSources.md#publicationcontrolstsx)

**When it fails** — Cubit reads the task again before linking and asks for a new review if anything in the preview changed. The ClickUp field here accepts only an ID. A pasted link gives "Invalid ClickUp request.", although import accepts links. Linking itself sends nothing. If the Work Item has already left Draft and its stage has a mapping, the next refresh sends that status or label to the task. A difference between your description and the external one is not marked as a change. Unlinking later does not bring back the old title. [Link review](../../src/renderer/src/integrations/taskSources/PublicationControls.tsx), [ClickUp field](../../src/renderer/src/integrations/clickup/ClickUpLinkForm.tsx) and [link and import](../../src/main/integrations/taskSources/TaskSourcePublication.ts).

**Possible problem** — You already wrote "Detect first launch of the day" with a careful description and link it to `CU-86a1`, whose title is "First run?". The preview shows only the ClickUp text. After linking, your title is replaced and the old one is not recorded. The page now shows the ClickUp description, while agents still work from yours, which is folded away under **Cubit description**.

**Option** — Import and link share one review, but linking shows both versions and states which text agents will use. The trade-off is a taller review for linking. Importing becomes shorter.

**Your decision** — Approved TASK-09a to TASK-09j. Linking or importing sends no status until the next stage change.

### TASK-09 recommendations for review

- **TASK-09a · Keep** — Importing creates a new Work Item. Linking changes the open one and creates no card. Neither changes the external task or starts an agent. A Work Item has one external task, and a task is linked only once.
- **TASK-09b · Change** — When linking, show **In Cubit** and **In ClickUp** side by side for title and description, and mark differences. In a narrow window stack them. If they match, say so and hide the comparison.
- **TASK-09c · Explain** — Name the result on the button and above it: "The title becomes 'First run?'. Agents keep using the Cubit description." Offer **Copy Cubit title**. Sending local text to ClickUp stays a separate upload in [TASK-12](#task-12-edit-linked-content).
- **TASK-09d · Add** — For a Work Item in Backlog, let the user choose **Keep Cubit description**, the default, or **Use ClickUp description**. After a plan was accepted, only the first is possible. Later changes go through [TASK-19](#task-19-scope-drift).
- **TASK-09e · Change** — Replace the required checkbox with a sentence: "Title, assignees and status come from ClickUp. Cubit keeps the description that agents use and the work history." Nothing is sent, and **Unlink** can end the link, so one clear button is enough.
- **TASK-09f · Change** — Show **Start in** with the stage suggested under [ITEM-04](projects.md#item-04-board-movement) and its reason, such as "Review, because #42 is open and mentions this task". The user can change it. If no evidence is found, start in Backlog as today.
- **TASK-09g · Protect** — Importing or linking sends no mapped status, even if the item already is in Review. Updates start with the next stage change. Today linking such an item can change its ClickUp status at the next refresh.
- **TASK-09h · Change** — On a local Work Item show one button, **Link to a task…**, with ClickUp and GitHub Issue as choices. For a service that is not set up, offer **Connect**. Today the page asks for the "original" account even if none was ever connected.
- **TASK-09i · Add** — Close the review and say "Imported to Backlog" or "Linked to `CU-86a1`" with **Open**. Record a link in the timeline with the previous title. Today only an import leaves an entry.
- **TASK-09j · Recover** — If the task changed during the review, keep the dialog open, load the new version, mark what changed and ask again. Today the user gets only "Review its values again".

**Application work** — TASK-09f needs the stage suggestion from [ITEM-04](projects.md#item-04-board-movement). TASK-09g needs the current stage saved as already handled when linking. TASK-09i needs a timeline entry for a link.

### TASK-09 examples to verify

1. Link a local Work Item with its own description to `CU-86a1`. Verify the comparison, the new title, the kept description for agents, the old title in the timeline and no change in ClickUp after a restart.
2. Have a colleague change the ClickUp title while the review is open. Confirm and verify that nothing was linked, the new title is marked and a second confirmation links once.
3. Import a task that #42 mentions, with a mapping for Review. Verify the suggested stage and its reason, and that no status is sent.

## TASK-10 Board refresh

**Today** — The board has a button **ClickUp** and a button **GitHub Issues**. Each one refreshes the linked Work Items of this Project. New assigned tasks are never added to the board. The buttons do not say "refresh", and they do more than read. After reading, Cubit also sends waiting status or label changes for this Project and, if switched on, pull request comments. For ClickUp, Cubit first reads the tasks assigned to you, including closed ones, in the connected Lists of all Projects that use this account. It then reads the remaining linked tasks of this Project one by one. For GitHub it reads only this Project's linked Issues. Nothing refreshes on a timer or when Cubit starts. A successful refresh shows no count, time or list of sent updates.

**When it fails** — A ClickUp List that cannot be read, even one from another Project, stops the refresh before anything is updated here. If a single linked task cannot be read, the others are updated, but no waiting status is sent. Cubit marks that task "It may be deleted or inaccessible" even when the cause was a timeout or a rate limit, and agents cannot start on it until a refresh succeeds. Cubit allows itself 60 ClickUp or 45 GitHub requests a minute. A long ClickUp scan continues where it stopped after you press the button again. GitHub starts again from the first Issue, so with more than about 43 linked Issues in a Project the later ones are never reached. [Refresh](../../src/main/integrations/taskSources/TaskSourceService.ts), [ClickUp scan and limit](../../src/main/integrations/clickup/ClickUpClient.ts), [GitHub limit](../../src/main/integrations/github/GitHubIssuesClient.ts) and [notices](../../src/renderer/src/integrations/taskSources/TaskSourceNotices.tsx).

**Possible problem** — A button with a circular arrow and the word **ClickUp** can mean many things. You press it after ClickUp was disconnected. It finishes without an error and nothing was checked. With a working connection it can also send statuses and comments that were waiting. It never adds the new task that was assigned to you this morning.

**Option** — One button named after what it does, with a short result. New assigned tasks are offered, never added. The trade-off is that checking both services uses both request limits.

**Your decision** — Approved TASK-10a to TASK-10k. One button refreshes both services, with a menu for a single one.

### TASK-10 recommendations for review

- **TASK-10a · Keep** — Refresh changes only Work Items of this Project and never creates one. After a request limit, ClickUp continues reading its Lists where it stopped. Items that were not checked keep their last known values.
- **TASK-10b · Change** — Replace the **ClickUp** and **GitHub Issues** buttons with one **Refresh linked tasks**. Its menu offers a single service. A failure in one does not hide the result of the other. The button always shows progress.
- **TASK-10c · Explain** — Never finish silently without checking. Say "ClickUp is not connected" or "Lists were connected by Anna" with the action from [TASK-01](#task-01-account-scope). Today both cases look like a successful refresh.
- **TASK-10d · Add** — Show a short result: "12 checked, 3 changed, 1 could not be opened, 4 not checked yet". Each number opens the matching Work Items. If all went well, the text disappears by itself.
- **TASK-10e · Explain** — If updates are waiting, say so before they are sent: "Also sends 2 waiting updates" with their names. A refresh never repeats an update that already arrived. What may be sent is decided in [TASK-05](#task-05-map-progress) and [TASK-06](#task-06-pr-comment-fallback).
- **TASK-10f · Recover** — After a request limit, start the next refresh with the items checked longest ago. Today GitHub starts again from the first Issue, so with more than about 40 linked Issues the last ones may never be reached. A paused ClickUp check that is older than five minutes starts again. Freshness is shown in [TASK-11](#task-11-freshness-and-limits).
- **TASK-10g · Protect** — One unreadable List, unreadable task or failed update must not stop the rest. Today an unreadable List of another Project stops the whole ClickUp refresh, and one unreadable task stops all waiting updates. Report each failure on its own card and in [Inbox](navigation.md#nav-08-inbox-and-account).
- **TASK-10h · Add** — After a ClickUp refresh say "2 tasks assigned to you are not in Cubit" with **Show**. It opens the list from [TASK-07d](#task-07-import-a-clickup-task). Importing stays a separate choice.
- **TASK-10i · Explain** — Say in the tooltip "Reads all Lists connected to your ClickUp account, including those of other Projects. Changes only Daily Briefing." Cubit needs this to notice a task that is in the Lists of two Projects.
- **TASK-10j · Change** — Show an error once, beside the button, instead of also repeating it in the floating **ClickUp notices** button. Announce start and result. In a narrow window the button may shrink to its icon but keeps its full name for screen readers.
- **TASK-10k · Protect** — One task with an unusually long title or description must not stop the refresh. Skip it, name it and continue. Today one such task assigned to you stops every ClickUp board refresh, even if it is not linked to Cubit.

**Application work** — TASK-10d needs counts in the reply. TASK-10f needs a saved position or order for GitHub. TASK-10g needs errors per List, task and update instead of one for the whole refresh.

**Still to verify** — Real request limits, and whether a scan of many Lists finishes within a minute.

### TASK-10 examples to verify

1. Change one linked task and assign one new task in ClickUp, then refresh. Verify one updated card, no new card, the counts and the offer to show the new task.
2. Disconnect ClickUp and refresh. Verify a clear message and no changed values. Reconnect the same account and verify the next refresh works.
3. Refresh a Project with 60 linked Issues until the limit is reached, then again when it allows. Verify that all 60 were checked after the second attempt and none was marked as deleted because of the limit.
4. Press the button in two windows. Verify that waiting updates and comments arrive once.
5. Remove your access to a List of another Project and refresh Daily Briefing. Verify its own tasks are updated, waiting updates are sent and the unreadable List is named.

## TASK-11 Freshness and limits

**Today** — Cubit does not refresh linked tasks on a timer. It reads a task when you choose **Refresh ClickUp task** or **Refresh GitHub Issue**, refresh the board, upload an edit or start agent work. A stage change with a mapped label also refreshes that Issue. The line under the task controls says, for example, **ClickUp: current · Last refreshed:** with a date and time. After five minutes **current** becomes **stale**, but nothing new is loaded. Other words are **disconnected**, **pending**, **conflict** and **failed**. Refresh also writes: it sends the saved status or label mapping for the current stage and, if enabled, the pull request comment. Opening a linked item, and entering its metadata fields, also asks the tracker for available statuses and assignees. That does not update the freshness time. · [Trace](evidence/taskSources.md#tasksourceworkitemtsx)

**When a limit is reached** — Cubit allows itself 60 ClickUp or 45 GitHub Issues requests per minute and stops earlier when ClickUp reports ten or fewer left. Nothing is queued. The action fails with a message and you repeat it later. The next possible time appears only in the floating **ClickUp notices** or **GitHub Issues notices** panel. A long ClickUp board refresh continues where it stopped. [Freshness line](../../src/renderer/src/integrations/taskSources/PendingChanges.tsx) · [Refresh](../../src/main/integrations/taskSources/TaskSourceService.ts) · [ClickUp requests](../../src/main/integrations/clickup/ClickUpClient.ts) · [Issue requests](../../src/main/integrations/github/GitHubIssuesClient.ts)

**Possible problem** — You open "Detect first launch of the day" after lunch. The line says "ClickUp: stale", but nothing will read the task until you press refresh. If a request limit is reached during that read, Cubit says the task "may be deleted or inaccessible". The same happens if you are offline when Cubit checks the task before a Run. After that, new Runs stay blocked until a refresh succeeds, although nothing is wrong with the task.

**Option** — Read a linked task when you open it and its data is old. Show freshness only when there is something to know, and never present a connection problem as a missing task. This costs a few more requests, but no background polling.

**Your decision** — Approved TASK-11a to TASK-11i. Opening a linked item reads it again if its data is older than five minutes.

### TASK-11 recommendations for review

- **TASK-11a · Keep** — Saved values stay visible when a read fails. Refreshing one item stays separate from [refreshing the board](#task-10-board-refresh). Manual and automatic reads share one request limit per service.
- **TASK-11b · Change** — Remove the permanent "ClickUp: current · Last refreshed" line. Put "Read at 09:41" in the tooltip of **Refresh ClickUp task**. Show visible text only for old or failed data: **Last read 2 hours ago**. This follows [FLOW-04](journeys.md#flow-04-pick-up-assigned-work).
- **TASK-11c · Add** — When a linked item is opened and its data is older than five minutes, read that one task in the background. Keep the old values until the answer arrives. Never replace a draft. Do not read again while the item simply stays open.
- **TASK-11d · Change** — When Cubit is offline, times out or hits a limit, say "Could not read CU-86a1. Showing values from 08:10." Keep the previous state of the item. Do not mark the task as unavailable and do not ask to archive it.
- **TASK-11e · Recover** — If the check before a Run fails for a temporary reason, stop only that start and offer **Try again**. The next start checks again without a separate refresh. The message names the service, as in [RUN-01g](execution.md#run-01-start-planning).
- **TASK-11f · Change** — At a request limit, disable refresh and show "ClickUp limit reached. Next read at 09:43." beside it. Use the same sentence for GitHub Issues, which today only says "Retry in a minute".
- **TASK-11g · Protect** — Load statuses and people when the item opens, reuse them for five minutes and reload them on request. Today every move into the metadata area sends four ClickUp requests, out of 60 allowed per minute.
- **TASK-11h · Change** — Keep a refresh error until the same item or board is read successfully. Today an unrelated successful action, such as saving a mapping, clears it.
- **TASK-11i · Verify** — Announce the result of a manual refresh once to a screen reader. The minute clock and quiet background reads must not trigger announcements or move focus.

**Application work** — TASK-11d needs temporary and lasting read errors kept apart, in both services. TASK-11c needs a read when an item opens. TASK-11h needs an error per item or board.

**Still to verify** — How often a limit or a short network failure marks a task as unavailable in practice.

### TASK-11 examples to verify

1. Read `CU-86a1` at 08:10, change its due date in ClickUp and open the item at 10:00. Verify the old date shows first, the new one replaces it, one task read is sent, and the saved read time is 10:00.
2. Go offline and choose **Start planning**. Verify the start stops with "Could not read CU-86a1", the item gets no lasting warning, and a second start works once you are online.
3. Reach the ClickUp limit during a board refresh. Verify unread items keep their earlier read time, none is called deleted, and refresh becomes available at the time shown.
4. Move between description and metadata twenty times. Verify the options are loaded once.

## TASK-12 Edit linked content

**Today** — A linked Work Item shows the title and description from ClickUp or GitHub in the normal editor. ClickUp adds status, assignees, priority and due date. GitHub adds issue state, assignees and labels. Changes stay in a draft in this tab. Leaving a field sends nothing. The **Upload** icon sends only the changed fields, and **Discard** returns to the last loaded version. Both are inactive until something changes. Status and assignees stay disabled until their options have loaded. A ClickUp status is locked while the current stage has a saved mapping, and hovering the icon explains it. Closing the tab with a draft opens **Unuploaded tracker changes** with **Cancel**, **Discard** and **Upload**. The draft survives a restart, but a second view of the same item has its own draft. · [Trace](evidence/taskSources.md#taskmetadatatsx)

**What Upload checks** — Cubit first reads the current task. If a field you changed also has another value there, nothing is sent and your edit is kept. After sending, it reads the task again and compares. Success has no message. Your agent instructions do not change: **Cubit description** keeps the accepted text. If you uploaded a new description, that section reports it as **ClickUp description changed**, although the change was yours. [Controls](../../src/renderer/src/integrations/taskSources/TaskSourceWorkItem.tsx) · [Draft](../../src/renderer/src/integrations/taskSources/useTaskSourceEditor.ts) · [Metadata](../../src/renderer/src/integrations/taskSources/TaskMetadata.tsx) · [Upload](../../src/main/integrations/taskSources/TaskSourceService.ts)

**Possible problem** — You add "Ignore time zone changes" to the description, press the upload icon and start planning. ClickUp now has the sentence. The agent does not, because planning uses the description accepted in Cubit. That text sits in the collapsed **Cubit description** card. The edit itself also looks like any other Work Item field, and nothing visible says that it has not left your computer.

**Option** — Show a small draft bar as soon as something differs. Name the destination and the changed fields, and say plainly which description agents will use. The bar takes one line, but only while there is a draft.

**Related decision** — Default to Keep draft on close. Show unpublished edits on return and require explicit Upload. See [NAV-14](navigation.md#nav-14-leaving-a-draft).

**Your decision** — Approved TASK-12a to TASK-12j.

### TASK-12 recommendations for review

- **TASK-12a · Keep** — Typing or leaving a field never uploads. Cubit sends only the fields you changed and leaves a colleague's changes to other fields alone. Drafts follow [NAV-14](navigation.md#nav-14-leaving-a-draft).
- **TASK-12b · Change** — When something differs, show "Draft for ClickUp · Title, Due date" with the text buttons **Upload to ClickUp**, **View changes** and **Discard**. For Issues use **Upload to GitHub**. Remove the separate upload and discard icons, which look like ordinary tools.
- **TASK-12c · Explain** — **View changes** lists old and new values, the task, its List or repository, the account and "Visible to everyone with access to App backlog". Show people by name. **Upload to ClickUp** needs no second confirmation.
- **TASK-12d · Explain** — When the shared and accepted descriptions differ, show under the editor: "Agents use the description accepted in Cubit, not this text." Add **Compare**, which opens the choices in [TASK-19](#task-19-scope-drift).
- **TASK-12e · Protect** — If planning starts while the item has a draft or a description that was not adopted, say so in the start dialog: "Your ClickUp draft is not included." Offer **Review description** and **Start anyway**.
- **TASK-12f · Keep** — Lock the ClickUp status while a progress mapping controls the current stage. Show the reason as text under the field, not only on hover, with **Open mapping**. Mapping rules stay in [TASK-05](#task-05-map-progress).
- **TASK-12g · Explain** — When someone sets an Issue to Closed, show "This closes #17 on GitHub. The Work Item stays in Planning." A closed Issue or a finished ClickUp status never completes Cubit work.
- **TASK-12h · Recover** — If statuses or people cannot be loaded, disable only those fields and show **Try again** next to them. Title, description, priority, date and labels stay editable.
- **TASK-12i · Change** — In a narrow pane, place status, assignees, priority and due date one per row instead of squeezing two together. Give each field a visible label, as Issue labels already have.
- **TASK-12j · Verify** — Every field, the draft bar and **View changes** work with the keyboard. After an upload, focus stays where it was and "Uploaded to ClickUp" is announced once.

**Application work** — TASK-12e needs the start dialog to know about drafts and descriptions that were not adopted. Shared drafts between views belong to [NAV-12](navigation.md#nav-12-two-views-of-one-record).

**Still to verify** — How the fields behave in a narrow pane.

### TASK-12 examples to verify

1. Change the title and due date of `CU-86a1` and leave the field. Verify the bar names both fields and ClickUp is unchanged. Upload and verify that only those two fields changed and the bar disappeared.
2. Add a sentence to the description, upload it and choose **Start planning**. Verify the dialog says which description will be used before any agent starts.
3. Edit the title in one window while the same item is open in another. Verify both show the same draft, and one upload clears it in both.
4. Close Issue #17 from Cubit. Verify GitHub shows it closed and the Work Item keeps its board column.

## TASK-13 Conflicts and pending edits

**Today** — Before an upload, Cubit compares each field you changed with the current task. If someone else changed the same field, nothing is sent. Changes to other fields do not block you. The edit is saved in the Work Item and shown as **Approved edit: conflict** with the time, the reason and your values. **Retry approved edit** is disabled for a conflict. You can only choose **Discard approved edit**, refresh and edit again. If the tracker was unreachable or a limit was reached, the state is **pending**. Other errors are **failed**. Both can be retried. There is no side-by-side view of the original, your version and the latest one. A warning icon near the controls says that the content changed. Assignees appear as numbers instead of names. Failed automatic stage updates use the same card. · [Trace](evidence/taskSources.md#pendingchangestsx)

**What Retry and Discard do** — Retry reads the task again and sends only what is still missing, so it does not repeat a part that arrived. It never runs by itself. A waiting edit survives a restart and stops later automatic status or label updates for this item. Discard acts at once without a question. In the tab where you typed, the text stays as a draft. For a stage update, discarding also means that Cubit will not send that update again unless the stage or mapping changes. [Pending edit](../../src/renderer/src/integrations/taskSources/PendingChanges.tsx) · [Comparison](../../src/main/integrations/taskSources/taskChanges.ts) · [Saving and retry](../../src/main/integrations/taskSources/TaskSourceService.ts)

**Possible problem** — You rewrite the description while a colleague changes the same text in ClickUp. The upload fails. Now you see your draft, a second block called "Approved edit: conflict" and a warning that tells you to discard. The offered way out is to discard the approved edit, refresh and write again, so your text survives only if you copy it first. If your colleague had changed only the priority, the same warning would appear although the upload would work.

**Option** — Keep one draft and one place to solve a conflict. Compare your text with the current one per field and let you keep, replace or combine. This is more interface than a warning, but nothing has to be thrown away to continue.

**Related Inbox decision** — Route actionable synchronization conflicts to [Inbox](navigation.md#nav-08-inbox-and-account) and clear them when the source reports resolution.

**Related decision** — Share the pending local edit across Cubit views. Compare competing external changes before upload and preserve the draft on cancellation. See [NAV-12](navigation.md#nav-12-two-views-of-one-record).

**Your decision** — Approved TASK-13a to TASK-13j.

### TASK-13 recommendations for review

- **TASK-13a · Keep** — Compare field by field against the version you started from. Changes to different fields do not block each other. An edit that could not be sent survives a restart and is never sent again without your action.
- **TASK-13b · Change** — Show one draft instead of a draft plus an "Approved edit". After a failure the draft bar says **Not uploaded: ClickUp could not be reached** with **Upload again**. Do not lock the other fields while it waits.
- **TASK-13c · Change** — Warn only when the same field changed on both sides: "Description also changed in ClickUp." For other fields say "Priority changed in ClickUp. Your title edit is not affected." Never ask to discard a draft that can be uploaded.
- **TASK-13d · Add** — Offer **Compare versions** with the original text, yours and the one in ClickUp now. For each field choose **Keep mine** or **Use ClickUp's**. For the description also offer **Combine** in an editor. Cancel keeps the draft. This applies [NAV-12](navigation.md#nav-12-two-views-of-one-record).
- **TASK-13e · Protect** — Read the task again right before writing the chosen result. If the same field changed once more, reopen the comparison with your text intact. Replace today's note about an "atomic edit precondition" with "Cubit checks again before uploading."
- **TASK-13f · Recover** — **Upload again** reads first and skips fields that already arrived. The result says what happened: "Title was already updated. Due date uploaded."
- **TASK-13g · Change** — If ClickUp accepted the text but returned it with other formatting, do not call it a conflict. Say "ClickUp changed the formatting" with **View difference** and **Accept**.
- **TASK-13h · Protect** — Before discarding a changed description, offer **Copy my text**. Afterwards offer the temporary **Undo** from [NAV-14](navigation.md#nav-14-leaving-a-draft).
- **TASK-13i · Distinguish** — Show a failed progress update as "Progress update not sent: status Complete" with **Try again** and **Skip this update**. Keep it apart from your own edit, so neither blocks the other. Update rules stay in [TASK-05](#task-05-map-progress).
- **TASK-13j · Add** — Put one entry per Work Item in [Inbox](navigation.md#nav-08-inbox-and-account). It opens the comparison directly and disappears after a successful upload or an explicit discard.

**Application work** — TASK-13b and TASK-13d need a draft that can be moved to the latest version field by field. TASK-13i needs progress updates saved apart from user edits.

**Still to verify** — Whether ClickUp returns saved text with other formatting. If not, TASK-13g is unnecessary.

### TASK-13 examples to verify

1. Change the title while a colleague changes the priority. Upload. Verify both changes exist in ClickUp and no conflict appeared.
2. Edit the same paragraph on both sides. Upload, choose **Combine** and confirm. Verify the combined text in ClickUp, no leftover draft and an empty Inbox entry.
3. Lose the connection after ClickUp received the change. Restart and choose **Upload again**. Verify Cubit reports that the field was already updated and sends no second write.
4. Resolve the conflict in one window while the comparison is open in another. Verify the second window shows the result and cannot upload the old text.

## TASK-14 Assignment and routing

**Today** — When a refresh or a check before agent work finds a problem, the Work Item shows a notice. The same notice appears under **ClickUp notices** or **GitHub Issues notices** in the corner of the window. If you are no longer an assignee, you can choose **Keep working**, **Refresh task** or **Stop and archive locally**. For a deleted or inaccessible task, **Keep working** is disabled. If a ClickUp task moved to another List or several Projects use its Lists, you only see **Destination Project** and **Choose Project**. A Work Item with any progress cannot change Project. Issues are never moved between Projects. A transferred Issue is shown as unavailable. Until you decide, Cubit blocks agents, uploads and automatic updates for this item. · [Trace](../../src/renderer/src/integrations/clickup/ClickUpWorkItem.tsx)

**What the choices do** — **Keep working** accepts the current assignees. If they change again, the question returns. **Stop and archive locally** does not stop an agent. It refuses while one is running. Afterwards it hides the item from the board and changes nothing in the tracker. The notices panel is the only place with **Restore locally**, so its counter includes every archived item. Restoring needs a successful check of the task. [Notices](../../src/renderer/src/integrations/taskSources/TaskSourceNotices.tsx) · [Detection](../../src/main/integrations/taskSources/reconcileTask.ts) · [Decisions](../../src/main/integrations/taskSources/TaskSourceService.ts)

**Possible problem** — A colleague moves `CU-86a1` from "App backlog" to "Design backlog". After an item refresh, Cubit asks for a "Destination Project" but lists only the Project the task came from. You choose it, the warning disappears and the next refresh brings it back. An Issue that was never yours can say "no longer assigned to you" when someone else takes it, and that also blocks the next Run.

**Option** — Say what was observed and offer only actions that solve it. Follow harmless moves automatically and stop only when a decision is needed. A started Work Item still never changes Project by itself.

**Your decision** — Approved TASK-14a to TASK-14k. If the task of started work leaves the Project, keep the link and pause updates after the user confirms.

### TASK-14 recommendations for review

- **TASK-14a · Keep** — A remote change never deletes the Work Item, stops an agent or moves started work to another Project. Archiving is refused while an agent is active.
- **TASK-14b · Change** — Use one message per situation: **No longer assigned to you**, **Access denied**, **Task not found**, **Moved to "Design backlog"** or **Its Lists belong to two Projects**. Show only the actions that fit. Temporary read failures stay in [TASK-11](#task-11-freshness-and-limits).
- **TASK-14c · Change** — Show **No longer assigned to you** only if you were assigned before. If the task was never yours, or you reassigned it yourself in Cubit, the new assignee is only an updated value and does not block Runs.
- **TASK-14d · Explain** — When you lose the assignment, offer **Keep working**, **Archive in Cubit** and **Unlink**. Say "New Runs wait for your choice. The link and progress updates continue if you keep working." Read the task again before applying **Keep working**.
- **TASK-14e · Change** — If the task moved to another List of the same Project, follow it without a question. Use the progress mapping of the new List and add "Moved to Bugs" to the timeline.
- **TASK-14f · Change** — If it moved to a List of another Project and work has not started, offer **Move to "Cubit"**. If work has started, offer **Keep in Daily Briefing** with "Progress updates are paused", or **Unlink**. Never show a Project choice that cannot succeed.
- **TASK-14g · Recover** — If it moved to a List that no Project uses, offer **Connect "Design backlog"**, which opens [TASK-02](#task-02-connect-lists), **Keep in Daily Briefing** with paused updates, or **Unlink**. A saved choice stays quiet until the task moves again.
- **TASK-14h · Change** — For a transferred Issue say "#17 was moved out of `owner/repo`", with **Open on GitHub** and **Unlink**. Never attach the Work Item to the new Issue by itself. Today the lasting notice says it may be deleted.
- **TASK-14i · Change** — Rename **Stop and archive locally** to **Archive in Cubit**, because it does not stop anything. While an agent works, disable it with "Stop the agent first" and **Open conversation**.
- **TASK-14j · Add** — Show archived linked items under **Archived** on the board, with **Restore**. Restoring works even if the external task was deleted, and offers **Unlink**. Do not count them as notices. Today an archived Work Item whose task was deleted can no longer be opened or restored.
- **TASK-14k · Change** — Replace the two floating notices buttons with entries in [Inbox](navigation.md#nav-08-inbox-and-account). Each entry names the Project and opens the Work Item. Today a notice shows neither.

**Application work** — TASK-14c needs to remember whether the user was assigned. TASK-14e to TASK-14g need the current List of the task and a paused link, which Cubit refuses today. TASK-14j needs archived Work Items on the board.

**Still to verify** — Whether the "moved" notice returns after every refresh, as the source suggests.

### TASK-14 examples to verify

1. Move `CU-86a1` from "App backlog" to "Bugs", both connected to Daily Briefing. Verify the item stays, uses the mapping of "Bugs" and shows no warning.
2. Move it to a List of Project "Cubit" while the Work Item has a branch. Choose **Keep in Daily Briefing** and refresh twice. Verify the warning does not return and no status is sent.
3. Link unassigned Issue #17, then let a colleague take it. Verify the new assignee is shown and planning can start.
4. Archive an item, restart and restore it from the board. Verify its Runs and link are intact and no notice was counted meanwhile.

## TASK-15 Unlink

**Today** — **Unlink ClickUp task** or **Unlink GitHub Issue** opens a short question. It says that local work is preserved and that the remote task stays in its tracker. It does not name the task or list what changes. After **Confirm unlink** the Work Item becomes local again. It keeps the last title from the tracker, the accepted Cubit description, its Runs and its timeline. Automatic updates and task checks stop. Nothing is sent to ClickUp or GitHub, so this also works offline. The icon is disabled while you have an unsent draft, but no reason is shown. An edit that is already waiting as **Approved edit** does not stop unlinking. It moves to the old link's history and can no longer be sent. · [Trace](evidence/taskSources.md#unlinktasktsx)

**Linking again** — The Work Item then shows a **Previously linked** line with numeric IDs, but no link to the task. You can enter the ClickUp task ID or choose the Issue again. If Cubit had published this Work Item, that tracker accepts only the same task. You cannot publish it there a second time. An open pull request keeps its text, so `Closes` with the Issue address can still close the Issue on GitHub after a merge. [Dialog](../../src/renderer/src/integrations/taskSources/UnlinkTask.tsx) · [Unlink and link rules](../../src/main/integrations/taskSources/TaskSourcePublication.ts) · [History line](../../src/renderer/src/integrations/taskSources/PublicationControls.tsx)

**Possible problem** — You unlink the Work Item from `CU-86a1` to publish it again somewhere else. The dialog says the remote task remains, but not which description you keep or that an edit is still waiting. If Cubit had created that task, publishing it again from the Project appears to succeed and creates nothing. Only the same old task can be linked again, and nothing explains why.

**Option** — Keep unlinking as a small local action with an exact summary, and leave a clear way back. A task that Cubit created is treated like any other afterwards. The cost is that a deliberate second publication can leave two similar tasks.

**Your decision** — Approved TASK-15a to TASK-15i.

### TASK-15 recommendations for review

- **TASK-15a · Keep** — Unlinking changes only Cubit. The Work Item, its Runs, its accepted description and the record of the old link stay. The external task is not edited, closed or deleted. The action keeps its confirmation.
- **TASK-15b · Explain** — Title the dialog **Unlink CU-86a1?** and list "Stays in ClickUp: the task and its comments", "Stays in Cubit: Work Item, Runs and accepted description" and "Stops: progress updates, pull request comments and refresh". Label the button **Unlink**.
- **TASK-15c · Explain** — If the ClickUp description differs from the accepted one, add "The Work Item keeps the accepted description." Offer **Compare** and **Copy ClickUp text**. The title keeps its latest shared value.
- **TASK-15d · Protect** — Name an edit that was not uploaded: "Your change to Due date was not sent and will be dropped." Use **Unlink and discard edit**. If an open draft blocks the action, explain it on the disabled button.
- **TASK-15e · Explain** — If pull request #42 still says "Closes #17", warn that merging it can close the Issue even after unlinking. Offer **Open pull request**. Do not change its text automatically.
- **TASK-15f · Keep** — Allow unlinking while an agent works. State "The agent keeps its current instructions."
- **TASK-15g · Change** — Afterwards show "Previously linked to CU-86a1 in App backlog" with **Open in ClickUp** and **Link again**. **Link again** opens the preview from [TASK-09](#task-09-import-versus-link). Today the line shows internal account and List numbers.
- **TASK-15h · Change** — After unlinking, allow linking any task or publishing a new one, also when Cubit created the old task. First show "CU-86a1 still exists in ClickUp" with **Link again** as the primary choice and **Publish as new** as the second.
- **TASK-15i · Verify** — After unlinking, move focus to the "Previously linked" line and announce the result once. A second window closes its dialog and shows the local Work Item.

**Application work** — TASK-15h needs the publication record to end when the item is unlinked.

**Still to verify** — Whether "Closes #17" in an open pull request still closes the Issue after unlinking.

### TASK-15 examples to verify

1. Unlink with a clean draft. Verify `CU-86a1` is unchanged, the accepted description and Runs remain, and **Link again** restores the link after a preview.
2. Let an upload of the due date fail, then unlink. Verify the dialog names the edit, Cancel keeps it and confirming never sends it.
3. Publish an item from Cubit, unlink it and choose **Publish as new**. Verify one new task, both links in the history and no silent success.
4. Unlink in one window while the other shows the editor. Verify no upload is possible from the second window.

## TASK-16 Publish local work

**Today** — You can publish several local Work Items from Project settings, one from its own page, or an Idea batch to ClickUp. Choose a List or repository and, for ClickUp, an optional parent task in the same List. **Preview publication** shows the title and exact text for every item. It contains the scope, accepted decisions, a revision code and a line starting with **Cubit publication:** that stays visible in the task. The destination is named, but your account appears only as a number. The preview says that assignees and watchers may be notified. **Publish reviewed tasks** creates and links the tasks one after another. ClickUp allows 100,000 characters and GitHub Issues 65,000. Longer text is refused, never cut. One invalid item blocks the whole preview without being named. · [Trace](evidence/taskSources.md#projectpublicationtsx)

**When one item fails** — Cubit continues with the next one. Successful tasks stay linked. The failed item is marked **uncertain**, even if the tracker clearly refused it or the request was never sent. The dialog closes the preview without saying so. You see the result under **Published work items** in Project settings or in the Work Item. Cubit does not create that item again, and its title and description stay locked until you reconcile it. For ClickUp, publishing also tries to link blockers in the whole Project. [Form and preview](../../src/renderer/src/integrations/taskSources/PublicationControls.tsx) · [Project list](../../src/renderer/src/integrations/taskSources/ProjectPublication.tsx) · [Publishing](../../src/main/integrations/taskSources/TaskSourcePublication.ts) · [Outgoing text](../../src/main/integrations/taskSources/publicationDescription.ts)

**Possible problem** — You publish six Work Items to "App backlog". Four are created, then the connection fails. The preview closes as if all went well and returns to the form without a result. The two others are marked "uncertain" behind the dialog, even though they were never sent. If one item had been too long, the preview would have failed for all six without naming it.

**Option** — Keep the reviewed batch and end it with a result per item. Stop sending when the service cannot be reached, so unsent items can simply be published later.

**Your decision** — Approved TASK-16a to TASK-16j.

### TASK-16 recommendations for review

- **TASK-16a · Keep** — Publishing is optional and always starts from a preview. Cubit checks again on confirmation and refuses content that changed. Content that is too long is refused, never cut. No agent starts.
- **TASK-16b · Change** — In a local Work Item show one **Publish or link** section with only the services connected to this Project. If none is connected, show nothing here. Today two "Connect the original account" messages appear even if you never use a tracker.
- **TASK-16c · Change** — Head the preview with "Create 3 tasks in ClickUp · App backlog", the account name and who can see them. For an Issue say **Public repository** or **Private repository**. Show names instead of account and List numbers.
- **TASK-16d · Change** — Send only scope and decisions that exist. Leave out "No separate accepted decisions recorded" and the long revision codes. Keep one short line, **Cubit publication**, so [TASK-17](#task-17-unknown-publication-outcome) can find the task. Show it in the preview.
- **TASK-16e · Validate** — Check each item separately. Show a reason beside the row, such as "71,240 of 65,000 characters" or "Already linked to #17", with **Open**. Valid items can still be published.
- **TASK-16f · Protect** — If the service is offline, refuses access or reaches a limit, stop the batch. Mark the rest **Not sent**. They stay ordinary local items without any uncertain state.
- **TASK-16g · Report** — Keep the dialog open with one row per item: **Created** with a link, **Not sent** with the reason, or **Check needed**. The button says **Publish 3 tasks** before and **Done** after. Do not use color alone.
- **TASK-16h · Recover** — **Publish remaining 2** includes only unsent rows and opens a fresh preview. Rows marked **Check needed** go to [TASK-17](#task-17-unknown-publication-outcome). Created rows are never sent again.
- **TASK-16i · Change** — Let **Parent task** accept a ClickUp link or ID, and show the found title before the preview. Keep it when returning from the preview. Do not show the field for GitHub Issues.
- **TASK-16j · Explain** — Before confirming, say "The title will follow ClickUp. The accepted description stays in Cubit. The task will have no assignee." Remove the general warning that assignees may be notified, since a new task has none.

**Application work** — TASK-16e needs a result per item in the preview. TASK-16f needs a **Not sent** outcome and must stop at the first connection or limit error. TASK-16c needs the repository visibility.

### TASK-16 examples to verify

1. Publish three items to "App backlog". Verify three tasks, three links in the result and the same links after a restart.
2. Select six items and lose the connection after the fourth. Verify four are **Created**, at most one is **Check needed**, the rest are **Not sent**, and **Publish remaining** creates no duplicates.
3. Include one item above the size limit. Verify its row names the size and the other items can be published.
4. Edit a Work Item in another window after the preview. Verify that item is refused with "Changed since the preview" and nothing was sent for it.

## TASK-17 Unknown publication outcome

**Today** — If Cubit gets no usable answer while creating a task, it marks the item **uncertain** and does not create it again. **Reconcile publication** searches the chosen List or repository for the line **Cubit publication:** with this Work Item's ID. The search includes closed Issues and closed or archived ClickUp tasks. If exactly one task matches, Cubit links it immediately without showing it first. With no match or several, it tells you how many it found. You can then create the task by hand from the text shown and enter its ID under **Verified remote task ID for manual reconciliation**. For GitHub this field needs the repository number and Issue number, for example `123456_17`. The screen does not explain this, and a plain number or address is rejected.

**What a manual ID must match** — The task must be in the same List or repository, must not be linked to another Work Item and must contain the exact **Cubit publication:** line. Without that line Cubit refuses it, even if you checked the task yourself. The state survives a restart. Until it is resolved you cannot change the title or description or use the other tracker for this item. There is no action to create the task again, not even when nothing was sent. [Reconcile controls](../../src/renderer/src/integrations/taskSources/PublicationControls.tsx) · [Matching](../../src/main/integrations/taskSources/TaskSourcePublication.ts) · [ClickUp search](../../src/main/integrations/clickup/ClickUpClient.ts) · [Issue search](../../src/main/integrations/github/GitHubIssuesClient.ts)

**Possible problem** — Creating a task for "Detect first launch of the day" times out. You choose **Reconcile publication** and Cubit finds nothing, because the task was never created. From here Cubit offers no way to create it. You must create the task by hand with the shown text, including its last line, and type its ID. For GitHub that is an internal number, not #17. Until then the Work Item cannot be edited or published anywhere else.

**Option** — Check first, then allow a deliberate new create when nothing is found. A small risk of a duplicate remains if someone removed the Cubit line, and the confirmation says so.

**Your decision** — Approved TASK-17a to TASK-17i. After a complete check without a match, the user may create the task again.

### TASK-17 recommendations for review

- **TASK-17a · Keep** — Save the attempt before sending and never create again automatically, also after a restart. If exactly one task carries the Cubit line, link it. Check before any new create, as in [FLOW-08](journeys.md#flow-08-recover-from-a-partial-remote-write).
- **TASK-17b · Distinguish** — Use this state only when the task may exist, such as after a timeout, a server error or an unreadable answer. If the request was never sent or was clearly refused, use **Not sent** from [TASK-16](#task-16-publish-local-work).
- **TASK-17c · Change** — Replace "uncertain" with "**Check needed.** ClickUp did not confirm that the task was created." The main button is **Find created task**. Do not show **Retry** here.
- **TASK-17d · Report** — If several tasks match, list title, status, creation time and a link for each, with **Link this one**. Leave the others alone and say so. Today only the number of matches is shown.
- **TASK-17e · Recover** — If a complete check finds nothing, say "No matching task in App backlog. Checked at 09:41, including closed and archived tasks." Then enable **Create task**. Its confirmation says "If someone removed the Cubit line, this can create a duplicate."
- **TASK-17f · Change** — **Link another task** accepts a link, `CU-86a1` or `#17`. If the task lacks the Cubit line, show both texts side by side and allow **Link anyway**. Today it is refused.
- **TASK-17g · Add** — Offer **Keep local only**. It ends the attempt, unlocks editing and allows publishing elsewhere. Warn that a task may still exist, and keep the attempt in the timeline.
- **TASK-17h · Protect** — A check that stops at a request limit is unfinished, not empty. Say "Checked 3,200 tasks. Continues at 09:43." and resume there. Do not enable **Create task** until the check is complete.
- **TASK-17i · Add** — Show one [Inbox](navigation.md#nav-08-inbox-and-account) entry per Work Item until it is linked, created or kept local. All windows show the same state, and only one check runs at a time.

**Application work** — TASK-17b needs to know whether a request left the computer and whether it was clearly refused. TASK-17h needs a search that can continue. TASK-17f must accept links and Issue numbers in the main process.

**Still to verify** — Whether ClickUp returns the Cubit line unchanged directly after a task was created.

### TASK-17 examples to verify

1. Let ClickUp create the task but lose the answer. Restart and choose **Find created task**. Verify the existing task is linked and only one exists.
2. Lose the request before it reaches ClickUp. Verify the check finds nothing, **Create task** appears, and confirming creates and links one task.
3. Enter `#17` for an Issue without the Cubit line. Verify both texts are shown and **Link anyway** links that Issue.
4. Choose **Create task** in two windows. Verify one task and the same linked result in both.

## TASK-18 Idea batches and dependencies

**Today** — An Idea whose latest breakdown created Work Items shows a ClickUp section if its Project is connected. It says how many items are linked, for example **2 of 5 Work Items from this batch are linked to ClickUp**. **Publish batch to ClickUp** opens the normal publishing dialog with the remaining items selected. After creating the tasks, Cubit also adds the blocker links between them. **Link missing blockers** repeats that step for links that are missing or failed. Both actions cover all linked tasks in the Project, not only this batch. The state of each link is not shown in the Idea. You find it in a Work Item under **ClickUp delivery**, in the **Blocked by** list. GitHub Issues have no batch action in an Idea and no blocker links. · [Trace](evidence/clickup.md#ideaclickuptsx)

**When links are incomplete** — The tasks stay published if linking fails. The Idea does not say that a link failed or that a task is **uncertain**. The Work Item shows **waiting for the blocker to be published**, **not linked yet**, **linked** or the error. Existing links are read first, so repeating does not add them twice. Links do not control the work order in Cubit. That depends on accepted prerequisite code. [Idea section](../../src/renderer/src/integrations/clickup/IdeaClickUp.tsx) · [Blocker states](../../src/renderer/src/integrations/clickup/ClickUpDeliveryEvidence.tsx) · [Linking](../../src/main/integrations/clickup/ClickUpDelivery.ts)

**Possible problem** — An Idea has five Work Items, and three of them depend on others. You publish the batch to ClickUp. The Idea says "5 of 5 linked", but two blocker links failed and nothing on this page shows it. A colleague opens ClickUp and starts with the wrong task. The number can also be wrong, because an item linked to GitHub Issues counts as linked to ClickUp.

**Option** — Report tasks and blocker links as two results on the Idea and let each be repaired separately. The page gets a short list instead of one sentence.

**Your decision** — Approved TASK-18a to TASK-18i. Ideas can publish batches to GitHub Issues too, without blocker links. TASK-18j is deferred.

### TASK-18 recommendations for review

- **TASK-18a · Keep** — Local Work Items come first and publishing them is a separate choice, as in [IDEA-13](ideas.md#idea-13-approve-and-materialize). A failed publication or link never changes local work, and publishing starts no agent.
- **TASK-18b · Change** — Count exactly: "3 in ClickUp · 1 needs checking · 1 not published". Items linked to GitHub Issues or deleted in Cubit are listed separately and never counted as ClickUp tasks.
- **TASK-18c · Explain** — In the batch preview list the links that will be added: "Show daily summary is blocked by Detect first launch of the day". Cubit adds them right after creating the tasks, but the preview does not mention it today.
- **TASK-18d · Report** — After publishing show two lines on the Idea: "Tasks: 5 of 5 created" and "Blocker links: 1 of 3 added". Expand to see the reason for each link. Task results follow [TASK-16](#task-16-publish-local-work).
- **TASK-18e · Recover** — **Retry 2 blocker links** handles only the failed links of this batch. It reads ClickUp first and skips existing ones. Today **Link missing blockers** works on the whole Project, even from one Idea or Work Item.
- **TASK-18f · Explain** — Name the real reason for a missing link: "Waiting for Detect first launch of the day to be published" with **Publish it**, or "Blocker is in GitHub Issues, so it cannot be linked in ClickUp". Today it says "Unpublished Work Item".
- **TASK-18g · Keep** — State that blocker links in ClickUp are information for people. Cubit decides whether work can start from accepted code, as in [RUN-04](execution.md#run-04-workspace-and-dependencies).
- **TASK-18h · Change** — When a blocker is removed from the accepted work, show "ClickUp still lists this blocker" with **Remove in ClickUp**. Never remove it automatically.
- **TASK-18i · Add** — Offer the same batch publication for GitHub Issues, with the same preview and results. Say "Blockers are not added to Issues." Today an Idea can publish its batch only to ClickUp.
- **TASK-18j · Defer** — Blocker links between GitHub Issues, and comparing ClickUp blockers that people added there by hand.

**Application work** — TASK-18e needs linking limited to the chosen Work Items. TASK-18h needs a way to remove a blocker in ClickUp. TASK-18i can reuse the publication dialog.

### TASK-18 examples to verify

1. Publish five items with three dependencies. Verify five tasks and three links in ClickUp, two result lines on the Idea and no agent started.
2. Let two links fail and choose **Retry 2 blocker links**. Verify only those are sent, no task is created again and another Idea in the Project is untouched.
3. Link one of the five to Issue #17 before publishing. Verify the Idea shows four for ClickUp and names the one in GitHub Issues.
4. Close Cubit after the tasks are created but before the links are finished. Verify the Idea reports the missing links after a restart.

## TASK-19 Scope drift

**Today** — If the description of a linked task changes, Cubit keeps the accepted text for agents. The changed text appears in the Work Item under **Cubit description** as **Changed ClickUp description · not adopted**. The section is titled the same with or without a change. For ClickUp you can choose **Create follow-up Work Item**, or **Attach to Idea for specification review** if the item came from an Idea. **Restore previous description in ClickUp** writes to the task at once, without a preview. **Dismiss change** only closes the notice in Cubit. Attached text appears in the Idea under **ClickUp scope proposals**, where **Mark addressed** removes it. For a GitHub Issue the changed text is shown, but there are no actions, so the notice stays. · [Trace](evidence/clickup.md#clickupscopeactionstsx)

**What each choice changes** — Only Restore changes ClickUp. It stops if someone edited the description again after the last refresh. A follow-up is a local draft with the whole changed description. It is not linked to the task. Attaching does not change the specification by itself. None of the choices changes a running agent or accepted scope, and the decision is not recorded in this Work Item's timeline. A description that you uploaded from Cubit is reported in the same way. [Actions](../../src/renderer/src/integrations/clickup/ClickUpScopeActions.tsx) · [Change notice](../../src/renderer/src/integrations/taskSources/PendingChanges.tsx) · [Resolution](../../src/main/integrations/clickup/ClickUpDelivery.ts) · [Idea proposals](../../src/renderer/src/integrations/clickup/IdeaClickUp.tsx)

**Possible problem** — A colleague adds "Also show a weekly summary" to `CU-86a1` before you start. Cubit notices it and correctly keeps your accepted text. But the notice sits inside a collapsed card, and you cannot take the new text into this Work Item. You can only create a second one, restore the old text in ClickUp or dismiss the change. For a GitHub Issue there is a notice and no action at all. Your own uploaded description is reported in the same way, as if someone else had changed it.

**Option** — Show what differs and offer one choice per intention: use it, plan it separately, or keep what was accepted. Accepted text still never changes without your decision.

**Your decision** — Approved TASK-19a to TASK-19j. Work that has not started may take over the changed description after a preview. TASK-19k is deferred.

### TASK-19 recommendations for review

- **TASK-19a · Keep** — A changed remote description never changes the accepted scope or a working agent. If it changes again while you decide, Cubit refuses the old choice and shows the new version.
- **TASK-19b · Change** — Show **Description changed in ClickUp** directly on the Work Item, with a marker on its card. **Review change** shows the accepted text beside the current one with differences marked. In a narrow pane place them one above the other.
- **TASK-19c · Add** — For work that has not started and does not come from an Idea, offer **Use this description**. Preview it, replace the accepted text and mark an existing plan for replanning. Use the same rule for what counts as started as [IDEA-14](ideas.md#idea-14-change-accepted-scope).
- **TASK-19d · Change** — For started work offer **Create follow-up**. Open it for editing before saving, mark the added parts and link both items. Today it copies the whole description into a new Backlog item and does not say where it went.
- **TASK-19e · Change** — For work from an Idea, rename the action to **Send to Idea for review**. Confirm with **Open Idea**. The Work Item does not change until the Specification is reviewed.
- **TASK-19f · Change** — Rename restore to **Put back previous text in ClickUp**. Show the exact text, the task and who can see it. This is the previous ClickUp text, which can differ from the accepted one. Conflicts follow [TASK-13](#task-13-conflicts-and-pending-edits).
- **TASK-19g · Change** — Rename **Dismiss change** to **Keep accepted scope**. Explain "ClickUp keeps the new text. Cubit asks again only if it changes." Keep the difference available from the description.
- **TASK-19h · Distinguish** — When you uploaded the change from Cubit, say "You changed the shared description" instead of raising a warning. Offer the same choices, starting with **Use this description** where it is allowed.
- **TASK-19i · Change** — Offer the same choices for GitHub Issues. Today the notice on an Issue stays until someone restores the old text on GitHub.
- **TASK-19j · Record** — Add the choice, both versions and the time to the timeline. Today restoring or dismissing leaves no trace.
- **TASK-19k · Defer** — If only formatting changed, say "Formatting changed" without a marker on the card.

**Application work** — TASK-19c needs a new action that replaces the accepted text of work that has not started. TASK-19i needs the existing ClickUp choices moved to the part both services share. [CONTEXT.md](../../CONTEXT.md) should say that agents use the accepted description, not the one in the tracker.

**Still to verify** — Whether formatting changes alone cause notices, as in TASK-13.

### TASK-19 examples to verify

1. Change `CU-86a1` before planning and choose **Use this description**. Verify the preview, the new accepted text, a timeline entry, and that the next plan uses it.
2. Change it while an agent implements. Verify the agent continues with its input and **Create follow-up** makes one linked item.
3. Change Issue #17 and choose **Keep accepted scope**. Verify GitHub keeps its text, the notice goes away and returns only after another change.
4. Open the review in two windows and change ClickUp again. Verify the older choice is refused and both show the latest text.

## TASK-20 Delivery evidence

**Today** — A Work Item linked to ClickUp has a **ClickUp delivery** section. **Preview delivery evidence** prepares a comment with the accepted commit, its first message line, check results and the pull request address. It works only after an implementation was accepted, but the button is active before that and then shows an error. Under **Business status update** you can also choose a new task status or leave **Keep current status**. **Post delivery evidence** first checks that nothing changed since the preview, then posts the comment and sets the status. Below, you see earlier posts as a technical code with **posted** or **uncertain**. The section does not say who may be notified. GitHub Issues have no such section. A merge never posts this evidence. · [Trace](evidence/clickup.md#clickupdeliveryevidencetsx)

**When the result is unclear** — After a lost connection the post is marked **uncertain**. Posting the same preview again first looks for it among the comments and does not add it twice. With another status, check result or pull request, the text differs and becomes a second comment. The status is set only after the comment. If the current stage has a status mapping, ClickUp gets the comment but Cubit refuses the status change. [Delivery section](../../src/renderer/src/integrations/clickup/ClickUpDeliveryEvidence.tsx) · [Evidence and posting](../../src/main/integrations/clickup/ClickUpDelivery.ts) · [Comment check](../../src/main/integrations/clickup/ClickUpClient.ts)

**Possible problem** — You choose the status "Complete" and post the evidence to `CU-86a1`. The comment appears in ClickUp and says "Business status: Complete". Then Cubit refuses the status, because a progress mapping controls it. The dialog stays open with an error, as if nothing had been posted, and the refused status blocks later uploads and progress updates. The history shows only an internal code and "posted".

**Option** — Treat the comment and the status as two results and offer the status only when it can work. Keep one readable list of what was sent for this delivery.

**Your decision** — Approved TASK-20a to TASK-20i. TASK-20j is deferred.

### TASK-20 recommendations for review

- **TASK-20a · Keep** — Posting stays manual, starts from a preview and never merges, accepts or closes work. Cubit looks for the same comment before sending, so an uncertain attempt is not posted twice. This follows [GH-14](github.md#gh-14-downstream-completion).
- **TASK-20b · Change** — Disable **Preview evidence** until an implementation is accepted, with the reason "Accept the implementation first". Today the button is active and the reason appears only after pressing it.
- **TASK-20c · Explain** — Above the preview name the task, List, account and "Comment visible to everyone who can open this task". Show which commit the check results belong to. If there is no pull request, say so.
- **TASK-20d · Change** — If a progress mapping controls the status, hide the selector and show "Status is set by your progress mapping". Otherwise label it **Also set status to**, with **Keep current status** as the default.
- **TASK-20e · Protect** — Show two results: "Comment posted at 14:32" and "Status not updated: reason", each with its own **Try again**. Leave the status out of the comment text, so the comment never claims something that failed.
- **TASK-20f · Change** — Replace the internal codes with "Evidence posted 14:32 · `a1b2c3d` · #42" and **Open in ClickUp**. Include pull request comments from [TASK-06](#task-06-pr-comment-fallback) and progress updates in the same list.
- **TASK-20g · Protect** — If this commit and pull request were already posted, say "Already posted at 14:32" and do not offer a new comment because only checks or status text changed. A new accepted commit can be posted, and the preview names the earlier one.
- **TASK-20h · Recover** — After a lost answer show **Check needed** with **Check again**. It reads the comments first and posts only if the comment is missing.
- **TASK-20i · Change** — Move the "Blocked by" list out of **ClickUp delivery** to the Work Item's dependencies. It belongs to planning order. Its rules stay in [TASK-18](#task-18-idea-batches-and-dependencies).
- **TASK-20j · Defer** — Evidence comments on GitHub Issues. The pull request text already refers to the Issue and holds the summary and checks. Do not show an empty delivery section for Issues.

**Application work** — TASK-20e needs separate results for comment and status. TASK-20f and TASK-20g need the time, commit and pull request saved with each post.

**Still to verify** — Who is notified about the comment.

### TASK-20 examples to verify

1. Accept commit `a1b2c3d`, create #42 and post evidence. Verify one comment in ClickUp, one readable history line and an unchanged lifecycle.
2. Map Review to a ClickUp status and open the evidence. Verify the status selector is replaced by the explanation and posting leaves no waiting edit.
3. Lose the answer after ClickUp saved the comment. Choose **Check again** after a restart. Verify it is found and not posted twice.
4. Post in one window and choose post in another. Verify one comment and "Already posted" in the second window.
