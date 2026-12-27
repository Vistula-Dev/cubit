# From a local branch to a merged pull request

[Flow map](README.md) · [github](evidence/github.md) · [shell](evidence/shell.md) · [conversations](evidence/conversations.md)

Read [connection and API calls](../../src/main/integrations/github/GitHubClient.ts), [branch state](../../src/main/integrations/github/GitHubBranchPublication.ts), [PR operations](../../src/main/integrations/github/GitHubPullRequests.ts) and [merging](../../src/main/integrations/github/GitHubMerging.ts). For issue tracking use [TASK-04](tasks.md).

### Review status and first questions

All 14 sections are decided. The user answered the questions below on 2026-12-27 and approved the other recommendations. Each **Your decision** line lists what was approved or deferred. The **Today** text was corrected from source at [development snapshot d4e0eda](https://github.com/Vistula-Dev/cubit/tree/d4e0eda). No one ran the app or its tests, and no one contacted GitHub. Statements about how GitHub itself reacts still need a test.

These answers affect several sections.

| Question                                                            | Approved answer                                    | Where                                                                          |
| ------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------ |
| When does Cubit push by itself?                                     | Only if a Project is set to it. Normally you click | [GH-05a and GH-05b](#gh-05-automatic-branch-publication)                       |
| What if a pull request is already open?                             | Push only after acceptance                         | [GH-05k](#gh-05-automatic-branch-publication)                                  |
| May Cubit merge at once when GitHub has nothing to wait for?        | No, offer the manual merge                         | [GH-04d](#gh-04-standing-merge-choices) and [GH-13c](#gh-13-auto-merge-per-pr) |
| Should a new pull request start as a draft?                         | Only without a successful Review                   | [GH-09i](#gh-09-create)                                                        |
| Should every manual merge be confirmed?                             | Yes                                                | [GH-12d](#gh-12-merge-method)                                                  |
| May Cubit cancel automatic merge when an unreviewed commit appears? | Yes, if Cubit turned it on                         | [GH-13e](#gh-13-auto-merge-per-pr)                                             |
| May code be pushed before Review finishes?                          | Yes. Review decides about merging, not pushing     | [GH-07k](#gh-07-publish-manually)                                              |
| Should Cubit watch Projects whose tab is closed?                    | Yes, every 5 minutes                               | [GH-11c](#gh-11-watch-for-changes)                                             |
| Should ClickUp be updated right after a merge?                      | Yes, for saved mappings after asking once          | [GH-14d](#gh-14-downstream-completion)                                         |
| May the repository change while pull requests are open?             | Yes, after listing them                            | [GH-02e](#gh-02-detect-repository)                                             |
| What if a pull request carries commits from another branch?         | Warn and offer that branch as target               | [GH-03f](#gh-03-resolve-target)                                                |

## GH-01 Sign in

**Today** — **Settings → Integrations** and the **Set up pull requests** dialog show one of three states: GitHub CLI missing, signed out, or signed in as `@login`. **Sign in to GitHub** opens a dialog with a built-in terminal that runs `gh auth login` and finishes in the browser. When the command ends, Cubit checks the account again, and the dialog closes if you are signed in. Closing it early stops the sign-in. **Check connection** and **Refresh** repeat the check but show no progress. While signed out, the same place lists the commands for your own terminal, including `gh auth setup-git` for HTTPS pushes. That hint disappears once you are signed in. The **GitHub** card in the Project editor has no account status or sign-in button. There you only see an error when branches fail to load. · [Trace](evidence/github.md#githubsignintsx)

**What the check proves** — Only that GitHub CLI can read your account. Cubit does not test Git credentials here. The sign-in belongs to GitHub CLI on this computer, and Cubit never signs you out or stores a token. The account is read again every minute while one of these places is visible, and whenever the window regains focus. [Account](../../src/renderer/src/integrations/github/GitHubAccountSettings.tsx) · [Sign-in dialog](../../src/renderer/src/integrations/github/GitHubSignIn.tsx) · [CLI calls](../../src/main/integrations/github/GitHubClient.ts)

**Possible problem** — You sign in from Settings, the dialog closes by itself and the card says **Signed in to GitHub**. An hour later the first push of "Detect first launch of the day" fails and tells you to run `gh auth setup-git`. That instruction was visible only while you were signed out. The card proves that GitHub CLI can read your account. It does not prove that Git can push.

**Option** — Keep the built-in terminal sign-in. Afterwards show account and push access as two separate results, and offer the one step that is still missing. This adds a push test that can take a few seconds.

**Your decision** — Approved GH-01a to GH-01k. GH-01l is deferred.

### GH-01 recommendations for review

- **GH-01a · Keep** — Use the account already signed in to GitHub CLI and never store a token in Cubit. Keep the built-in sign-in terminal, the browser step and the manual commands as a fallback.
- **GH-01b · Keep** — Refresh the account when the terminal finishes, when the window regains focus and every minute while Settings is open. Keep **Missing**, **Signed out** and **Could not check** as different results.
- **GH-01c · Change** — Show two lines after sign-in: **GitHub account** `@login` and **Git push access**. Push access starts as **Not tested**. Never show a green result for push access based on the account alone.
- **GH-01d · Add** — In a connected Project offer **Test push access**. It must authenticate against the push address without changing GitHub. Show **Can push to `owner/repo`** or the reason and the time of the test.
- **GH-01e · Recover** — If an HTTPS push is refused because Git has no credentials, offer **Use this account for Git**. Say "This runs `gh auth setup-git` and changes your Git settings on this computer." Run it only after confirmation, then repeat the test. For SSH, explain that keys are managed outside Cubit.
- **GH-01f · Change** — When sign-in succeeds, replace the terminal with "Signed in as `@login`" and the next step, then let the user close the dialog. Today the dialog disappears as soon as an account is found.
- **GH-01g · Recover** — If the terminal ends without an account, say "Sign-in did not finish" and offer **Try again** in the same dialog. Keep the terminal output visible. Today the user must close and reopen it.
- **GH-01h · Protect** — While sign-in runs, Escape or a click outside must not stop it silently. Ask **Stop signing in?** with **Keep signing in** and **Stop**. A failed background account check must not close the dialog either.
- **GH-01i · Explain** — If GitHub CLI is missing, keep "Install GitHub CLI, then restart Cubit". When the user chooses **Refresh** without restarting and it is still missing, repeat the restart instruction and offer **Restart Cubit**.
- **GH-01j · Explain** — If a Project was connected with another account, say "Connected as `@work`. GitHub CLI now uses `@home`." Offer the choices in [GH-02h](#gh-02-detect-repository). Never switch accounts automatically.
- **GH-01k · Change** — Let keyboard users leave the terminal with a shortcut that is named in the dialog, to reach **Check connection**. Announce "Signed in" or "Sign-in did not finish" to screen readers. Show progress on **Refresh**.
- **GH-01l · Defer** — GitHub Enterprise and several active accounts at once. Say "Only github.com is supported" where a different host is detected.

**Application work** — GH-01d needs an authenticated check that changes nothing, such as a dry-run push. Reading the remote is not enough, because public repositories answer without sign-in. GH-01e needs a command that runs `gh auth setup-git`. GH-01j needs the login saved with the connection.

**Still to verify** — Whether `gh auth login` leaves Git able to push, whether a dry-run push works over HTTPS and SSH, and how to leave the terminal by keyboard.

### GH-01 examples to verify

1. Start signed out with an HTTPS remote and no Git credentials. Sign in as `@anna`. The dialog names the account and push access says **Not tested**. Test it, choose **Use this account for Git** and test again. No branch or commit appears on GitHub.
2. Press Escape while the browser is open. Choose **Keep signing in** and finish. One terminal session was used and the account appears.
3. Cancel the sign-in inside the terminal. The dialog says that it did not finish. **Try again** works without closing it.
4. Lose the network during sign-in while Cubit checks the account. The dialog and the terminal stay open.

## GH-02 Detect repository

**Today** — The **GitHub** card in the Project editor lists the repository's github.com remotes as `owner/repo · origin`. A remote with another host, an SSH alias or several push addresses is left out without explanation. Choosing one loads its branches and resets the target branch, merge method and auto-merge. Nothing is saved until focus leaves the group. Then Cubit checks your account, push access and the target branch, and saves without a confirmation message. **Disconnect repository** acts immediately and does not ask. The same fields appear in the **Set up pull requests** dialog, which has **Save settings** and **Cancel**. That dialog opens from the **GitHub Pull Request** panel of a Work Item while the Project is not connected. The choice applies to every Work Item in the Project and is stored only on this computer. · [Trace](evidence/github.md#githubprojectsettingstsx)

**What happens to existing links** — Disconnecting keeps the saved pull request links, and they return when you connect the same repository. After switching to another repository, earlier pull requests disappear from their Work Items and Cubit stops noticing their merges. [Form](../../src/renderer/src/integrations/github/GitHubProjectSettings.tsx) · [Connection](../../src/main/integrations/github/GitHubConnection.ts) · [Remotes](../../src/main/repository/git.ts)

**Possible problem** — Daily Briefing is connected to `anna/briefing` and two Work Items have open pull requests. You pick `team/briefing` in Project settings and switch to the browser to check something. Cubit has already saved the new repository. Both pull requests vanish from their Work Items, and merging them on GitHub no longer completes the work. Nothing warned you or listed them.

**Option** — Keep automatic detection and one repository per Project. Changing or disconnecting it becomes an explicit step that lists the affected pull requests. Ordinary fields keep saving when you leave them.

**Your decision** — Approved GH-02a to GH-02m. The repository may change while pull requests are open, after a warning that lists them.

### GH-02 recommendations for review

- **GH-02a · Keep** — Detect repositories from the Project's Git remotes and show `owner/repo · remote`. Let the user choose when there are several. Use one repository per Project and reset the target branch when the repository changes.
- **GH-02b · Keep** — Check repository access, push permission and the target branch before saving. A failed check keeps the previous connection.
- **GH-02c · Change** — Put **Delivery** first in the GitHub section, with the two choices from [FLOW-05](journeys.md#flow-05-deliver-locally-or-through-github). For **Merge locally**, say "The connected repository is not used for delivery." Keep its saved settings.
- **GH-02d · Protect** — Changing the repository never saves on blur. Show **Change to `team/briefing`** and **Keep `anna/briefing`**. Target branch, merge method and auto-merge can keep saving when the user leaves the section.
- **GH-02e · Protect** — Before a change or **Disconnect**, list Work Items with open pull requests. Say "Cubit will stop watching these 2 pull requests. Merging them will not complete the Work Items." Confirm with **Change and stop watching 2**. Cancel is the default.
- **GH-02f · Keep** — Disconnecting removes only the connection in Cubit. It does not delete a branch, close a pull request or change a remote. Say so in the confirmation. Reconnecting the same repository brings its links back.
- **GH-02g · Explain** — Use a separate message for each cause: no remote, a remote that is not on github.com, a remote with several push addresses, no access, read-only access and a repository without branches. Name the remote and its address without credentials.
- **GH-02h · Recover** — If the signed-in account differs from the connected one, show **Reconnect as `@home`** and **Refresh after switching back to `@work`**. Reconnect must work without editing another field. Today leaving the unchanged form does nothing.
- **GH-02i · Add** — Show **Saving…**, **Saved** or **Not saved** with **Try again** beside the section title. If the user leaves while branches are loading, keep the unsaved choice under [NAV-14](navigation.md#nav-14-leaving-a-draft).
- **GH-02j · Recover** — When signed out, show **Sign in to GitHub** inside Project settings. Today that section tells the user to run a command. The **Set up pull requests** dialog already offers sign-in and is the right model.
- **GH-02k · Change** — Show **Set up pull requests** in the GitHub section of the Work Item itself, not only in the details panel. State "Applies to every Work Item in Daily Briefing" as visible text in the dialog.
- **GH-02l · Keep** — Preselect a sole repository in the setup dialog but save nothing before **Save settings**. In Project settings show the same suggestion as **Connect `owner/repo`** instead of an empty picker.
- **GH-02m · Change** — A background refresh on focus must not disable the fields or empty the lists. Keep the last loaded branches visible and mark them only if the refresh fails.

**Application work** — GH-02c needs the delivery setting from FLOW-05. GH-02d and GH-02e need a list of affected links and an explicit confirmation when connecting or disconnecting. GH-02g needs the reason why a remote was ignored. GH-02f is only safe if a link to the old repository is kept when a new one is found.

**Still to verify** — Whether switching to another window really triggers the save.

### GH-02 examples to verify

1. With pull requests #41 and #42 open, choose another repository and switch to the browser. Nothing is saved. Return and choose the change. The dialog lists both. Cancel and verify the old connection and both links are intact.
2. Confirm the change. Both Work Items say that their pull request is no longer watched and link to it. GitHub is unchanged. Reconnect the first repository and verify both links return.
3. Sign in with another account and choose **Reconnect as `@home`**. The connection stores the new account. The target branch and merge method are unchanged.
4. Change the target branch while a second window shows the same Project. Both windows show the saved value. A failed save in one window shows **Not saved** and does not alter the other.

## GH-03 Resolve target

**Today** — **Settings → General → GitHub → Default pull request target** decides which branch is preselected: the Project's target or the branch your Project folder was on when the Work Item's workspace was created. The Project's target is chosen in the Project editor, which also shows the repository default. The **Create Pull Request** dialog loads the current branches from GitHub and shows the Work Item branch, an arrow and the target. One available target appears as text, several as a searchable list. The choice applies only to this pull request. Cubit checks on submit that the target still exists. · [Trace](evidence/github.md#githubpullrequesttargettsx)

**How the default falls back** — Cubit uses your own choice first, then the preferred default, then the Project's target, then the first branch in the list. It skips a branch that no longer exists on GitHub without saying so. The dialog does not show the repository name or why a target was selected. [Target field](../../src/renderer/src/integrations/github/GitHubPullRequestTarget.tsx) · [Preview](../../src/main/integrations/github/GitHubPullRequests.ts) · [Preference](../../src/renderer/src/components/settings/preferenceFields.ts)

**Possible problem** — The checkout was on `develop` when "Detect first launch of the day" started, but the Project targets `main`. The form shows `cubit/detect-first-launch-of-the-day → main` and nothing else. The pull request will also carry everything that `develop` has and `main` does not. If the saved target was deleted, the form quietly selects the first branch in the list, which could be `archive-2023`.

**Option** — Keep one preselected target and say where it came from. Warn when it is not the branch the work started from. Never guess a replacement. This can add one extra choice before creating.

**Your decision** — Approved GH-03a to GH-03j. Warn about commits from another branch and offer that branch as the target. GH-03k is deferred.

### GH-03 recommendations for review

- **GH-03a · Keep** — Preselect the Project's target branch and let the user choose another one for this pull request without changing the Project. Exclude the work branch itself. Check on GitHub that the target still exists before creating.
- **GH-03b · Change** — Show the full destination in the form: `owner/repo`, then `cubit/detect-first-launch-of-the-day` → `main`. Today the repository name is missing there, although the push preview shows it.
- **GH-03c · Explain** — Under the target show its source: **Project default**, **Branch this work started from** or **Chosen for this pull request**. After a manual choice offer **Use Project default**.
- **GH-03d · Protect** — If the preferred branch is gone, leave the target empty, say "`release/2.1` is no longer on GitHub. Choose a target." and disable the create button. Never fall back to the first branch in the list.
- **GH-03e · Explain** — If the source-branch preference applies but that branch is not on GitHub, say "Started from `develop`, which is not on GitHub. Using the Project default `main`." The fallback stays, but it is no longer silent.
- **GH-03f · Protect** — If the pull request would contain commits from before this Work Item, say "Also includes 4 commits from `develop` that are not in `main`." Offer **View commits** and **Target `develop` instead**. Warn, do not block.
- **GH-03g · Explain** — If other Work Items wait for this one and the chosen target differs from the Project's target, say "“Show launch summary” stays blocked, because it needs this work in `main`." Creating remains possible.
- **GH-03h · Protect** — Keep a manual target when the branch list refreshes or fails to load. If the chosen branch disappears, keep its name visible as unavailable and apply GH-03d.
- **GH-03i · Change** — Move **Default pull request target** from global preferences into the Project's GitHub section, beside the target branch. Choices are **Always `main`** and **The branch the work started from**. Keep **Always** as the default.
- **GH-03j · Keep** — Show a single available target as plain text and a searchable list otherwise. Read the row to screen readers as "From … into …". Wrap long names instead of cutting them.
- **GH-03k · Defer** — Changing the target of an existing pull request from Cubit. Show its current target and link to GitHub.

**Application work** — GH-03f needs a comparison between the target and the work branch. GH-03g needs the list of waiting Work Items. GH-03i moves a global preference into the Project, so [SET-03](settings.md) must follow.

**Still to verify** — The order in which GitHub returns branches, which decides the silent fallback today.

### GH-03 examples to verify

1. Start from `develop` with the Project set to `main`. The form shows the four extra commits by title. Switch to `develop` and the warning disappears. The Project still targets `main`.
2. Delete the Project's target branch on GitHub and open the form. No target is selected and creating is disabled. Choose `main` and create one pull request into `main`.
3. Choose `release`, then lose the network and choose **Retry loading branches** after it returns. `release` is still selected and the typed description is unchanged.
4. A teammate deletes `release` after you opened the form. Creating stops before a pull request exists, names the branch and keeps the form.

## GH-04 Standing merge choices

**Today** — Each Project has a **Default merge method** and an **Auto-merge after successful Review** switch. Squash is the default if the repository allows it. The switch is off until you turn it on, and is disabled unless the GitHub repository allows auto-merge. The reason appears only on mouse hover. Changes save when you leave the fields in the Project editor, or with **Save settings** in the setup dialog. The switch takes effect when Cubit creates a pull request. Drafts are skipped without a message, and **Create as draft** is ticked by default. A pull request opened without Review is skipped too. Existing pull requests are not changed, but the merge button on open ones preselects the new default method. · [Trace](evidence/github.md#usegithubprojectformts)

**When it merges immediately** — If GitHub refuses auto-merge because nothing is left to wait for, Cubit merges the pull request itself. In a repository without required checks or reviewers, **Create pull request** may therefore merge into the target right away (read from source, not tested). The dialog closes without saying so. Cubit counts a Review as successful once it finished and was prepared for that commit. The reviewer's verdict and failing Project checks are not considered. [Settings](../../src/renderer/src/integrations/github/GitHubProjectSettings.tsx) · [Creation](../../src/main/integrations/github/GitHubPullRequests.ts) · [Merging](../../src/main/integrations/github/GitHubMerging.ts)

**Possible problem** — You enable **Auto-merge after successful Review**, expecting GitHub to wait for checks and reviewers. The Daily Briefing repository has no required checks. As soon as you create a non-draft pull request, Cubit merges it itself, because GitHub reports nothing to wait for. In a protected repository the opposite surprise happens. New pull requests are drafts by default, drafts are skipped, and nobody is told.

**Option** — Treat the switch as permission to change `main` later without asking. Explain its real effect for this repository before it is enabled, and let only GitHub perform the merge. Repositories without required checks then keep a manual merge.

**Your decision** — Approved GH-04a to GH-04k. Cubit never merges by itself. If GitHub has nothing to wait for, it offers the manual merge.

### GH-04 recommendations for review

- **GH-04a · Keep** — Auto-merge is off by default, belongs to one Project and does not cover pull requests opened without Review. Reconnecting to another repository turns it off.
- **GH-04b · Keep** — Use **Squash and merge** as the default method if the repository allows it. Offer only allowed methods. A single merge can use another method under [GH-12](#gh-12-merge-method).
- **GH-04c · Protect** — Enabling the switch opens **Allow automatic merges?**. Say "GitHub may merge reviewed pull requests into their target branch without asking you again." Name `owner/repo`, the usual target and the method. Confirm with **Allow automatic merges**. Turning it off needs no confirmation.
- **GH-04d · Protect** — Cubit never merges immediately on behalf of this setting. If GitHub has nothing to wait for, leave the pull request open and say "Not merged automatically. This branch has no required checks or reviewers." Offer the manual merge.
- **GH-04e · Explain** — Show what GitHub waits for on the target branch, such as "1 review, 2 required checks", or "No requirements found". If Cubit cannot read the rules, say **Could not check** and link to the repository settings.
- **GH-04f · Explain** — List what is excluded: drafts, a failed final check, **Changes needed**, **No verdict** and an override. The exact rule is [RUN-10g](execution.md#run-10-finish). When a pull request is skipped, name the reason on it.
- **GH-04g · Change** — When the Project allows automatic merges, the create form says "Will merge automatically once requirements pass" beside the draft option. With **Create as draft** selected it says "Drafts are not merged automatically."
- **GH-04h · Explain** — A change affects only pull requests created later. When turning it off, say "Auto-merge is still active on #41" and offer **View pull request**. Do not cancel it silently. Cancelling belongs to [GH-13](#gh-13-auto-merge-per-pr).
- **GH-04i · Change** — If GitHub does not allow auto-merge, show the reason as text under the disabled switch with **Open repository settings** and **Check again**. Today the reason appears only when hovering a disabled control.
- **GH-04j · Recover** — If the repository later forbids the saved method, mark it **No longer allowed** and ask for another. Do not replace it silently. Auto-merge stays paused until the choice is valid.
- **GH-04k · Explain** — Say that a later push to the pull request can change what gets merged. Auto-merge covers only the reviewed commit, so new commits need a new Review. How GitHub reacts to such a push still needs checking.

**Application work** — GH-04d needs the direct merge removed from the main process. GH-04e needs branch requirements, which may need extra permission. GH-04f needs the saved verdict and final check result from [RUN-10g](execution.md#run-10-finish).

**Still to verify** — When GitHub refuses automatic merge, and what it does when a new commit is pushed.

### GH-04 examples to verify

1. Allow automatic merges in a repository without required checks. Create a non-draft pull request after a clean Review. It stays open, `main` is unchanged and the reason is visible.
2. Require one check on GitHub and repeat. Cubit shows that auto-merge is waiting. GitHub merges after the check passes, and the Work Item becomes Done only when that merge is observed.
3. Leave **Create as draft** selected. The form says that automatic merge will not apply, and the created pull request shows the same reason.
4. Turn the setting off while #41 waits. The Project saves the change, #41 stays armed and is named. Reopen the Project in a second window and verify the same state.

## GH-05 Automatic branch publication

**Today** — **Settings → General → GitHub → Automatically publish new task branches** is on by default for all Projects. When the first plan is confirmed, Cubit creates the worktree and then pushes the new branch name with its starting commit in the background. Agent changes and uncommitted files are not sent. If your local branch has commits you never pushed, they are part of that starting commit and are uploaded too. Pre-push hooks run. The agent starts without waiting. Nothing in the start dialog mentions the push, and no timeline entry records it. The result appears only as a badge in the Work Item's **GitHub** section and panel. Later commits are never pushed automatically.

**When it fails** — Implementation continues and Cubit does not try again, also not after a restart. The badge shows **Publish failed** with the reason, but a restart forgets the reason. You can publish only after accepting the implementation. A Project without a connected repository also shows **Publish failed**, although nothing was sent. If a branch with the same name already exists on GitHub, Cubit pushes nothing and treats that branch as published. It never overwrites it. [Publication](../../src/main/integrations/github/GitHubBranchPublication.ts) · [Trigger](../../src/main/workItems/WorkItemWorkspaces.ts) · [Push](../../src/main/integrations/github/GitHubWorkspace.ts)

**Possible problem** — Your local `main` has two private commits that you never pushed. You start "Detect first launch of the day" in a Project that uses pull requests. In the background Cubit pushes the starting commit to GitHub under the new branch name. The two private commits go with it, because Git sends the full history of that commit. The global switch that caused this is on by default, and the agent has not written a line yet.

**Option** — Never push an empty branch. When the agent finishes, Cubit commits the files as a saved version on this computer. The user pushes with one click. A Project can push by itself as a backup, but others can then see code that nobody accepted, and each push can start checks on GitHub.

**Your decision** — Approved GH-05a to GH-05k, later changed by [CMP-12](comparison.md#cmp-12-save-and-push). Cubit saves on this computer when the agent finishes and pushes only when the user clicks. A Project setting can turn automatic pushing on. Once a pull request is open, work is pushed only after acceptance.

### GH-05 recommendations for review

- **GH-05a · Change** — Replace the global preference with a Project setting beside **Delivery**: **Push work**. Choices are **Only when I click** (default), **When I accept** and **When the agent finishes**. A saved version on this computer is made in every case. A **Merge locally** Project does not show the setting, as decided in [RUN-04i](execution.md#run-04-workspace-and-dependencies).
- **GH-05b · Change** — If the Project pushes when the agent finishes, push each version saved under [RUN-06n](execution.md#run-06-inspect-implementation) and the commit that finishes a Review. The first push creates the branch on GitHub. Push nothing when work starts, and nothing automatically after a stopped or failed Turn. A push never accepts work and never creates a pull request.
- **GH-05c · Explain** — Under the setting say what the choice means. For **When the agent finishes**: "Cubit pushes the work before you accept it. Everyone who can read `owner/repo` can see it. Each push runs your Git hooks and may start checks on GitHub."
- **GH-05d · Protect** — If the branch contains commits from before this Work Item that are not in `owner/repo`, do not push it automatically. Say "Saved, not pushed. It would share 2 earlier commits that exist only on this computer." Offer **View commits** and **Push anyway…**. Ask once per Work Item.
- **GH-05e · Keep** — Push in the background and never delay the agent. Never overwrite commits on GitHub and never force-push. Two windows produce one push. If a newer version is saved while a push runs, push it next.
- **GH-05f · Explain** — In the Conversation show "Saved version 2 on this computer" with **View changes** and **Push…**. After a push show "Version 2 is on GitHub" with **View on GitHub**. Add "Not accepted yet" until the user accepts it. State and next steps follow [GH-06](#gh-06-inspect-state).
- **GH-05g · Protect** — If the branch name already exists on GitHub before the first push, say "This branch already exists on GitHub and was not changed." Show its commit and whether it matches. Do not report it as a push by Cubit.
- **GH-05h · Recover** — If a push fails, say "Saved on this computer, not pushed" with the reason and **Try again**, following [RUN-04j](execution.md#run-04-workspace-and-dependencies). Keep this after a restart. Today the reason is held only in memory. The next successful push includes the earlier versions.
- **GH-05i · Explain** — Changing the setting affects only later work. Branches on GitHub stay. The user can always push by hand under [GH-07](#gh-07-publish-manually).
- **GH-05j · Explain** — When a Work Item with a published branch is deleted or abandoned, say "The branch remains on GitHub" and link to it. Never delete it as a side effect.
- **GH-05k · Protect** — While a pull request is open for the branch, save versions only on this computer. They can be pushed after acceptance. Say "Saved. Pull request #42 changes after you accept and push." Automatic merge is turned off before that push, as described in [GH-13d](#gh-13-auto-merge-per-pr). The only exception is a pull request that an agent watches, under [CMP-14c](comparison.md#cmp-14-recommendations-for-review).

**Application work** — GH-05a needs a Project setting. GH-05b needs a push that is started by a saved version instead of a new worktree. GH-05d needs a comparison with the commits on GitHub before pushing. GH-05h needs a saved failure and a retry request, which does not exist today. [CONTEXT.md](../../CONTEXT.md) must change as well: it allows commits only on acceptance or when preparing Review changes, and it says external changes need Publication Approval.

**Still to verify** — Whether a slow pre-push hook, such as a full test run, disturbs an agent that has started the next Turn in the same worktree.

### GH-05 examples to verify

1. Start work with the default setting and let the agent finish with three changed files. One commit exists on this computer and GitHub has no branch. Choose **Push…**. GitHub has the branch, the item is still in Implementation and no pull request exists.
2. Set the Project to **When the agent finishes**. Keep two private commits on `main`, start work and let the agent finish. The version is saved and nothing is pushed. The section lists both commits. Choose **Push anyway…** and verify that later versions are pushed without another question.
3. Use the same setting and lose the network before the agent finishes. The Conversation says **Saved on this computer, not pushed**. Restart Cubit and verify the reason is still shown. **Try again** checks GitHub first and pushes once.
4. Create a branch with the same name on GitHub first. Cubit leaves it unchanged and shows that it already existed.
5. Open #42 and ask the agent for a fix. The new version stays on this computer and #42 does not change. Accept it and choose **Push…**. Automatic merge is off and #42 has the new commit.
6. Set the Project to **When I accept** and let the agent finish. The version is saved and nothing is pushed. Accept, and it is pushed. Repeat with **Only when I click** and verify that accepting pushes nothing.

## GH-06 Inspect state

**Today** — The **GitHub** section on a Work Item shows the branch with a publication badge and the linked pull request with its state. **Open details** shows the pull request's title, branches, description and last sync time in the side panel. The badge says **Published** only when the worktree is clean and its latest commit equals the one on GitHub. Any difference shows **Published (changes not pushed)**, whether you have uncommitted files, unpushed commits, or GitHub has commits you lack. No commit IDs are shown here. Each row has its own refresh button. While the section is on screen, the branch is checked every 30 seconds and the pull request every 60. If GitHub cannot be reached, the branch says **Status unavailable** and the last known pull request stays visible. When publishing is not possible, the reason appears below the buttons. · [Trace](evidence/github.md#githubworkitemsummarytsx)

**What a check can change** — If no pull request is linked, a check looks for one with the same branch name and links it without asking. If that pull request was already merged, the Work Item becomes Done. The publishing reason is updated only with the pull request row, so it can lag up to a minute after you accept work or a Run ends. [Section](../../src/renderer/src/integrations/github/GitHubWorkItemSummary.tsx) · [Controls](../../src/renderer/src/integrations/github/GitHubWorkItemControls.tsx) · [Branch status](../../src/main/integrations/github/GitHubBranchPublication.ts) · [Links](../../src/main/integrations/github/PullRequestLinks.ts)

**Possible problem** — You are on a train without a connection. "Detect first launch of the day" has pull request #42, but its GitHub section can say **No PR found**. A minute earlier the same row showed the title. In another case a teammate pushes a fix to the branch. Cubit says "Local changes have not been pushed", although nothing local is waiting and GitHub is ahead.

**Option** — Show one plain sentence for the branch, one for unaccepted files and one next action. Commit IDs stay in the details. Never turn a failed check into "nothing found".

**Your decision** — Approved GH-06a to GH-06l.

### GH-06 recommendations for review

- **GH-06a · Keep** — Show branch and pull request state in the Work Item, with full details in the side panel. Both use the same data. Checking never fetches, pushes or changes files.
- **GH-06b · Change** — Use one label per situation: **Branch not published**, **Pushing…**, **2 commits not pushed**, **Up to date on GitHub**, **GitHub has newer commits**, **Branches have diverged** and **Could not check GitHub**. Use green only for **Up to date on GitHub**.
- **GH-06c · Change** — Show unaccepted work on a separate line: "Version 3 is not accepted yet" or "3 files changed since the last saved version". Do not mix this with commits that are ready to push. Link to **View changes**. Versions are described in [RUN-06n](execution.md#run-06-inspect-implementation).
- **GH-06d · Protect** — While loading show **Checking for a pull request…**. If the check fails, keep the last known pull request and say "Could not check GitHub. Showing the state from 10:42." Reserve **No pull request found** for a successful check.
- **GH-06e · Add** — Under **Commit details** list **Accepted**, **On this branch** and **On GitHub** with short IDs and a copy button for each full ID. Highlight only the row that differs.
- **GH-06f · Change** — Show one main action that fits the state: **Accept changes**, **Finish Review**, **Push 2 commits…**, **Create pull request…**, **View on GitHub** or **Set up pull requests**. Rename **Open Pull Request**, which opens a creation form today.
- **GH-06g · Explain** — If an action is unavailable, show its reason as text with a link to the place that fixes it. For "Prepare the completed Review" open that Review. Name the active Run as in [RUN-05b](execution.md#run-05-capacity-and-duration).
- **GH-06h · Change** — Recheck in the background without disabling the main action or replacing its label with "Checking accepted changes…". Keep the last answer and check again when the user clicks.
- **GH-06i · Recover** — For **GitHub has newer commits**, show author, title and time if known, with **View on GitHub**. Explain that Cubit pushes only from this worktree. Do not offer a push that GitHub would reject.
- **GH-06j · Change** — Merge the two refresh buttons into one **Check GitHub now**. Show progress and announce the result once. Timing and staleness rules are in [GH-11](#gh-11-watch-for-changes).
- **GH-06k · Change** — In a **Merge locally** Project replace the publishing controls with "This Project merges locally" and a link to **Delivery**. Keep an existing pull request visible for reference.
- **GH-06l · Change** — Make the full branch name available on keyboard focus and with **Copy branch name**. In a narrow panel wrap the row so that the state never disappears before the name.

**Application work** — GH-06b to GH-06e need the accepted commit, the number of changed files and an ahead or behind count in the branch status. GH-06d needs the last saved pull request returned after every failure. Naming a remote commit needs a GitHub read.

**Still to verify** — Whether the main button loses keyboard focus when a background check disables it.

### GH-06 examples to verify

1. Set the Project to **Only when I click**. Push the branch, then accept two more commits. The section says **2 commits not pushed**. Edit one file. A second line says "1 file changed since the last saved version". Saved acceptance is unchanged.
2. Open an item with #42 and disconnect the network for two minutes. #42 stays visible with the time of the last check. Reconnect and choose **Check GitHub now**. The warning disappears and no second pull request is linked.
3. Push a commit from another computer. The section says **GitHub has newer commits**, names it and does not offer a push. The local worktree is unchanged.
4. Keep the section open for two minutes with **Push 2 commits…** focused. The button stays enabled and keeps focus during background checks. The main window and side panel agree.

## GH-07 Publish manually

**Today** — **Publish branch** opens a preview with the repository, branch, accepted commit, and each commit's files and line counts. **Push changes** sends exactly that commit, runs your pre-push hooks and creates no pull request. It needs an accepted implementation, a clean worktree and, for assisted items, a prepared Review. No agent may be running in any Project. If the branch was already published automatically, the button says **Open Pull Request** instead, and the push happens there. Once a pull request exists, the side panel offers **Review and push changes**. The dialog closes on success. On failure the reason stays below the button. · [Trace](evidence/github.md#githubpublishmodaltsx)

**If something changes before you confirm** — Cubit repeats all checks. If the commit, branch, files or Project connection differ from the preview, nothing is pushed. A commit made during the push is not included. Cubit never force-pushes, so newer commits on GitHub make the push fail. After a failure Cubit checks the remote again, and the button changes to **Changes pushed** if the commit arrived. Opening the preview also runs a model to write a pull request description that this dialog does not show. If that fails, you cannot push. [Dialog](../../src/renderer/src/integrations/github/GitHubPublishModal.tsx) · [Checks](../../src/main/integrations/github/GitHubPullRequests.ts) · [Push](../../src/main/integrations/github/GitHubWorkspace.ts)

**Possible problem** — You choose **Publish branch** for "Detect first launch of the day". The dialog says "Checking accepted changes..." while an AI model writes a pull request description that this dialog never shows. If the model is signed out, you cannot push at all. When the preview does appear it lists every commit of the task, including those already on GitHub. If the accepted commit changes meanwhile, the list is replaced without a word.

**Option** — Show a fast preview of exactly what this push adds and send that commit only. After an unclear result check GitHub before offering another push. A changed preview needs one more click.

**Your decision** — Approved GH-07a to GH-07o. A push no longer waits for Review.

### GH-07 recommendations for review

- **GH-07a · Keep** — Push only committed work, only to the connected repository, only after a preview. Run Git hooks and never force-push. The main process checks everything again when the user confirms.
- **GH-07b · Change** — Use one verb for this action. The button is **Push 2 commits…**, the dialog is **Push to GitHub** and the confirmation is **Push 2 commits**. Replace **Publish branch**, **Push changes** and **Review and push changes**. The last one sounds like an agent Review.
- **GH-07c · Change** — Do not generate a pull request description for a push. The preview must open without a model, a model sign-in or a free place for a Run. Generate the text only in [GH-09](#gh-09-create).
- **GH-07d · Explain** — Show `owner/repo`, the branch, whether it is new on GitHub, and the resulting commit. Separate **New in this push** from a collapsed **Already on GitHub**. Keep files and line counts per commit.
- **GH-07e · Explain** — State the effect: "Shares these commits with everyone who can read `owner/repo`. No pull request is created." If #42 is open, say "Updates pull request #42" instead. Mention that Git hooks will run.
- **GH-07f · Protect** — If the commit, branch or destination changes while the dialog is open, keep the old preview visible, disable the push and offer **Show new preview**. Never replace the commit under an active button.
- **GH-07g · Add** — Show **Checking**, **Pushing** and **Confirming on GitHub**. If the dialog is closed, the push continues and its progress and result stay in the GitHub section of every window.
- **GH-07h · Recover** — If the result is unclear, check the remote branch first. Report **Pushed**, with a receipt, or **Not pushed**, with **Try again**. If GitHub cannot be reached, say **Result unknown** and offer only **Check GitHub**.
- **GH-07i · Recover** — If GitHub has commits that are not here, say "Not pushed. `cubit/detect-first-launch-of-the-day` has 1 newer commit on GitHub." Offer **View on GitHub** and **Check again**. Bringing those commits into the worktree from Cubit is deferred.
- **GH-07j · Recover** — Give different messages for missing credentials, no permission, a rejected hook, a protected branch and no network. Credentials link to [GH-01e](#gh-01-sign-in). For a hook offer **View hook output** with secrets removed.
- **GH-07k · Change** — A push does not wait for acceptance or Review. While a pull request is open, only accepted commits can be pushed, as in [GH-05k](#gh-05-automatic-branch-publication). Review still decides about automatic merge and whether a new pull request counts as reviewed.
- **GH-07l · Add** — Afterwards keep a receipt: "Pushed 2 commits to `owner/repo` at `a1b2c3d`". Record it once in the timeline and offer **Create pull request…** if none exists. A repeated push of the same commit adds nothing.
- **GH-07m · Protect** — If another GitHub action is running, name it instead of showing the generic wait message. A double-click or a second window joins the same push. Keep the choices in the blocked dialog.
- **GH-07n · Change** — Move focus to the dialog title first, not to the push button. Expanded commits show the full title and a copyable ID. Announce the final result, not every step.
- **GH-07o · Protect** — Recognize a prepared Review by its Run and commit. Today two separately recorded times must also match to the millisecond. If they differ, Cubit refuses to push, asks for the Review again and blocks automatic merge, although the Review is complete.

**Application work** — GH-07c can use the preview without generated text that already exists in the main process. GH-07g needs a saved push operation. GH-07h needs a check that can record a late receipt. GH-07j deliberately changes a test that hides all push output. GH-07o removes a comparison and needs a test with two different times.

**Still to verify** — How often the two Review times differ in practice.

### GH-07 examples to verify

1. Push one commit, accept another and open the dialog again. It lists one new commit and one already on GitHub. Confirm. GitHub has the new commit, the timeline has one new entry and no model ran.
2. Sign out of the model used for pull request text. Pushing still works.
3. Accept a new commit in a second window while the dialog is open. The first dialog keeps the old commit, disables the push and offers the new preview. Nothing was pushed.
4. Cut the connection after GitHub received the commit. Cubit shows **Result unknown**. Reconnect and check. It reports **Pushed** and records one receipt without a second push.
5. Let another person push to the branch first. The push is refused, their commit remains and the local commit is unchanged.
6. Add a `pre-push` hook that fails. The dialog offers its output and nothing appears on GitHub. Fix the hook and push once.
7. Prepare a Review whose two saved times differ by a few milliseconds. The push works without preparing it again.

## GH-08 Find or link

**Today** — Cubit links a pull request by itself. While the Work Item's GitHub section is on screen, it looks for a PR whose source is this repository and this exact branch, in any state. The newest match is linked. The detailed panel shows **Link existing pull request** only when the last check found none. It opens **Find a pull request**, which lists the 100 most recently updated PRs, plus this branch's own PR if it is older. You can search by number, title or branch. Any PR can be selected and opened on GitHub. **Link pull request** is enabled only for this repository and branch, otherwise one general explanation appears. **Create a new PR for this task** closes the picker and opens the create or publish dialog. Linking changes only Cubit's records. · [Trace](evidence/github.md#githubpullrequestpickertsx)

**Current linking behavior** — A link cannot be removed or replaced in Cubit. Once a number is linked, a newer PR from the same branch is not picked up. [Picker](../../src/renderer/src/integrations/github/GitHubPullRequestPicker.tsx), [link rules](../../src/main/integrations/github/PullRequestLinks.ts) and [sync](../../src/main/integrations/github/GitHubPullRequests.ts).

**Possible problem** — Someone closed pull request #41 for `cubit/detect-first-launch-of-the-day` and opened #44 from the same branch. Cubit found #41 by itself when you opened the Work Item. The picker disappears once a pull request is linked, so you cannot switch to #44. The panel only says to reopen #41. Linking an already merged pull request is also risky, because it marks the item Done at once without saying so.

**Option** — Show the matching pull request first, explain why others cannot be linked, and allow the link to be changed later. This adds one more action to the panel, but it removes a dead end.

**Your decision** — Approved GH-08a to GH-08m. GH-08n is deferred.

### GH-08 recommendations for review

- **GH-08a · Keep** — Find the pull request for this Work Item's branch automatically, even when it is older than the 100 latest. Searching changes nothing on GitHub.
- **GH-08b · Keep** — Allow linking only when the pull request comes from this Work Item's branch in the connected repository. Check it again in the main process before saving.
- **GH-08c · Keep** — Let the user select and open an unrelated pull request to read it. Only **Link pull request** is unavailable for it.
- **GH-08d · Change** — Use one name for the action. The button says **Link existing pull request** and the dialog says "Find a pull request". Call both **Link a pull request**.
- **GH-08e · Change** — Put the pull request that matches this branch at the top under **Matches this branch**. List the rest under **Other pull requests (view only)**. Show number, title, state, source and target on separate lines so long branch names stay readable.
- **GH-08f · Explain** — Name the reason a pull request cannot be linked: "Comes from `feature/login`, not from this Work Item's branch", "Comes from a fork", or "This Work Item has no branch yet". Today one sentence covers all cases, and only after selection.
- **GH-08g · Protect** — Link automatically only an open pull request, or one opened after this Work Item's branch was created. Offer an older closed or merged one instead of linking it. Today the newest match in any state is linked, so an old merged pull request with the same branch name marks a new Work Item as Done.
- **GH-08h · Protect** — Before linking a merged pull request say "#44 is already merged into `main`. Linking it marks this Work Item as Done." Use **Link and mark as Done** and **Cancel**. A merge that Cubit finds by itself under GH-08g needs no question, but it leaves the receipt from [GH-14b](#gh-14-downstream-completion).
- **GH-08i · Add** — Offer **Change linked pull request…** in the panel menu while the linked one is open or closed. It opens the same picker with the current one marked. The change alters only Cubit's link and is recorded in the timeline. Do not offer it after a merge.
- **GH-08j · Recover** — For a closed pull request offer **Reopen on GitHub**, **Link another** and **Create a new pull request**. Today Cubit only suggests reopening it, and creating a new one links the closed one again.
- **GH-08k · Change** — In the picker, name the step that will really open. Show **Create pull request…**, which also pushes when needed under [GH-09g](#gh-09-create). If neither is possible, disable the button and show the reason beside it.
- **GH-08l · Recover** — If the list cannot be loaded, show the reason with **Try again** and keep an earlier list visible as "From 14:32". Do not present a failed request as "No pull requests in this repository yet".
- **GH-08m · Verify** — The picker works by keyboard: type to search, arrow keys to move, Enter to select, Escape to close. Focus returns to the button that opened it. The reason from GH-08f is read together with the result.
- **GH-08n · Defer** — Linking pull requests from forks, from another repository, or several to one Work Item. Each would change what Done means.

**Application work** — GH-08i needs a request that replaces a link and records it. GH-08g and GH-08j need a search that prefers open pull requests and can ignore a closed one. Creating must use the same rule.

**Still to verify** — Nothing beyond the running interface.

### GH-08 examples to verify

1. For "Detect first launch of the day", open #44 on GitHub from its branch. Open the Work Item. Verify #44 is linked without a click, one "Pull Request Created" entry exists, and the item stays in Review.
2. Close #41, open #44 from the same branch and choose **Change linked pull request…**. Verify #44 is linked after a restart, the timeline names both numbers, and nothing changed on GitHub.
3. Link an already merged pull request. Cancel first and verify the item is still in Review. Confirm and verify exactly one Done entry.
4. Open the picker in two windows and link in one. Verify the other shows the linked pull request and cannot link a second one unnoticed.
5. Go offline and open the picker. Verify the reason and **Try again**, not an empty list.
6. Reuse a branch name whose old pull request #12 was merged last month. Open the new Work Item. #12 is offered with its date and is not linked by itself. The item is not Done.

## GH-09 Create

**Today** — **Open Pull Request** opens **Create Pull Request**. Cubit first checks the accepted commit and prepares a description with the configured model. You can edit the title, description and target branch. **Create as draft** is on by default. If GitHub does not have the accepted commit yet, a notice says so and the button reads **Push changes and create pull request**. Cubit then pushes first and creates second. If the push fails, no PR is created. If creation fails, the pushed branch stays on GitHub and the form keeps your text. Before creating, Cubit looks for a PR from this branch and links it instead of making a second one. After an unclear reply it looks again. If the Project asks for auto-merge and it cannot be enabled, the dialog says "Created without auto-merge" and waits for **Close**. · [Trace](evidence/github.md#githubcreatepullrequestmodaltsx)

**Current creation behavior** — Closing the dialog while it works does not stop it. Edits are lost when it closes. If an existing PR is linked, your edits are not applied and nothing says so. [Dialog](../../src/renderer/src/integrations/github/GitHubCreatePullRequestModal.tsx), [creation](../../src/main/integrations/github/GitHubPullRequests.ts) and [the push](../../src/main/integrations/github/GitHubWorkspace.ts).

**Possible problem** — You finish the Review of "Detect first launch of the day" and choose **Open Pull Request**. Before any field appears, an agent writes a summary. If all places for Runs are taken, the dialog fails and you cannot even type your own text. You then edit the description, look at GitHub in the browser and come back. Cubit checks again on return, and if that check fails your text is gone. **Create as draft** is also ticked by default, which silently turns off the Project's automatic merge.

**Option** — Open an editable form at once, generate the summary as a separate step and keep the text until it is sent. Label the button with everything it will do. The cost is a saved draft per Work Item.

**Your decision** — Approved GH-09a to GH-09o. A new pull request is ready after a successful Review and a draft otherwise. GH-09p is deferred.

### GH-09 recommendations for review

- **GH-09a · Keep** — Create only from the accepted commit. Push it first when needed, never force-push, and check the branch, commit and target again just before creating.
- **GH-09b · Keep** — After an uncertain response, look for the pull request before trying again. A repeated click must never create two.
- **GH-09c · Change** — Rename **Open Pull Request** to **Create pull request…**. Today it sits near **View pull request**, **Open details** and **Open PR details**, and only one of them opens the pull request.
- **GH-09d · Change** — Open the form at once with the Work Item name as title and the template sections filled. Show **Writing summary…** in the description with **Stop**. Insert the text only if the user has not typed there. Otherwise offer **Use generated summary**.
- **GH-09e · Recover** — If the summary cannot be written, keep the form usable and show the reason, for example that the model is unavailable. Offer **Try again**. Creating a pull request must never depend on a generated summary.
- **GH-09f · Protect** — Keep title, description, target and draft choice when the window regains focus, a check fails, or the dialog closes. Restore them on return under [NAV-14](navigation.md#nav-14-leaving-a-draft). If the accepted commit changed, keep the text and say "Based on an earlier commit" with **Update summary**.
- **GH-09g · Explain** — Above the button list what will happen: "1. Push 2 commits to `cubit/detect-first-launch-of-the-day`. 2. Create a pull request into `main` in `owner/repo`." Leave out the first line if nothing needs pushing. Target choice belongs to [GH-03](#gh-03-resolve-target).
- **GH-09h · Change** — Use **Push and create pull request** or **Create pull request**, with the word **draft** added when it applies. Show each step while it runs: **Pushing**, **Creating**, **Setting automatic merge**.
- **GH-09i · Change** — Preselect **Ready for review** when the Review was successful as defined in [RUN-10g](execution.md#run-10-finish). Preselect **Draft** after an override or a missing Review. The user can change it for this pull request.
- **GH-09j · Explain** — State the effect of automatic merge beside the draft choice: "GitHub will merge this when its requirements pass", or "Automatic merge is off for this pull request: it is a draft." The rules are in GH-13.
- **GH-09k · Recover** — If the push worked but creation failed, show **Branch pushed** and **Pull request not created** with the reason. The button becomes **Create pull request** and continues from there. Keep all text.
- **GH-09l · Change** — If a pull request already exists for the branch, say so and offer **Link #42** and **View on GitHub**. Do not close the dialog as if the typed title and description had been used. A closed one must not block creating a new one.
- **GH-09m · Add** — After success show "Pull request #42 created" with its state, **View on GitHub** and **Copy link**. Say plainly if it was also merged. Today the dialog just closes in that case.
- **GH-09n · Protect** — If the dialog is closed while a request runs, the request continues. The panel shows the current step and later the result or error. Today a failure after closing is lost.
- **GH-09o · Explain** — If another GitHub action blocks this one, name it and its Project. Today a push in Payments answers with "Another GitHub action is running".
- **GH-09p · Defer** — Reviewers, labels, milestones and repository pull request templates in this form. They are available on GitHub after creation.

**Application work** — GH-09d needs a preview without generated text and a separate summary request with Stop. GH-09f needs a saved draft per Work Item. GH-09e needs reading to be allowed while a Run is active. GH-09m needs a reply that distinguishes created, linked, waiting and merged.

**Still to verify** — The loss of typed text on window focus. It follows from source but was not reproduced.

### GH-09 examples to verify

1. Create a pull request when the branch is behind by two commits. Verify both lines are shown first, one push and one pull request result, and the timeline holds one entry for each.
2. Let the push succeed and make creation fail. Verify **Branch pushed** stays, the text is kept, and trying again creates one pull request without a second push entry.
3. Lose the connection after GitHub created the pull request. Verify Cubit finds #42 and shows it as created.
4. Type a description, switch to the browser while a Payments Run starts, and return. Verify the text is still there. Close the dialog, restart Cubit and verify it again.
5. Start creating while all places for Runs are taken. Verify the form opens and the summary is written. Make the model unavailable and verify that the form can be sent with text written by hand.
6. Finish creation in one window while the dialog is open in another. Verify the second offers **Link #42** and creates nothing.

## GH-10 Review override

**Today** — For a Work Item with assistance on, publishing needs a prepared Review of the current commit. Without one, the GitHub section also offers **Open PR without review**. It is disabled, with a visible reason, until the branch exists on GitHub. The confirmation **Open PR without review?** gives a general warning with **Cancel** and **Continue without review**. It does not list what is missing. Continuing opens the normal **Create Pull Request** dialog, so nothing leaves the computer until you submit. The other checks still apply: accepted implementation, clean branch, same commit and unchanged repository. Cubit does not request auto-merge when it creates this PR. · [Trace](evidence/github.md#githubreviewoverridemodaltsx)

**Current override behavior** — The only record is a sentence in the description, which you can delete. No badge or timeline entry shows the exception, and manual merge does not mention it. A Work Item without assistance can open an unreviewed PR through the normal button. [Confirmation](../../src/renderer/src/integrations/github/GitHubReviewOverrideModal.tsx), [rules](../../src/main/integrations/github/GitHubPullRequests.ts) and [Review evidence](../../src/main/integrations/github/publishableWork.ts).

**Possible problem** — The Review of "Detect first launch of the day" has finished, but you have not prepared it yet. The GitHub section disables **Open Pull Request** and shows **Open PR without review** right below it. Skipping looks like the normal next step. After you confirm, the only trace is a sentence in the description, which you can delete. If the branch was never published, you are told to publish it first, but **Publish branch** is disabled because the Review is missing.

**Option** — Offer the normal step first and keep the exception for work that really has no Review. Record it where nobody can edit it away. The exception takes one more click than today.

**Your decision** — Approved GH-10a to GH-10l. If the same commit passes a Review later, it may merge automatically again.

### GH-10 recommendations for review

- **GH-10a · Keep** — Keep a separate confirmation with **Cancel** as a safe exit. Accepted implementation, a clean worktree and the exact accepted commit are still required.
- **GH-10b · Keep** — Never enable automatic merge for a pull request while its Review was skipped. Only a manual merge under GH-12 is possible.
- **GH-10c · Change** — When a Review has finished but is not prepared, show **Finish Review…** as the main action and link to that Conversation. Do not offer to skip a Review that already exists. Negative results are handled by **Finish anyway…** in [RUN-10f](execution.md#run-10-finish).
- **GH-10d · Change** — When no Review has finished, move the exception into the panel menu as **Create without Review…**. The main action is **Go to Review**.
- **GH-10e · Explain** — In the confirmation say what is missing: "Review has not started", "Review stopped before a report" or "Review failed". Add the latest check results if there are any, with their commit. Do not use one fixed warning for all cases.
- **GH-10f · Explain** — State what follows: "Only this pull request is affected. It opens as a draft, automatic merge stays off, and you merge it yourself." Use **Continue to pull request** and **Cancel**. Nothing is sent before the next dialog is confirmed.
- **GH-10g · Add** — Allow an optional reason, up to 500 characters. Save the exception in the timeline with commit, missing evidence, reason and time once the pull request exists. Cancelling saves nothing.
- **GH-10h · Protect** — Add the notice to the pull request text when it is sent, not as editable text. Show it read-only above the description: "Opened without a successful Review." Removing words from the description must not remove the notice.
- **GH-10i · Add** — Show **Not reviewed** beside the pull request in the Work Item, its panel and the merge confirmation. Use text and an icon. It belongs to one commit and disappears only when that commit passes a Review.
- **GH-10j · Recover** — If the branch is not published, let this route publish it as part of [GH-09g](#gh-09-create). Today it asks for a branch that no available button can publish.
- **GH-10k · Recover** — If Review edits were committed but the Review does not count as prepared, say that and offer **Finish Review…**. Today the message asks the user to accept the implementation again.
- **GH-10l · Verify** — Initial focus is on **Cancel**. Escape cancels. The missing evidence is announced when the dialog opens. The close button has a name for screen readers.

**Application work** — GH-10g and GH-10i need a saved exception per commit, ideally the same record as [RUN-10f](execution.md#run-10-finish). GH-10j deliberately changes a test and the wording in [CONTEXT.md](../../CONTEXT.md), which speaks of a published branch. GH-10i also changes its rule that such a pull request can never merge automatically.

**Still to verify** — Whether the confirmation reacts when a Review starts in another window.

### GH-10 examples to verify

1. Finish a Review but do not prepare it. Verify the GitHub section offers **Finish Review…** and no exception.
2. Accept an implementation and skip Review. Confirm with a reason. Verify a draft pull request, **Not reviewed** after a restart, one timeline entry, the notice on GitHub and no automatic merge.
3. Choose **Continue to pull request**, then close the next dialog. Verify nothing was pushed, created or recorded.
4. Set the Project to **Only when I click** and use the exception. Verify the branch is published once and the pull request is created.
5. Start a Review in another window while the confirmation is open. Verify the confirmation closes or updates and explains why.

## GH-11 Watch for changes

**Today** — Cubit asks GitHub through `gh`. For every Project with an open tab, it checks all linked, unmerged pull requests together every 45 seconds. This finds PRs that were merged, closed or reopened, even when only the board is open. A Work Item's GitHub section also reads its own PR every 60 seconds and its branch every 30 seconds while it is on screen. Timers skip their turn while the window is hidden. Focusing the window checks again at once, and refresh icons do the same by hand. The detailed panel shows **Last synced**. If a Project check fails, only the developer console says so. The board keeps the old state and tries again at the next interval.

**Current checking limits** — A Project without an open tab is not checked. A PR created outside Cubit is not known to the Project check until the Work Item's GitHub section finds it. Draft, conflict and auto-merge changes wait for that section too. [Project check](../../src/renderer/src/integrations/github/GitHubProjectSync.tsx), [timers](../../src/renderer/src/integrations/github/useGitHub.ts), [branch reads](../../src/renderer/src/integrations/github/GitHubBranchPublicationResource.ts) and [client cache](../../src/main/integrations/github/GitHubClient.ts).

**Possible problem** — A colleague merges #42 on GitHub while the Daily Briefing tab is closed. Cubit only checks Projects with an open tab, so the item stays in Review and dependent work looks blocked. If your GitHub sign-in expires overnight, the regular check fails quietly in a developer log. The board looks up to date although nothing has been checked since yesterday.

**Option** — Check every Project with an unmerged linked pull request from one place in the app, more slowly in the background. Show when the last successful check happened. This makes more requests to GitHub than today.

**Related Inbox decision** — Surface actionable PR changes in [Inbox](navigation.md#nav-08-inbox-and-account). An observed merge clears the pending merge decision and appears in Activity.

**Your decision** — Approved GH-11a to GH-11k. Closed Projects and minimized windows are checked every 5 minutes. GH-11l is deferred. The later decision in [CMP-14](comparison.md#cmp-14-repair-a-pull-request) adds **Fix with agent…** and **Watch and repair**.

### GH-11 recommendations for review

- **GH-11a · Keep** — Check all linked pull requests of a Project in one request about every 45 seconds while it is open and visible. Check again when Cubit regains focus.
- **GH-11b · Keep** — A recorded merge is final. A later, outdated answer from GitHub must not turn a merged pull request back to open or add a second Done entry.
- **GH-11c · Change** — Watch every Project with a linked pull request that has not merged, not only Projects with an open tab. Use 45 seconds while visible and 5 minutes while closed or minimized. Nothing is checked after Cubit quits. The next start checks once.
- **GH-11d · Change** — Run one shared check in the main process for all windows. Two windows on Daily Briefing must not double the requests. A manual check joins one that is already running.
- **GH-11e · Add** — Beside the pull request show **Checked 2 minutes ago**, with the exact time in the details. Only a successful answer updates it.
- **GH-11f · Change** — **Check GitHub now** from [GH-06j](#gh-06-inspect-state) uses the same shared check as the timer and updates the time in GH-11e. It never starts a second request for the same Project.
- **GH-11g · Recover** — After two failed checks in a row, mark the saved state as "Last known, 14:32" and show the reason: **Offline**, **Signed out**, **No access** or **GitHub limit reached**. Offer the matching step. Never replace a known pull request with "No PR found".
- **GH-11h · Add** — Show one failure badge per Project on its board, as in [FLOW-04](journeys.md#flow-04-pick-up-assigned-work). A sign-in problem affecting ten items appears once, not ten times. Remove it after the next successful check.
- **GH-11i · Change** — Wait longer after repeated failures, up to 5 minutes. When GitHub gives a time to retry, wait until then and show it. **Check GitHub now** still works, except before that time.
- **GH-11j · Change** — Also notice, on the same schedule, when automatic merge was cancelled, new commits arrived, or conflicts and failed requirements appeared. Today the Project check compares only open, closed and merged. The rest updates while that Work Item is on screen.
- **GH-11k · Explain** — Tell the user about results, not checks. A merge, a closed pull request or a new blocker goes to Inbox or Activity. A successful check without changes stays silent, also for screen readers.
- **GH-11l · Defer** — Instant updates from GitHub through webhooks. They need a public server, which a desktop app does not have.

**Application work** — GH-11c and GH-11d move the check from each window into the main process. GH-11g needs the time of the last success and the last error saved per Project. GH-11i needs the retry time from GitHub. GH-11j needs more fields in the Project request.

**Still to verify** — Whether several windows double the requests today, and whether a minimized or covered window counts as hidden on each platform.

### GH-11 examples to verify

1. Merge #42 on GitHub with the Daily Briefing board open. Verify the card moves to Done within about a minute, with one merge entry and one Activity entry.
2. Repeat with the Daily Briefing tab closed, then with Cubit minimized. Verify the change arrives within about 5 minutes, or at once on focus.
3. Merge while Cubit is closed. Start it and verify the merge is recorded once.
4. Disconnect the network for ten minutes. Verify "Last known" with its time, a single badge, slower checks and automatic recovery.
5. Open the item in two windows and choose **Check GitHub now** in both. Verify one request and the same time in both.

## GH-12 Merge method

**Today** — An open PR shows one merge button with a method name, for example **Squash and merge**. It starts with the Project's default. The arrow beside it lists the methods the repository allows, and a choice applies only while this control stays open. A click merges at once. There is no confirmation, and the button does not name `main`. Cubit reads the PR again and refuses if its latest commit changed. When merging is blocked, both parts are disabled. The reason appears in a tooltip on mouse hover: draft, conflicts, unmet branch rules, an outdated branch or a check still running at GitHub. Cubit does not look at its own Review or checks here. After the merge, the Work Item becomes Done. · [Trace](evidence/github.md#githubmergecontrolstsx)

**Current merge behavior** — The button stays enabled when GitHub reports that optional checks are failing. It does not mention an open Run or a PR opened without Review. The branch and worktree stay. [Controls](../../src/renderer/src/integrations/github/GitHubMergeControls.tsx), [blockers](../../src/shared/integrations/github/mergeReadiness.ts) and [the merge](../../src/main/integrations/github/GitHubMerging.ts).

**Possible problem** — The panel for #42 shows **Squash and merge**. One click merges into `main` immediately, with no confirmation. The button names neither the target nor the fact that the Review was skipped or that an optional check on GitHub is failing. If merging is blocked, the reason exists only in a tooltip that keyboard users cannot reach. A draft cannot be merged, and Cubit offers no way to change that.

**Option** — Name method and target in the button, then confirm with a short summary of commit, Review and GitHub state. This adds one click to an action that cannot be undone from Cubit. Merging later through GitHub is covered in [GH-13](#gh-13-auto-merge-per-pr).

**Your decision** — Approved GH-12a to GH-12o. Every manual merge is confirmed.

### GH-12 recommendations for review

- **GH-12a · Keep** — Merge exactly the commit shown. If the pull request changed meanwhile, stop and show the new state. Offer only methods the repository allows.
- **GH-12b · Keep** — The Project's method is preselected and a different choice applies to this merge only. Say so in the menu: "For this pull request only. Project default: Squash and merge."
- **GH-12c · Change** — Label the button **Squash and merge into `main`…**. In a narrow window the label wraps. It is not cut off, because it names an action that cannot be undone.
- **GH-12d · Add** — Confirm every manual merge. Show `owner/repo`, #42, `cubit/detect-first-launch-of-the-day` → `main`, the commit, the method, the Review result and GitHub's requirements. The button repeats the action, such as **Squash and merge**.
- **GH-12e · Explain** — Describe each method in the menu. Squash: "Combines all commits into one on `main`." Merge commit: "Keeps every commit and adds a merge commit." Rebase: "Adds each commit to `main` without a merge commit."
- **GH-12f · Protect** — Allow a manual merge after **Finish anyway…** ([RUN-10f](execution.md#run-10-finish)), **No verdict** or a skipped Review (GH-10). Name it in the confirmation: "Reviewer: Changes needed. 1 check failed. You chose to finish anyway." Label the button **Merge anyway**. Record this in the timeline.
- **GH-12g · Explain** — Keep Cubit's checks and GitHub's checks apart. If optional checks on GitHub failed or are still running, say "2 optional GitHub checks have not passed" with a link. Today such a pull request looks the same as a clean one.
- **GH-12h · Change** — Show the blocker as text under the button. Name the next step for each: conflicts, requirements not met, behind `main`, still checking, not allowed. Connect the text to the disabled button for screen readers.
- **GH-12i · Add** — For a draft show **Mark as ready for review**. It changes the pull request on GitHub and may notify reviewers, so say that beside it. It does not merge or enable automatic merge.
- **GH-12j · Recover** — For conflicts or a branch behind `main`, offer **View on GitHub** and **Request changes** from [RUN-09](execution.md#run-09-return-to-implementation). Warn that commits added on GitHub are missing from the local worktree and need a new Review before automatic merge.
- **GH-12k · Recover** — While GitHub is still checking, show **GitHub is checking…** and check again by itself for up to a minute. Then offer **Check GitHub now**.
- **GH-12l · Recover** — If the answer to a merge is lost, show **Checking whether it merged** and read the pull request before enabling the button again, as in [FLOW-08](journeys.md#flow-08-recover-from-a-partial-remote-write). Never report a failure for a merge that happened.
- **GH-12m · Change** — If the Project's default method is no longer allowed, say "Squash is not allowed in this repository. Choose another method." Do not switch silently to the first allowed one.
- **GH-12n · Change** — The method menu can be opened while merging is blocked, so the choices can be read. With one allowed method, show its name without a menu.
- **GH-12o · Protect** — Inbox, the panel and any menu command use the same confirmation and conditions. A second window shows **Merging…** and then the same result.

**Application work** — GH-12d needs the Review result and GitHub requirements in one reply. GH-12g needs required and optional checks separately. GH-12i needs a new GitHub request. GH-12l needs a read after an unclear answer.

**Still to verify** — What GitHub includes in its “unstable” state. Cubit treats it as ready to merge.

### GH-12 examples to verify

1. Merge #42 with a clean Review. Verify the confirmation names `main` and the commit. Verify one merge on GitHub, one Done entry and the receipt from GH-14.
2. Choose rebase for this merge and cancel. Verify the Project default is unchanged. Merge the next item and verify squash is preselected.
3. Finish with a failed `pnpm test` through **Finish anyway…**. Verify automatic merge is unavailable, the manual confirmation names the failure, and the timeline records it.
4. Push to the branch on GitHub while the confirmation is open. Verify nothing merges and the new commit is shown.
5. Cut the connection during the merge. Verify Cubit finds the merge and marks the item Done once.
6. Reach the blocker text and every method with the keyboard alone, at 320 pixels wide.

## GH-13 Auto-merge per PR

**Today** — Auto-merge asks GitHub to merge a PR once its rules pass. With the Project setting on, Cubit requests it when it creates a PR that is not a draft and has a prepared Review of the same commit. On an open PR, **Enable auto-merge** does it by hand, if the repository allows it. The disabled button gives its reason on hover. While waiting, the section says "Auto-merge is enabled. GitHub merges once required checks and reviewers pass." It does not list them. **Cancel auto-merge** stops the wait and leaves the PR open. A prepared Review does not have to be a good one: failed Cubit checks or requested changes do not prevent auto-merge.

**Current immediate merge** — If GitHub refuses the auto-merge request and says the PR can already merge, Cubit merges it at once with the Project's default method. This can happen while optional GitHub checks are failing or still running. [Merging](../../src/main/integrations/github/GitHubMerging.ts), [conditions](../../src/shared/integrations/github/mergeReadiness.ts) and [creation](../../src/main/integrations/github/GitHubPullRequests.ts).

**Possible problem** — You choose **Enable auto-merge** on #42 while optional tests are still running on GitHub. GitHub refuses, because no required check is left to wait for. Cubit then merges the pull request itself, at once. In another case automatic merge is on, someone pushes one more commit, and GitHub may merge code that no Review has seen. Trying to cancel at that moment first fails with "The pull request changed".

**Option** — Automatic merge always means that GitHub waits and merges, and it applies to one reviewed commit. Cubit never merges by itself. Repositories without required checks then need one manual click. Merging now is covered in [GH-12](#gh-12-merge-method).

**Your decision** — Approved GH-13a to GH-13m. Cubit cancels automatic merge that it enabled when an unreviewed commit appears, and tells the user. GH-13n is deferred.

### GH-13 recommendations for review

- **GH-13a · Keep** — GitHub does the waiting and the merging. Required checks and reviewers are configured there. It works while Cubit is closed. Cubit only turns it on or off.
- **GH-13b · Change** — Allow it only when [RUN-10g](execution.md#run-10-finish) is met: final checks passed and the verdict is **No changes needed** for exactly the commit on GitHub. Today a completed Review is enough, even with failed checks or findings.
- **GH-13c · Protect** — Never turn a request for automatic merge into an immediate merge. If GitHub has nothing to wait for, show "Nothing to wait for. This can be merged now." and lead to the confirmation in GH-12d. This also applies to the Project setting in [GH-04](#gh-04-standing-merge-choices).
- **GH-13d · Protect** — Automatic merge covers one commit. Before Cubit pushes a new commit, it turns automatic merge off and says so. It can be enabled again after that commit passes a Review.
- **GH-13e · Protect** — If a commit appears that Cubit did not push, turn off automatic merge that Cubit enabled. Report "Automatic merge cancelled: `9c1d2ef` has not been reviewed" in Inbox. Explain that Cubit can only do this while it is running.
- **GH-13f · Explain** — If automatic merge was enabled on GitHub by someone else, do not cancel it. Show "Enabled on GitHub" and, if the commit has no successful Review, a warning with **Cancel automatic merge**.
- **GH-13g · Change** — Use the method selected in GH-12b for this pull request and show it: "GitHub will squash and merge into `main`". Today the Project default is used even if the user has just chosen another method.
- **GH-13h · Change** — Show one state in words: **Off**, **Waiting for GitHub**, **Cancelled**, **Merged**. While waiting say "Not merged yet" and keep the item in Review. Never use the Done color for waiting.
- **GH-13i · Explain** — List what GitHub is waiting for: checks running or failed, approvals missing, conflicts. If the details cannot be read, show "GitHub has not said what is missing" with **View on GitHub**.
- **GH-13j · Explain** — When it is unavailable, show the reason as text beside the button: draft, no successful Review of this commit, finished with an override, or not allowed in the repository. Link to the step that changes it.
- **GH-13k · Protect** — **Cancel automatic merge** works immediately, without a confirmation, even if the commit changed or another GitHub action is running. If it merged first, say "Already merged at 14:32", not that cancelling succeeded.
- **GH-13l · Recover** — If the pull request was created but automatic merge could not be enabled, show "Created. Automatic merge is off: reason" in the panel until resolved, with **Try again**. Do not keep the message only in the closing dialog.
- **GH-13m · Change** — Apply the credit setting to the merge message used by automatic merge too. Today Cubit cleans it only for a manual merge.
- **GH-13n · Defer** — Merge queues and automatic merge performed by Cubit for repositories without GitHub's feature.

**Application work** — GH-13b needs the saved verdict and final check result. GH-13c removes the direct merge that an existing test expects. GH-13d and GH-13e need a record of who turned automatic merge on and for which commit. GH-13k must work outside the app-wide GitHub lock.

**Still to verify** — Whether GitHub keeps automatic merge on after a new push, and whether it accepts a merge message when it is turned on.

### GH-13 examples to verify

1. Enable automatic merge on a reviewed #42 with one required check running. Verify **Waiting for GitHub**, the item in Review, and a working wait with Cubit closed. After the merge verify one Done entry.
2. Enable it with only optional checks running. Verify nothing merges and the GH-12 confirmation is offered.
3. Finish through **Finish anyway…** or with **No verdict**. Verify automatic merge is unavailable in the panel, during creation and through the Project setting.
4. Push another commit from a terminal while it is waiting. Verify it is cancelled, Inbox names the commit, and nothing merges. Repeat with Cubit closed and record what GitHub does.
5. Choose **Cancel automatic merge** at the moment GitHub merges. Verify the screen says merged and the item is Done once.
6. Choose rebase, enable automatic merge and verify the method on GitHub.

## GH-14 Downstream completion

**Today** — When Cubit sees that the linked PR was merged, it records **Pull Request Merged** and **Task Completed** and moves the Work Item to Done. It does not matter who merged it or how. Cubit does not compare the target branch or the merged commit. If the PR is closed without merging, the Work Item stays in Review. The timeline records it, and publishing stays disabled until the PR is reopened on GitHub. Task trackers are updated separately. A connected GitHub Issue gets its mapped label automatically. A ClickUp task gets its mapped status only at the next ClickUp refresh. Delivery evidence for ClickUp is a separate action with a preview. A failed tracker update stays visible for retry and does not change Done.

**Current completion limits** — Changes that reached `main` another way are not recognized. A Work Item can be Done after a merge into another branch and still not satisfy a later Work Item. [Merge record](../../src/main/integrations/github/pullRequestTimeline.ts), [task updates](../../src/main/integrations/taskSources/TaskSourceService.ts), [GitHub Issues](../../src/main/integrations/github/GitHubIssuesService.ts) and [ClickUp delivery](../../src/main/integrations/clickup/ClickUpDelivery.ts).

**Possible problem** — #42 merges and the Daily Briefing card moves to Done. The linked ClickUp task still says "in review", because Cubit updates ClickUp only when someone refreshes. A linked GitHub Issue is handled differently and gets its label at once. The success message disappears together with the merge buttons, so nothing states what landed where. You also do not see that the worktree holds a commit that was not part of the merge.

**Option** — Keep the merge as the only condition for Done and show a lasting receipt with one line for every follow-up. A failed task update stays visible but never reopens the work.

**Your decision** — Approved GH-14a to GH-14m. ClickUp is updated right after a merge, after asking once per Project. GH-14n is deferred.

### GH-14 recommendations for review

- **GH-14a · Keep** — A merge observed on GitHub completes the Work Item, no matter who merged it or how. Closing without a merge leaves it in Review. Both are recorded once.
- **GH-14b · Add** — Leave a receipt as in [RUN-10n](execution.md#run-10-finish): "Merged into `main` at `a1b2c3d`, 14:32, #42". Add "Merged on GitHub" when Cubit did not start it. Show it in the Work Item, its panel and the timeline after a restart.
- **GH-14c · Add** — Under the receipt show one line per connected system: **ClickUp: updated to Complete**, **Waiting**, **Not updated: reason** or **No update configured**. Merged and task updated are separate facts.
- **GH-14d · Change** — Send the saved ClickUp mapping for Done right after the observed merge, as GitHub Issues already does. Ask once for permission in Projects that saved mappings under "during explicit refreshes". Mapping rules stay in [TASK-05](tasks.md#task-05-map-progress).
- **GH-14e · Recover** — For a failed update offer **Try again** for that system only. Read the task first and skip what already arrived. A rate limit shows the next possible time and retries once by itself.
- **GH-14f · Change** — For a failed update after Done, do not show **Keep working** or **Stop and archive locally**. They answer a different question. Other conflicts stay in [TASK-13](tasks.md#task-13-conflicts-and-pending-edits).
- **GH-14g · Explain** — For a closed pull request show **Closed without merging** on the card and in Inbox. Offer the choices from [GH-08j](#gh-08-find-or-link) and **Request changes**. Do not send a completed status anywhere.
- **GH-14h · Protect** — If the worktree has uncommitted files or commits that were not in the merged pull request, say "Merged, but 1 commit here was not included" with **View changes**. The item is still Done. Do not offer **Remove worktree** until this is reviewed.
- **GH-14i · Explain** — If #42 merged into another branch than the Project's target, say "Merged into `develop`, not `main`". Add that Work Items waiting for this one cannot start until it reaches `main`.
- **GH-14j · Explain** — If a Run or an unfinished Review is active when the merge is observed, keep it running and show "Merged while work was still in progress". Never stop an agent because of a remote event.
- **GH-14k · Explain** — Say "Your local `main` has not been updated." The next Work Item starts from the newest remote commit anyway, under [RUN-04c](execution.md#run-04-workspace-and-dependencies).
- **GH-14l · Keep** — Posting delivery evidence to ClickUp stays a separate manual action with a preview, described in [TASK-20](tasks.md#task-20-delivery-evidence). Offer a link to it, but never post it because of a merge.
- **GH-14m · Verify** — Announce the merge and any failed update once. Failures use the badge from [FLOW-04](journeys.md#flow-04-pick-up-assigned-work). Successful updates go to Activity without a notification.
- **GH-14n · Defer** — **Delete branch on GitHub** in the receipt, with a confirmation and never automatic. Many repositories already do this after a merge. The local branch is kept.

**Application work** — GH-14b needs the merge commit, target, method and origin saved. GH-14d needs ClickUp to react to a completed item as GitHub Issues already do. GH-14h needs a comparison between the worktree and the merged pull request.

**Still to verify** — How ClickUp behaves when it limits requests.

### GH-14 examples to verify

1. Merge #42 on GitHub with a ClickUp mapping for Done. Verify the receipt, one Done entry, one status update and **ClickUp: updated to Complete** after a restart.
2. Let ClickUp answer with a rate limit. Verify the item is Done, the ClickUp line shows the next time, and one later attempt succeeds without a second comment.
3. Close #42 without merging. Verify the item stays in Review, no completed status is sent, and a new pull request can be created and linked.
4. Commit in the worktree after pushing, then merge on GitHub. Verify the warning names the commit and **Remove worktree** is unavailable.
5. Merge into `develop`. Verify the target is named, and a dependent Work Item explains why it cannot start.
6. Open the item in two windows and choose **Try again** in both. Verify one update and the same result in both.
