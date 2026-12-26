# From a local branch to a merged pull request

[Flow map](README.md) · [github](evidence/github.md) · [shell](evidence/shell.md) · [conversations](evidence/conversations.md)

Read [connection and API calls](../../src/main/integrations/github/GitHubClient.ts), [branch state](../../src/main/integrations/github/GitHubBranchPublication.ts), [PR operations](../../src/main/integrations/github/GitHubPullRequests.ts) and [merging](../../src/main/integrations/github/GitHubMerging.ts). For issue tracking use [TASK-04](tasks.md).

## GH-01 Sign in

**Today** — Settings and Project setup distinguish missing GitHub CLI, signed out and signed in as a login. Sign in uses a terminal. The fallback describes gh auth login for github.com and gh auth setup-git for HTTPS publishing. Check or refresh reads the account again. [Trace](evidence/github.md#githubsignintsx)

**Possible problem** — A working account lookup does not prove a Git push will authenticate. A terminal completion can appear to finish setup before state refreshes.

**Option** — Show separate CLI, account, repository access and push readiness results. On terminal exit refresh and identify the remaining step.

**Your decision** —

## GH-02 Detect repository

**Today** — Project settings detects GitHub remotes. Refresh repositories rereads options. Choose owner/repository and remote, load branches and permissions, retry failures or disconnect. Changing repository resets the target. Project editor settings save on blur while setup has a separate submission path. A setup modal can be reached from publishing. The destination applies to the whole Project. [Trace](evidence/github.md#githubprojectsettingstsx)

**Possible problem** — Changing a Project-wide target from a single Work Item can surprise collaborators or invalidate existing links.

**Option** — Show the detected local URL, authenticated account and affected links. Distinguish a missing remote, missing access and an unbound remote.

**Your decision** —

## GH-03 Resolve target

**Today** — Global default PR target chooses Project default or Work Item source. Project settings select an existing target branch and display the repository default. PR creation loads choices again. It prefers a valid manual selection, then preview default, then binding base, then the first available branch. A single target appears as text and multiple targets are searchable. Loading or failure disables dependent selection. [Trace](evidence/github.md#githubpullrequesttargettsx)

**Possible problem** — Source, default and target may all be different. A stale preference can aim a PR at the wrong branch.

**Option** — Display owner/repo, head → base and where that default came from at preview and submit. Require reselection if the candidate disappears.

**Your decision** —

## GH-04 Standing merge choices

**Today** — The Project chooses an allowed default merge method and may enable GitHub auto-merge after successful Review. Squash is the product default. The disabled switch explains the host prerequisite on hover. Save persists the choice. [Trace](evidence/github.md#usegithubprojectformts)

**Possible problem** — A standing authorization can look like a convenience preference. Required human reviewers are configured on GitHub.

**Option** — Show a plain-language effect summary before enabling, with a repository settings link and an example of a PR excluded by the Review rule.

**Your decision** —

## GH-05 Automatic branch publication

**Today** — Global Automatically publish new task branches defaults on. The publication service checks local workspace, binding, push target and existing remote branch. A remote branch can exist before a PR. Later commits or dirty changes can leave publication behind. [Trace](../../src/main/integrations/github/GitHubBranchPublication.ts)

**Possible problem** — Users may assume the first externally visible action is Create PR. A successful initial push can look like every subsequent change is shared.

**Option** — Expose the setting at workspace start with a per-Project decision. Show remote branch creation separately from latest accepted commit publication.

**Your decision** —

## GH-06 Inspect state

**Today** — The Work Item GitHub section and supporting panel show branch and linked PR state, refresh and available actions. Publication compares local head, cleanliness and remote commit. Summaries shorten hashes and truncate commit titles with full text on hover. Blockers constrain publishing. [Trace](evidence/github.md#githubworkitemsummarytsx)

**Possible problem** — A remote branch badge alone cannot distinguish stale remote content from uncommitted local work.

**Option** — Show separate working tree, accepted commit and remote commit rows. Make full IDs copyable and provide a next action for each mismatch.

**Your decision** —

## GH-07 Publish manually

**Today** — Publish branch opens a preview of accepted changes. It loads commits and approval information. Already published, empty or busy previews prevent another submission. Confirm pushes the reviewed head. Errors stay in the action surface. [Trace](evidence/github.md#githubpublishmodaltsx)

**Possible problem** — A changed head during preview or an uncertain network response makes blind retry risky.

**Option** — Bind the confirmation to the visible head and remote. On failure check the remote before offering Push again. Refresh the preview when local state changes.

**Your decision** —

## GH-08 Find or link

**Today** — Find a pull request loads repository PR options. Linkability limits selection and linking. The picker also offers creation. A Work Item can show a cached PR only while its binding and branch are applicable. [Trace](evidence/github.md#githubpullrequestpickertsx)

**Possible problem** — A disabled candidate gives little help when a PR already exists under another head or base.

**Option** — Show number, state, head and base, keep the existing exclusion reasons visible while searching and surface an exact existing match before suggesting creation.

**Your decision** —

## GH-09 Create

**Today** — Create Pull Request loads target branches, editable title and description and a draft option. Summary generation uses configured Git text preferences. If the published commit differs from the approved head, submit publishes first and then creates the PR. A result message can remain for acknowledgement. [Trace](evidence/github.md#githubcreatepullrequestmodaltsx)

**Possible problem** — One click can make two external changes. A failed second step can leave the branch published.

**Option** — Label the button Push and create when applicable. Show two receipts and let retry resume at the missing PR after checking for an existing one.

**Your decision** —

## GH-10 Review override

**Today** — A published branch and accepted implementation may offer Open PR without review. A dedicated confirmation warns of the bypass. Publication checks remain. A PR opened without successful Review is ineligible for automatic merge through this path. [Trace](evidence/github.md#githubreviewoverridemodaltsx)

**Possible problem** — A one-off exception could be mistaken for a passed Review or a blanket bypass.

**Option** — List missing or failed evidence, retain a visible override marker and explicitly show that manual merge decisions remain. Keep Cancel as a safe exit.

**Your decision** —

## GH-11 Watch for changes

**Today** — The main client uses gh for API and GraphQL calls and caches account and repository reads for 30 seconds. Account surfaces can poll every 60 seconds. Visible subscribed branch resources use 30 seconds. Open Project sync requests linked PR changes every 45 seconds. Visibility guards suppress background polling. Project sync failures go to console warnings. [Trace](../../src/renderer/src/integrations/github/GitHubProjectSync.tsx)

**Possible problem** — A merge on GitHub can leave a stale card until a successful check. Hidden windows and failed checks can lengthen the wait.

**Option** — Show last successful observation, stale reason and Check now. Deduplicate manual and timed reads per resource. Test remote merge while minimized and offline return.

**Related Inbox decision** — Surface actionable PR changes in [Inbox](navigation.md#nav-08-inbox-and-account). An observed merge clears the pending merge decision and appears in Activity.

**Your decision** —

## GH-12 Merge method

**Today** — The merge button uses the selected method. Its adjacent menu can change this merge among allowed squash, merge commit or rebase choices. A single available method disables the chooser. Busy state and blockers restrict actions, with reasons in tooltips. [Trace](evidence/github.md#githubmergecontrolstsx)

**Possible problem** — The default can be mistaken for a permanent change. A tooltip on a disabled target can be hard to reach.

**Option** — Name the chosen method and destination in the action. Explain the effect on history and show blockers inline with keyboard-accessible details.

**Your decision** —

## GH-13 Auto-merge per PR

**Today** — Eligible PRs can request or cancel GitHub-native auto-merge. The host waits on its requirements. Enabling it does not itself mean merged. A merge observed on GitHub completes the Work Item even when performed elsewhere. [Trace](../../src/main/integrations/github/GitHubMerging.ts)

**Possible problem** — “Enabled” can look like “Done”. Cancelling auto-merge does not close the PR.

**Option** — Separate waiting, armed, cancelled and merged states. List required checks and reviewers and the selected method. Show the observed merge receipt before marking Done.

**Your decision** —

## GH-14 Downstream completion

**Today** — Merge observation updates local lifecycle and timeline. Connected task mappings and ClickUp delivery have separate remote results. A closed unmerged PR does not provide equivalent merge evidence. [Trace](../../src/main/integrations/github/pullRequestTimeline.ts)

**Possible problem** — One green completion signal can conceal an external status update failure.

**Option** — Keep code completion authoritative and display independent task-sync receipts with retry. Test merged elsewhere, closed without merge and a rate-limited external update.

**Your decision** —
