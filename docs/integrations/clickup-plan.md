# ClickUp integration plan

Status: confirmed by the user on 2026-10-22; implementation tracked in the ClickUp integration PR.

Historical plan: the [Work Item publication task](clickup-publication-plan.md) supersedes automatic import/polling, unassignment cleanup, and scope replacement with reviewed linking/import, explicit refresh, and retained scope proposals. See [current usage](clickup.md).

## Goal and scope

Deliver one PR adding a personal-use ClickUp task source to Cubit. Assigned tasks arrive as linked draft Work Items; the user can read and edit shared content, manage external status, and connect development activity back to ClickUp. Import never starts an agent.

A Project has zero or one task source, independently of GitHub repository integration. Local Work Items remain available. ClickUp is the first implementation; expose a small task-source contract around the agreed operations so another vendor can implement it later. Do not build Jira, Cubit accounts, team management, or a plugin framework.

## Connection and routing

- Authenticate with a personal token, stored with Electron secure encryption using the existing provider credential pattern. Keep secrets in the main process and out of logs and renderer snapshots.
- Resolve the authenticated ClickUp user; assignment filtering uses that identity, not a future Cubit account.
- Select Lists per Project. A List feeds at most one Project. Flag cross-Project task routing conflicts for the user rather than duplicating work.
- Use native external task identity, independent of assignee, and retain one linked Work Item per task. Deduplicate tasks returned from multiple Lists and preserve links across restarts.
- Fetch every page, include subtasks and tasks in multiple Lists, and retain closed tasks in reconciliation so completion is not mistaken for removal.

## Content and development authority

- ClickUp owns shared title and description. Cubit displays a cached remote snapshot and writes explicit edits back. Show assignees, priority, due date, external status, and a link to the task.
- Cubit owns plans, conversations, runs, workspaces, and its existing development lifecycle. External status changes never advance this lifecycle or start execution.
- Before saving shared content, fetch current content and compare against the editing baseline. Surface detected conflicts and send only edited fields. Preserve failed drafts for retry. The API documents no atomic concurrency precondition, so a remaining read/write race must be disclosed.
- Verify Markdown read/edit round trips before accepting description editing; do not silently flatten unsupported content.

## Assignment changes and unavailable tasks

- Automatically remove a confirmed unassigned/reassigned Work Item only when it has no conversation, plan, run, workspace, or deliberate local development input. Importing, viewing, and refreshing do not count as progress. Never delete the ClickUp task as part of local cleanup.
- Preserve progressed Work Items. Create a persistent in-app notice and item warning with Keep working and Stop and archive locally actions. Require a decision before another run; do not cancel a running agent automatically.
- Revalidate assignment before starting an agent. If validation fails, pause startup. A retained decision must not bypass a later detected assignment change.
- A task missing from a List query is not proof of unassignment or deletion. Reconcile it directly. When inaccessible, mark unavailable, retain local work, and pause automatic writes. Network/authentication errors never trigger destructive cleanup. Only explicit remote evidence may justify deletion cleanup.
- Removing a List, disconnecting, or switching vendors must not masquerade as remote deletion or destroy existing work. Existing links remain identified by their original source and do not silently retarget.

## Refresh and external updates

- Poll while Cubit is open, initially every 30 seconds; also refresh at startup and on return to the app. Provide manual task and board refresh. No closed-app service or webhook relay.
- Share a request budget per token across Projects and operations. Coalesce overlapping refreshes, bound requests, respect rate-limit/reset responses, and back off to much slower polling when needed. Manual refresh observes the same limits and displays the next available retry rather than bypassing them.
- Refreshes must finish successfully across relevant pages before inferring absence. Coordinate import and identity persistence so partial failures/restarts cannot create duplicates.
- Configure optional mappings per List for planning started, implementation started, review started, and Work Item completed. Unmapped events do nothing. Completion means Cubit's human acceptance, not PR merge. Validate target statuses and surface invalid mappings.
- Enabling a mapping explicitly authorizes its automatic external writes. Explicit manual saves authorize their own writes. Keep GitHub publication approval intact. Surface failed writes; do not silently claim success or replay obsolete status changes.

## Preferred native PR linking

ClickUp documents native automatic association when a supported task reference is present in new GitHub activity. A Workspace owner/admin must connect GitHub, attach the repository, and map it to the task's Space. This integration is available on all ClickUp plans.

Proposed approach for final confirmation: add `ClickUp: CU-<native-task-id>` to the existing PR description preview, preserving the user's content and GitHub approval flow. ClickUp performs the native association. Do not add status suffixes: Cubit's configured mappings own its automatic status writes.

For existing PRs, offer an explicit previewed description update, or guide the user to ClickUp's manual GitHub-link action. Validate whether a description edit triggers association during live testing. Do not silently mutate an already linked PR.

No public API endpoint for creating or verifying this native association has been established. Display reference preparation/publication separately from verified native association; do not claim success based solely on adding text. A once-per-PR comment containing its URL is an explicitly enabled fallback, never an automatic response to an unverifiable native link. Comments may notify watchers/assignees. Reconcile ambiguous retries to avoid duplicate comments.

## Implementation slices in one PR

1. Connection and first import: validated task-source contracts, secure credentials, Project/List settings, authenticated identity, paginated discovery, durable unique links, and draft Work Item creation. Test restart/partial failure and multi-List deduplication.
2. Safe reconciliation: polling budget/backoff, task/board refresh, confirmed unassignment cleanup, progressed-item notices/actions, unavailable states, and execution-start validation. Test partial pagination, authentication/network failure, reassignment, preservation, and concurrent refresh/start behavior.
3. Shared task management: remote content display/editing, conflict handling, separate external status, optional event mappings, explicit authorization, and surfaced failures. Test content conflicts and invalid mappings without changing the local lifecycle.
4. Native PR references: extend existing PR preview/publication, setup guidance, explicit handling for existing PRs, and opt-in comment fallback. Test reference deduplication, GitHub approval preservation, and uncertain comment retries. Validate native linking live with a configured account.

Reuse the integration registration, trusted IPC/schema validation, atomic persistence, credential storage, existing Work Item lifecycle, and GitHub PR models. Keep authority in the main process; do not duplicate lifecycle state in integration storage. Reach shared contracts, preload, registration, persistence, Project/Work Item settings and views, lifecycle/start hooks, PR preview, tests, and documentation as needed. Add no dependencies without permission.

Run explicit Prettier on every changed file, targeted behavioral tests, then repository checks. Live acceptance: assignment imports once; content edits round-trip; configured statuses update; reassignment cleans only untouched work and warns for progressed work; rate limits back off; a created PR appears in ClickUp's native GitHub panel.

## Exclusions

Jira implementation, OAuth distribution, Cubit accounts/team assignment, custom-field editing, attachment synchronization, full comment synchronization, time tracking, workflow customization, deployments, releases, and a general notification platform. Add only the persistent notices needed by this integration.

## Primary API references and limits

- [Authentication](https://developer.clickup.com/docs/authentication): personal tokens for individual/testing use; OAuth for broader applications.
- [Get Authorized User](https://developer.clickup.com/reference/getauthorizeduser) and [Get Tasks](https://developer.clickup.com/reference/gettasks): identity, assignee filters, pagination, subtasks, multi-List inclusion.
- [Rate limits](https://developer.clickup.com/docs/rate-limits): per token; currently 100 requests/minute on Free/Unlimited/Business, 1,000 on Business Plus, and 10,000 on Enterprise/Enterprise Plus.
- [Get Task](https://developer.clickup.com/reference/gettask): direct reconciliation; no established reliable distinction between deletion and lost access.
- [Update Task](https://developer.clickup.com/reference/updatetask): content/status edits; endpoint specifies `markdown_content`; no documented atomic edit precondition.
- [GitHub integration](https://help.clickup.com/hc/en-us/articles/6305771568791-GitHub-integration): native linking/setup and task-reference formats.
- [Create Task Comment](https://developer.clickup.com/reference/createtaskcomment): fallback PR URL; assignee/watcher notification behavior.

Documentation checked 2026-10-22. No live ClickUp/GitHub mutations or credential tests performed during planning.
