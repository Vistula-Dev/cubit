# 4: Connect ClickUp to existing Work Items

Revision: 2. Status: approved by the user for ClickUp publication on 24 October 2026.
Source: [Create Task Maker](https://app.clickup.com/t/869fm11km).
Specifications: [C](../03-clickup-publication-and-sync.md).

## What to build

Existing local Work Items can connect to ClickUp, publish or link/import tasks, and reconcile ordinary metadata without requiring the new Idea feature.

Combine the desktop authentication decision, Project destination selection, safe publication/reconciliation, existing-task link/import, field authority, and explicit refresh/pending edit/conflict handling.

## Acceptance criteria

- [ ] Within this task, investigate and obtain approval for a deployable desktop authentication contract before implementing credentials/connection code; never embed a production secret or assume this chat's connector ships in Cubit.
- [ ] Select one Project task-tracker binding independently from GitHub; validate identity, destination permissions, available statuses, and secret redaction.
- [ ] Preview and publish existing Work Items, or link/import existing remote tasks, without requiring an Idea or duplicating a remote record.
- [ ] Persist stable associations and publication intent/outcomes; reconcile timeout-after-create and concurrent/repeated local requests before retrying. Ambiguity requires manual resolution; partial success is retained.
- [ ] At linking, review initial values and establish remote authority for ordinary title/priority/assignee/business status while Cubit keeps execution and accepted scope authority.
- [ ] Manual refresh and approved outbound edits show timestamps, stale/error/conflict states, and durable offline pending commands; read/compare before write and re-read afterwards without promising unsupported atomic conflict prevention.
- [ ] Keep business status separate from Cubit Stage. Inbound Done/cancelled/deleted content must not accept, start, commit, merge, delete local work, or mutate active goals.
- [ ] Detect changed descriptions and retain them as pending proposed content; full spec-aware adoption arrives in task 5. Until then do not forward them into execution.
- [ ] Preserve local state across remote movement, deletion, unlink, auth failure, and destination changes. Do not delete published tasks to compensate failures.
- [ ] Provide narrow publish/link/refresh operations for task 5 to add specification context and delivery evidence, using existing Work Items for a complete standalone demonstration.

## Blocked by

None. Can start independently using current Project/Conversation/Work Item behavior.

## Human decision within this task

Authentication is a decision/checklist step inside this task, not a separate task. Record approved mode, audience, credential handling, redirects/infrastructure if applicable, and revocation before connection implementation.

## AI implementation and continuation guide

Inspect explicit integration composition, the existing GitHub publication/identity/reconciliation patterns, native credential redaction in Provider settings, AtomicJsonFile/PersistenceService, Project/Work Item contracts, and integration UI. Reuse architecture patterns, not GitHub-specific task semantics.

Work through these checkpoints inside this single task; do not create more tracker subtasks:

1. Investigate official ClickUp desktop authentication options and produce a concrete supported contract, including audience, secret ownership, redirects/infrastructure, and revocation; obtain human approval before credential/connection implementation.
2. Implement Project connection identity/destination selection and safe credential lifecycle independently from GitHub.
3. Use current Work Items to implement publication preview, durable intent/identity mapping, partial-outcome recovery, and uncertainty reconciliation.
4. Support existing-task linking/import with explicit field ownership and no mandatory Idea or duplicate remote creation.
5. Add explicit refresh and reviewed metadata edits with pending/offline/conflict states; retain external description edits as proposals without forwarding them to active execution.
6. Verify wrong identity, timeouts/races, malformed remote data, deletion/movement/disconnect, and inbound status isolation through the integration's public contract and a user journey.

At each checkpoint, add or update an externally observable behavioral test and run the relevant focused checks before continuing. Finish with repository-required formatting, lint/type validation, affected tests, and the complete user journey; report the exact checks and any unresolved failures. Do not mark this task complete on scaffolding, schemas, or a successful agent Turn alone: every acceptance criterion and its integrated UI/API behavior must work.

If execution needs another session, retain a concise checkpoint tied to this same task: current objective and accepted decisions, branch/base/HEAD and dirty state, completed criteria, changed entities, exact checks/results, blockers and failed approaches, next concrete action, and completion criteria. The next session must inspect current repository/Git state before trusting the checkpoint. Preserve source/method/input revisions, do not replay already successful external mutations, and do not turn a human-review checkpoint into an invented approval. A checkpoint is continuity evidence, not a new task or an automatic execution permission.

## Validation

Fake-transport/main-command tests for credentials, wrong identity, inaccessible destinations, timeout-after-create, ambiguous reconciliation, import/link uniqueness, offline edits, races, and status isolation; Electron connect → publish/link → refresh/conflict flow against fake services.

## Ownership and limits

Own ClickUp identity, credential lifecycle, Project binding, task associations, publication outcomes, metadata refresh, and pending remote content. Independent of new Idea records, selected skill machinery, and new code-blocker logic. No Jira, background sync, distributed claims, strict remote exactly-once guarantee, or unapproved packages.

These are intentionally larger work packages at the user's request. Keep the listed work as internal implementation/checkpoint steps, not another set of tracker subtasks. Read the linked specification for detail, preserve its criteria, and coordinate shared contracts with parallel owners. Run focused behavioral checks and Prettier on changed files. Add no package without permission. When assigned for implementation, complete this task within the repository's execution and approval rules; task creation itself does not start a Run or authorize deployment/publication.
