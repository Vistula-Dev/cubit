# GitHub integration

GitHub is Cubit’s publication and PR-status integration. Work Item lifecycle, accepted commits,
and workspaces remain authoritative in Cubit; GitHub remains authoritative for pull requests.

## One-time app registration

Register one GitHub App for Cubit, not one app per user. Registration does not require a paid
Marketplace listing. For a distributed Cubit build, make the app public so other accounts can
install it. A private app is enough for testing on its owner’s account.

1. Open [GitHub’s new app registration](https://github.com/settings/apps/new).
2. Choose a unique name and a homepage URL (the Cubit repository URL is sufficient).
3. Enable **Device Flow**. This desktop flow does not need a callback server, client secret,
   private key, or webhook endpoint. Disable **Active** under Webhook.
4. Grant repository **Contents: read and write** and **Pull requests: read and write**.
   GitHub includes metadata read access. Leave other permissions disabled for this release.
5. Keep token expiration enabled. Register the app, copy its **Client ID**, and install it
   on the repositories Cubit should access. Organization administrators may need to approve it.
6. Cubit’s public client ID is configured once by its maintainers as `githubClientId` in
   `electron.vite.config.ts`. It is already set for the **Cubit Vistula** app. Updating that
   registration requires restarting `pnpm dev` or rebuilding Cubit, never a user settings edit.

The public client ID is embedded in the main-process build. Every installed copy offers
**Settings → Integrations → GitHub → Connect GitHub** without asking users to enter an ID or
register an app. Users authorize Cubit using their own GitHub account and grant repository access.
Never embed a client secret or private key in an Electron build.

GitHub App user tokens normally expire after eight hours. This desktop-only release asks users
to reconnect when a token expires or is revoked. It does not store a refresh token or embed a
client secret to refresh one. Sign-out deletes the local encrypted credential; GitHub’s
[Authorized GitHub Apps settings](https://github.com/settings/apps/authorizations) can revoke
authorization on GitHub itself.

References: [registering an app](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app),
[device authorization](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app),
[app permissions](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/choosing-permissions-for-a-github-app).

## Use

Connect a Project’s GitHub push remote and PR target branch in Project details. HTTPS and SSH
github.com remote formats are recognized; publication uses authenticated HTTPS with the account
connected in Cubit, independently of Git’s existing SSH or credential-manager identity.

After accepting implementation, open **Publish / Push updates** on the Work Item or in its
Conversation’s Pull request panel. Review the repository, branches, accepted SHA, commit list,
and changed-file summary. Publish the branch, then edit the PR title/description and create a
draft or open PR. A retry reconciles existing PRs before creating another one. A push is never
forced. Already-published updates can be pushed again safely if a previous response was lost.

Publication requires a clean workspace on its recorded branch at the latest accepted commit.
The preview lists commits since the recorded Work Item base. The Project’s chosen GitHub target
may differ from that base; GitHub computes the final PR comparison. Existing PRs can be linked
by number if their head repository and branch match the Work Item.

To protect publication credentials, Cubit disables local push hooks for its authenticated push,
disables HTTP redirects and Git tracing, and refuses Git URL rewrites. Run the Project’s checks
before publishing. GitHub branch protections and server-side rules still apply. Repositories
requiring workflow-file updates may require additional GitHub App permissions; these are not
requested by default.

Linked PRs refresh when opened, on focus, manually, and every minute while their view is visible.
Failed refreshes preserve the last saved result with its timestamp and an error. PR status never
automatically changes a Work Item’s Stage. This release supports one connected account and
same-repository PRs on github.com; forks and GitHub Enterprise Server are outside this release.

## Module boundaries and future ClickUp integration

| Folder                                                  | Responsibility                                                                         |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `src/main/integrations/github/`                         | Authentication, encrypted persistence, GitHub HTTP API, publication, PR reconciliation |
| `src/shared/integrations/github/`                       | Validated IPC commands and public result types; no credentials                         |
| `src/renderer/src/integrations/github/`                 | Account, Project binding, Work Item PR controls and publication preview                |
| `src/main/integrations/registerIntegrations.ts`         | Trusted IPC registration for integrations                                              |
| `src/renderer/src/integrations/IntegrationSettings.tsx` | Integration settings composition                                                       |

A future ClickUp integration belongs in sibling `clickup/` folders and gets its own service,
contracts, credential storage, and UI. Each integration links external IDs to Cubit Project and
Work Item UUIDs in its own persistence. A Work Item can therefore have both a GitHub PR and a
ClickUp task without either integration importing the other. Add explicit cross-integration
coordination at the application layer when the behavior is specified; do not add ClickUp
branches to GitHub commands or turn PR state into task lifecycle state.

GitHub data lives under the application’s `integrations/github/state.json`, separate from
provider credentials and Project state. Writes reuse `AtomicJsonFile`; credentials use Electron
OS encryption. Main owns all integration state; the renderer receives validated projections.
Deleting all saved data also deletes integration data, without touching Git repositories or
worktrees. Unlinking a Project never deletes its remote repository, branches, or PRs.
