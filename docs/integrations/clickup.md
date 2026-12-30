# ClickUp task source

## Setup

1. Start Cubit with `pnpm dev`. Open Settings → Integrations → ClickUp.
2. For individual/testing installations, get a personal API token from ClickUp Settings → Apps and connect it. Cubit resolves its authenticated user and stores the token with operating-system encryption, without a plaintext fallback. Disconnect clears local credentials; regenerate the token in ClickUp to revoke it at the provider. See the [approved authentication contract](clickup-authentication-contract.md). Distribution to other users requires a separately approved OAuth deployment.
3. Open a Project's settings, or select Connect ClickUp on its board. Select Add list below the connected Lists table. In the modal, paste the full ClickUp List URL or its numeric ID; separate multiple Lists with commas.
4. Select Add list. Cubit validates identity, available statuses, and reported permissions. A successful List read does not guarantee that every write is permitted; provider write failures remain visible. The table shows each List's name, ID, and imported task count. Removing a List requires review and preserves linked Work Items and history.
5. Status mappings contains one card per List. Save authorizes the selected status writes during explicit refreshes. Cubit then asks once per Project whether to send them right after each stage change as well, naming every mapped stage with its status. The answer is saved with the connection and can be changed there. Projects with older mappings are asked in ClickUp notices when a mapped update first waits. Unmapped events do nothing. The optional PR-comment permission remains shared across the Project; leave it off when using native GitHub linking.

A Project may use ClickUp and [GitHub Issues](github-issues.md) together with local Work Items. Each Work Item has at most one authoritative External Task. The Project's GitHub PR connection remains independent. A List feeds one Project; overlapping task membership across different Projects requires an explicit routing decision. Native task IDs prevent duplicates across refreshes, restarts, or account changes. Changing accounts preserves existing task ownership; reconnect the original account to continue its linked work.

## Native GitHub PR linking

Ask a ClickUp Workspace owner/admin with the appropriate GitHub repository access to configure ClickUp's GitHub Workspace integration and map the repository to the task's Space. Then create a PR through Cubit's existing review/publication flow. Its editable description preview includes `ClickUp: CU-<native-task-id>`.

ClickUp uses that reference to associate the PR with the task's native GitHub panel. The API does not establish whether association succeeded, so Cubit does not show a verified-native-link claim. For an existing PR, open its ClickUp task, select the GitHub panel, and use Add GitHub link. See [ClickUp's setup instructions](https://help.clickup.com/hc/en-us/articles/6305771568791-GitHub-integration).

If native integration is unavailable, explicitly enable the PR-comment fallback in Project settings. It posts the PR URL once and reconciles uncertain retries against existing comments. ClickUp may notify task assignees and watchers. Cubit never enables this fallback solely because a native link cannot be verified.

## Sync behavior

Refresh is explicit, through Refresh ClickUp board or Refresh task. With the Project's permission, a stage change sends its mapped status at once, without a refresh and without PR comments. Several quick changes send only the latest stage. An update reads the account, List, and task once, writes, and reads the result: five requests from the same budget. A failed update never changes the stage; it stays in the timeline and waits for Try again. There is no startup/focus polling, background sync, or closed-app service. Requests share the existing conservative budget and respect provider rate limits. The UI shows the last successful refresh and current, stale (after five minutes), pending, conflicting, failed, or disconnected state. Failed reads retain known values and never prove deletion.

ClickUp owns the linked title, priority, assignees, and business status. Cubit keeps the accepted Work Item description, specification input, lifecycle, and execution. The shared-description editor displays the cached ClickUp description; explicit uploads affect ClickUp, while the accepted local scope stays separate below. Changed remote descriptions become pending scope proposals with their baseline and accepted revision. Resolve one explicitly: attach it to the source Idea (Idea-backed Work Items) for specification amendment, review, and the existing impact/follow-up flow; create a follow-up draft Work Item (other Work Items); restore the previous description in ClickUp through a reviewed edit; or dismiss it. None of these changes accepted input or an active attempt. Remote Done/cancelled never accepts, starts, commits, merges, or deletes local work.

Edit the title, description, status, priority, assignees, and due date in one draft, then send them all with Upload ClickUp task changes. Approved commands are persisted before network access, survive restart, and show pending/error/conflict state. Retry approved edit reads current values before writing only changed fields, then reads again. A conflicting command must be discarded and reviewed again against fresh data. Unsubmitted editor drafts still use the existing tab-close guard.

Edit approval is bound to the exact task/account/List association, so a stale editor cannot update a replacement link. A task/Project refresh only applies mappings in that scope. Mapped writes use the previously confirmed status as their baseline, retain conflicting/offline commands, and never run over a pending user edit or a conflict. A failed mapped update of an earlier stage gives way to the update of the current one. Discarding a mapped command keeps the remote status for that lifecycle event.

Reassignment retains local work and asks whether to keep working or archive locally; execution still revalidates assignment, at most once every 30 seconds for follow-up Turns on the same Work Item. Movement, inaccessible/deleted tasks, destination changes, and account disconnect preserve local records. Unlink requires confirmation, retains the old association and pending commands as history, and leaves local work available. Original account/destination identities cannot silently retarget.

## Publish, link, or import

Open a local Work Item to preview publication or link an existing task by native ID. Project settings additionally support selecting several local Work Items for publication and importing an existing task without an Idea. Refresh never imports unreviewed tasks.

Publication previews show the title, portable scope content, separately recorded exclusions/criteria/accepted decisions when available, revision, authenticated account, destination, and optional same-List parent. Only reviewed Work Item data leaves Cubit; conversations are not copied. Linking/import previews show remote values and require explicit acceptance of metadata authority. Linking preserves existing accepted local scope; importing creates one draft with the reviewed initial description and starts no agent.

Before each create, Cubit persists an operation identity, immutable preview, and uncertain outcome on the Work Item. A stable marker in the generated description lets Reconcile publication search all accessible destination pages, including closed/archived tasks. Repeated/concurrent requests reuse the intent. Exactly one marker match can restore an association; zero/multiple matches require manual reconciliation and never trigger another create. Use a verified existing task ID to resolve ambiguity. If creation never reached ClickUp, manually create the task with the retained reviewed content/marker, then associate its ID. Partial batch successes remain published. No remote task is deleted to compensate failures.

`ClickUpReply.publications` exposes durable per-item outcomes; no second identity map is needed.

## Ideas, blockers, and delivery evidence

An Idea's created batch can be published from the Idea view; it opens the same reviewed publication flow with the batch's unpublished Work Items selected. After publication, Cubit links each accepted code blocker as a ClickUp dependency once both tasks exist. It checks the task's existing dependencies before adding one, records each edge outcome on the blocked task, and Link missing blockers retries only failed or missing edges. Execution readiness still uses accepted prerequisite code and Git base evidence, never ClickUp links.

After an implementation is accepted, the Work Item's ClickUp delivery card previews delivery evidence (accepted commit, latest check counts, recorded PR, optional business status) and posts it as one marked comment. An uncertain post is retried by scanning for its marker, so it is not duplicated. A selected status is applied through the normal reviewed edit, with conflict detection. Nothing is merged, accepted, or closed automatically.

## Manual acceptance test

Use a disposable ClickUp List and task, and a test GitHub repository for external writes.

1. Connect and select the List. Preview and import an existing task in Project settings, confirming remote metadata ownership. Exactly one draft should appear; repeat linking must not duplicate it. Refresh and restart: no agent starts.
2. Open the Work Item. Check the ClickUp source label, assignee, priority, due date, title, formatted description, and external status. Edit the title and description, blur both fields, and confirm ClickUp remains unchanged. Upload explicitly and verify the result in ClickUp. Edit again and close the editor: check Upload, Discard, and Cancel, including a failed upload that retains the draft.
3. Make a draft edit in Cubit; independently change the same task in ClickUp. Refreshing must retain the draft, and uploading must report a conflict. Discard deliberately to load current content before retrying.
4. Set a lifecycle/status mapping, save it, allow sending right away, then start the relevant development stage. Verify the ClickUp status updates without a refresh. Change the status in ClickUp directly: Cubit's development stage must remain unchanged.
5. Unassign the task and refresh: its local Work Item and accepted scope remain, and a notice asks for a decision. Starting another turn must be blocked until resolved. Change its remote description and status to Done: a scope proposal appears without changing accepted scope or lifecycle.
6. Keep working on the reassigned task and verify another turn is possible. Stop active work, archive it locally, refresh, and verify it is hidden from the board without being reimported. Restore it through ClickUp notices.
7. Revoke access or disconnect the network. Refresh/startup must show a recoverable error and retain existing work. Reconnect and refresh to recover. Manual refresh must not bypass a displayed request-budget pause.
8. Configure native GitHub integration as above. Accept implementation, review/push, and create a PR whose preview includes the task reference. Verify the PR appears in the ClickUp task's native GitHub panel. Cubit does not merge it automatically.
9. Optional fallback: enable PR comments, link a PR, and verify exactly one ClickUp comment after repeated refreshes.

Automated checks: `pnpm check` and `pnpm build`. Focused suites: `node --test tests/main/integrations/clickup/clickup.test.ts tests/main/integrations/clickup/clickupPublication.test.ts tests/main/integrations/taskSources/publicationDescription.test.ts`, and `pnpm exec playwright test e2e/taskSources.spec.ts --grep ClickUp`. The publication journey uses the real service and persistence with fake HTTP and credential encryption, without contacting real ClickUp/GitHub accounts.

## POC limits

- List selection accepts copied List URLs or numeric IDs; there is no Workspace/Space browser yet.
- ClickUp documents no atomic edit precondition. A remote edit between the final read and write can still race; Cubit detects baseline conflicts and sends only edited fields.
- Unavailable task responses do not reliably distinguish deletion from lost permission, so local data is retained.
- Live Markdown round trips and native GitHub association require acceptance testing with your configured account.
- OAuth distribution, Cubit team accounts, custom-field editing, attachment/full-comment sync, and time tracking are outside this PR.

The current implementation scope is recorded in [the publication plan](clickup-publication-plan.md); the [original integration plan](clickup-plan.md) records earlier behavior superseded here.
