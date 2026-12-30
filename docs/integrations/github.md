# GitHub integration

Cubit uses the installed GitHub CLI (`gh`) for account identity and GitHub API operations.
There is no Cubit GitHub App registration, OAuth client ID, device polling, or Cubit-managed
GitHub token. Authentication and account selection belong to GitHub CLI.

## Setup

1. Install [GitHub CLI](https://cli.github.com/) on the machine running Cubit and restart Cubit.
2. In a terminal, run `gh auth login --hostname github.com`.
3. For HTTPS Git credentials, run `gh auth setup-git`. SSH remotes use the existing SSH setup.
4. Open **Settings → Integrations → GitHub** and refresh to see the active CLI account.
5. Open **Set up pull requests**, confirm the detected repository and default target branch,
   then **Save settings**. Existing branches are searchable; select a repository explicitly
   when the Project has multiple remotes.

In the Project editor, repository and target changes save when you leave the GitHub controls.
Field descriptions appear in tooltips, the target can reset to the repository default, and the X
beside the repository disconnects it. Refresh repositories using the icon beside its label.

Use `gh auth switch --hostname github.com --user USERNAME` to change accounts and refresh Cubit.
Project bindings record the account identity and reject publication through a different CLI
account until the repository is reconnected. Organization access and SSO policies still apply.
Cubit never signs out the shared CLI or changes its authentication configuration automatically.

Views that refresh by themselves reuse the account and repository details for up to 30 seconds, so
they can show the previous account for that long after a switch. Refreshing the account in Settings,
and every action that publishes, merges, or changes a connection, asks GitHub CLI again.

## Work Item publication

Implementation creates a dedicated Work Item branch and worktree. **Automatically publish new task
branches** is enabled by default under Settings → GitHub (`github.autoPublishBranches`). When a
new workspace is recorded, Cubit starts publishing only its starting commit in the background.
The Project must have a configured GitHub repository and usable Git credentials. A failure
preserves the workspace and implementation can continue; both the task details and right sidebar
show the failure with **Try again**. Disabling the setting affects future workspace creation;
existing unpublished branches can be published explicitly with **Publish branch**.

The main window and sidebar share the same branch-publication snapshot. Status distinguishes
**Unpublished**, **Publishing**, **Published**, **Changes not pushed**, **Publish failed**, and
**Status unavailable**. Remote existence is verified with Git; network/authentication errors never
prove a branch is unpublished. New-branch publishing is create-only, guarded by an empty expected
remote-ref lease so a concurrent existing branch cannot be overwritten. It runs normal Git push
hooks and credentials, and does not upload later unaccepted changes.

Every push, clicked or automatic, is one saved operation. Cubit saves it before it starts and shows
**Checking**, **Pushing**, and **Confirming on GitHub** in every window. Closing the dialog does not
stop the push. Pushing the same Work Item twice joins the running push; different Work Items push at
the same time. A push ends in one of three ways:

- **Pushed**, with the number of commits, the repository, and the commit.
- **Saved on this computer, not pushed**, with the reason and **Try again**. This survives a restart.
  A retry checks GitHub and the approved commit first. The next successful push clears the failure.
- **Result unknown**, when GitHub may have received the push but could not be read. The only next
  step is **Check GitHub**, so that nothing is pushed twice.

These records say what Cubit did. Git and GitHub stay authoritative for the state of the branch.

After accepting implementation, open **Publish branch**, review the repository, branch, accepted
commit, and expandable commit/file statistics, then explicitly **Push changes**. This dialog only
pushes changes and runs Git hooks. Use **Create pull request…** afterward to open the separate PR
creation dialog, edit its title and description, choose a target branch, and create a draft or open PR.
The target defaults to the Project's configured target. In Settings, the GitHub preference
**Default pull request target** can instead preselect the Work Item's recorded source branch;
Work Items without a recorded source branch fall back to the Project default. When only one target is available it is shown as text. Selecting
a PR target does not change the Project binding. Existing PRs retain **Review and push changes** for
later accepted changes. Initial branch publication never creates a PR. Implementation acceptance,
branch publication, and code review/PR approval remain separate. Existing PRs
can be found through **Link existing pull request**, which searches the 100 most recently updated
open, closed, and merged PRs of the current Project repository by number, title, or branch. The PR
of the task branch is always included, however old it is. Refresh and retry are available. Any listed PR can be opened on GitHub; linking requires
its source repository and branch to match the Work Item. An empty list is valid: publish the
task branch and create a new PR instead. Searching never creates a PR or changes a branch.

Pushing implementation changes requires a clean workspace on its recorded branch at the latest accepted SHA.
Git pushes that SHA to the selected remote, without force, using normal Git credentials and
local push hooks. Git credentials may be SSH or an HTTPS credential helper; the active `gh`
account controls PR API actions. GitHub CLI API writes send JSON through stdin. Cubit never
requests `gh auth token` or stores CLI credentials.

PR creation checks for an existing PR before creating one and reconciles an uncertain response
before retrying. Linked PR state refreshes on opening, focus, manually, and every minute while
the view is visible. While any tab of a Project is open and the window is visible, one request every
45 seconds, and on focus, also checks all its linked PRs that are not merged, so merges on GitHub
complete their Work Items with only the board open. A merge from Cubit completes the Work Item right away. A failed PR
refresh retains its last saved result and timestamp. GitHub remains authoritative for PR state. Accepted implementation enters Review; detecting a merged PR
records Pull Request Merged and Task Completed and moves the Work Item to Completed. Pushes, PR
creation, draft/review transitions, and closure are recorded in the Work Item timeline. Repeated
refreshes do not duplicate events. Closing a PR without merging leaves the Work Item in Review.
This release supports same-repository PRs on github.com.

## Merging

An open PR has a merge button with the methods that the repository allows. The Project's **Default
merge method** (squash unless changed) is preselected. A disabled button says in its tooltip what
GitHub still requires. Cubit sends the head commit that you saw, so GitHub refuses the merge if the
branch has changed.

**Enable auto-merge** uses GitHub's own auto-merge, which has to be allowed in the repository
settings. It requires a successful Review of the PR's current commit. GitHub then merges once
required checks and reviewers pass, or Cubit merges right away if GitHub has nothing to wait for.
**Auto-merge after successful Review** in the Project settings does the same for every PR opened
after a successful Review. It is off by default and skips drafts and PRs opened without Review.
Enabling and cancelling auto-merge, also on GitHub, appears in the Work Item timeline.

**Remove agent credits** (`git.removeAgentCredits`, on by default) removes agent co-author trailers
and "generated with" footers from generated commit messages, PR descriptions, and the messages of
squash and merge commits. It also tells Claude Code not to add them. Human co-authors stay. GitHub
writes the messages of auto-merges and rebases itself.

## Integration boundaries

GitHub's backend, contracts, and UI live in the respective `integrations/github/` folders.
`registerIntegrations.ts` and `IntegrationSettings.tsx` compose integrations explicitly.
Three sibling folders have separate roles:

- `github/` holds the repository connection, branches, and Pull Requests, and the GitHub Issues
  client.
- `clickup/` holds the ClickUp client, credentials, and delivery evidence.
- `taskSources/` holds the engine that both trackers share: linking, refreshing, reviewed edits, and
  publication. Each tracker supplies a `TaskSourceClient`, `TaskSourceCredentials`, and a `TaskSourceDescriptor`.

The trackers refer to the same Cubit Project and Work Item UUIDs and never import each other.

Cubit persists repository bindings and PR links/cache in `integrations/github/links.json`,
using `AtomicJsonFile`, and saved pushes with the other operation records in
`integrations/operations.json`. The previous custom-app credential document is not read or used;
Projects need their repository connection re-established once when switching to this approach.
Local Work Items, accepted commits, and worktrees are preserved. The old GitHub App registration
is no longer needed by Cubit and is not deleted or revoked automatically.
Resetting Cubit's saved data removes its integration data but does not sign GitHub CLI out or
change repositories, branches, or PRs.
