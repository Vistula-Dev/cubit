# ClickUp task source

## Setup

1. Start Cubit with `pnpm dev`. Open Settings → Integrations → ClickUp.
2. Get a personal API token from ClickUp Settings → Apps and connect it. Cubit uses the token's user as “me”; it stores the token with operating-system encryption. OS encryption must be available.
3. Open a Project's settings, or select Connect ClickUp on its board. Paste the full ClickUp List URL or its numeric ID; separate multiple Lists with commas.
4. Select Connect and import tasks. Cubit validates the Lists, saves the Project connection, and refreshes assigned work. The connection summary shows the selected List names and imported task count.
5. Optional status updates and PR comments contains mappings for planning, implementing, review, and completed. Save sync options authorizes the selected automatic writes. Unmapped events do nothing; importing tasks requires no mappings. Keep the comment fallback off when using native GitHub linking.

Only one task source can be selected per Project. Local Work Items and the Project's GitHub connection remain available. A List feeds one Project; overlapping task membership across different Projects requires an explicit routing decision. Native task IDs prevent duplicates across refreshes, restarts, or account changes. Changing accounts preserves existing task ownership; reconnect the original account to continue its linked work.

## Native GitHub PR linking

Ask a ClickUp Workspace owner/admin with the appropriate GitHub repository access to configure ClickUp's GitHub Workspace integration and map the repository to the task's Space. Then create a PR through Cubit's existing review/publication flow. Its editable description preview includes `ClickUp: CU-<native-task-id>`.

ClickUp uses that reference to associate the PR with the task's native GitHub panel. The API does not establish whether association succeeded, so Cubit does not show a verified-native-link claim. For an existing PR, open its ClickUp task, select the GitHub panel, and use Add GitHub link. See [ClickUp's setup instructions](https://help.clickup.com/hc/en-us/articles/6305771568791-GitHub-integration).

If native integration is unavailable, explicitly enable the PR-comment fallback in Project settings. It posts the PR URL once and reconciles uncertain retries against existing comments. ClickUp may notify task assignees and watchers. Cubit never enables this fallback solely because a native link cannot be verified.

## Sync behavior

Board polling starts at 30 seconds while Cubit is open, with startup/focus refresh and manual Refresh ClickUp board / Refresh task controls. All operations share a conservative budget and honor ClickUp rate-limit responses. Failures increase the polling interval, up to 30 minutes; large paginated discoveries resume after budget pauses. Manual refresh uses the same limits. No syncing continues after Cubit exits.

ClickUp owns task title, Markdown description, and external status. The task's explicit Save to ClickUp and Update status controls publish those edits. Drafts survive detected conflicts; use Reload current content / discard draft to adopt the latest content. External statuses remain separate from Cubit's development lifecycle. Cubit completion means human acceptance, independently of PR merge.

Confirmed unassignment removes an untouched imported task. Once a task has deliberate local input, a conversation, plan, run, or workspace, Cubit preserves it and shows an in-app notice. Choose Keep working or stop the agent and archive it locally. Archived work retains its history and can be restored through ClickUp notices. Assignment is checked again before agent execution. A task that may be deleted or inaccessible is marked unavailable; failed network/authentication requests never justify deletion.

Disconnecting the account or Project source preserves local history and blocks further execution for linked tasks until their original connection is restored. API failures are shown in ClickUp notices; successful local development never depends on an automatic status write succeeding.

## Manual acceptance test

Use a disposable ClickUp List and task, and a test GitHub repository for external writes.

1. Connect and select the List. Assign its task to yourself. Refresh the board: exactly one draft Work Item should appear. Refresh again and restart Cubit: the same Work Item remains, with no agent started.
2. Open the Work Item. Check assignee, priority, due date, title, Markdown description, and external status. Edit the title and Markdown description, save, and verify the result in ClickUp.
3. Make a draft edit in Cubit; independently change the same task in ClickUp. Saving in Cubit must report a conflict and retain the draft. Reload deliberately before retrying.
4. Set a lifecycle/status mapping, save it, then start the relevant development stage. Verify the ClickUp status updates. Change the status in ClickUp directly: Cubit's development stage must remain unchanged.
5. Unassign an untouched imported task and refresh: its local Work Item disappears. Reassign it and start planning. Unassign it again and refresh: its history remains and a notice asks for a decision. Starting another turn must be blocked until resolved.
6. Keep working on the reassigned task and verify another turn is possible. Stop active work, archive it locally, refresh, and verify it is hidden from the board without being reimported. Restore it through ClickUp notices.
7. Revoke access or disconnect the network. Refresh/startup must show a recoverable error and retain existing work. Reconnect and refresh to recover. Manual refresh must not bypass a displayed request-budget pause.
8. Configure native GitHub integration as above. Accept implementation, review/push, and create a PR whose preview includes the task reference. Verify the PR appears in the ClickUp task's native GitHub panel. Cubit does not merge it automatically.
9. Optional fallback: enable PR comments, link a PR, and verify exactly one ClickUp comment after repeated refreshes.

Automated checks: `pnpm check` and `pnpm exec electron-vite build`. The ClickUp regression suite is `pnpm exec jest --runInBand tests/clickup.jest.ts`; it uses fake HTTP responses and encrypted test credentials, without contacting real ClickUp/GitHub accounts.

## POC limits

- List selection accepts copied List URLs or numeric IDs; there is no Workspace/Space browser yet.
- ClickUp documents no atomic edit precondition. A remote edit between the final read and write can still race; Cubit detects baseline conflicts and sends only edited fields.
- Unavailable task responses do not reliably distinguish deletion from lost permission, so local data is retained.
- Live Markdown round trips and native GitHub association require acceptance testing with your configured account.
- OAuth distribution, Cubit team accounts, custom-field editing, attachment/full-comment sync, and time tracking are outside this PR.

The confirmed scope and API sources are recorded in [the plan](clickup-plan.md).
