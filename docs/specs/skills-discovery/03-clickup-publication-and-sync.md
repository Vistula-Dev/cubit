# Specification C: Optional ClickUp publication, linking, and controlled synchronization

Revision: 1. Date: 24 October 2026. Status: approved for planning/publication; desktop authentication decision gates connection implementation.
Source: the agreed design discussion and [Create Task Maker](https://app.clickup.com/t/869fm11km).
Delivery order: after a usable local flow; preparation can proceed independently.

## Problem Statement

Local Work Items cannot currently coordinate with a team's external task tracker. Blindly copying task state would create competing authorities, lose remote edits, and let external changes alter active execution goals. Publishing a batch can partially succeed, so a retry must not duplicate already-created tasks.

## Solution

Add an optional ClickUp task-tracker connection per Project, independent from GitHub code publication. Support explicit publication/linking first, then manual refresh and reviewed field updates. Preserve Cubit as authority for specifications and execution; ClickUp owns linked ordinary task metadata. Treat external scope edits as proposals requiring review.

## User Stories

1. As a project owner, I want to select one task tracker and destination, so that publication targets are predictable.
2. As a project owner, I want ClickUp task tracking alongside GitHub PR delivery, so that existing code publication remains useful.
3. As a project owner, I want connection identity and credential failures visible, so that I can resolve access problems.
4. As a creator, I want to preview the task content leaving Cubit, so that personal discussion is not accidentally published.
5. As a creator, I want to publish selected local Work Items, so that my team can track the agreed work.
6. As a creator, I want publication retries to reconcile uncertain outcomes, so that timeouts do not duplicate tasks.
7. As a creator, I want a task published once even when two local requests overlap, so that UI races cannot duplicate it.
8. As a creator, I want to link an existing ClickUp task, so that incoming work is not recreated remotely.
9. As a creator, I want to import a task into the normal Work Item flow without an Idea, so that already-defined work can start directly.
10. As a creator, I want renamed/moved remote tasks to retain their identity association, so that links do not depend on titles.
11. As a teammate, I want relevant requirements and decisions available in the remote description, so that local-only links are not required to understand the task.
12. As a creator, I want remote title, priority, assignee, and business status refreshed separately from Cubit Stage, so that both remain meaningful.
13. As a creator, I want Cubit edits to remote-owned fields marked pending until confirmed, so that offline work is not misrepresented as saved.
14. As a creator, I want conflicting remote changes shown before overwriting, so that teammates' edits are preserved.
15. As a creator, I want external scope changes reviewed explicitly, so that active agents keep their accepted goal.
16. As a creator, I want remote deletion or disconnection to preserve local work, so that tracking failures cannot destroy code or evidence.
17. As a creator, I want supported ticket blockers published, so that sequencing is visible to the team.
18. As a creator, I want delivery summaries and PR references published deliberately, so that team status can reflect actual evidence.
19. As a creator, I want completion/cancellation from the tracker distinguished from Cubit acceptance, so that remote status cannot bypass review.

## Implementation Decisions

### C1. Scope and authentication gate

One primary task-tracker binding per Project; GitHub remains a separate code-host binding. Store opaque service IDs independently from Cubit UUIDs, and implement ClickUp in its own integration boundary. Extract shared tracker abstractions only when actual shared behavior exists; do not build a Jira adapter now.

The desktop authentication mode must be selected and approved before the connection slice. ClickUp documents personal tokens for personal use and OAuth for integrations used by others. Investigate desktop redirect/secret handling, installation requirements, and deployment ownership, and record a concrete supported mode. No production secret may be embedded in Electron. Do not assume this chat's connector is available in the shipped app. No package addition is preauthorized.

### C2. Ownership and linking

Local fields are authoritative before linking. At linking, review initial values and explicitly establish field authority. ClickUp owns ordinary linked title, priority, assignee, and business status. Cubit edits to these fields are commands to ClickUp; cached remote values have freshness/provenance and are not another authority.

Cubit owns Idea content, reviewed specification, accepted execution inputs, Stage/Run state, checks, workspace, permissions, and human decisions. Git/the code host own actual commit/PR state. Remote task description changes that affect scope are separate proposed inputs, not direct writes to accepted content.

Initial mapping is one executable Work Item to one remote task, with optional same-destination parent grouping chosen at publication. Do not require a matching remote type for every Cubit entity. Linking rejects duplicate associations and cross-account/destination mismatches.

### C3. Publication and usable remote context

Preview title, scope, exclusions, criteria, relevant decisions, specification revision identity, destination, and chosen task hierarchy. Include the necessary bounded context as rendered content accessible in ClickUp; do not depend on local filesystem links. Identify generated content and its revision. Do not copy full transcripts or credentials.

Persist an operation identity and per-task outcomes before external mutations. Include a stable Cubit publication marker in generated task content for reconciliation. Reconcile returned IDs or searchable markers before retrying uncertain creation. If evidence is ambiguous or missing after an uncertain result, require manual reconciliation rather than claim exactly-once behavior the provider cannot guarantee. Retain successful work when another task or dependency fails.

### C4. Refresh, edits, and conflicts

Start with explicit refresh and approved outbound changes. Show last successful refresh and distinguish current, stale, pending, conflicting, failed, and disconnected states. Refresh failures retain known values and never prove a remote task was deleted.

For edits, compare against the last confirmed relevant field values, then read before writing. Do not claim strict atomic compare-and-set unless the provider contract supports it. Minimize changed fields, perform a post-write read, and surface detected races. Offline edits remain pending; reconnect compares current remote state before applying. Do not silently overwrite task descriptions from stale snapshots.

Remote movement/deletion/unlinking preserves local records and workspace. Rebinding destinations requires explicit review of linked work; historical bindings remain identifiable. No destructive remote rollback or deletion is used to compensate publication failures.

### C5. Scope proposals and status

An external description change creates a pending scope proposal with the accepted revision and changed content. Human choices: reject/reconcile outward, amend and adopt through the specification impact flow, or create follow-up work. Do not forward arbitrary remote text as execution instructions. A paused active attempt keeps its old input; changed scope requires a new attempt.

Display team business status separately from Cubit execution state. Initial outbound delivery updates are explicit reviewed actions using selected available status mappings. Inbound Done/Cancelled never accepts implementation, commits, deletes worktrees, marks PRs merged, or automatically starts work.

### C6. Dependencies and delivery evidence

Publish supported blocker edges once remote IDs are known. Persist dependency-link failures independently from successful task creation and offer targeted retry. Local readiness continues to use accepted code/base evidence, not remote dependency labels.

Allow an explicit preview/update of delivery summary and actual PR links from existing code publication evidence. No automatic merge or task closure is implied by this action.

## Testing Decisions

Primary seam: the integration's public command/query/event contract with an injected fake ClickUp transport and real local persistence. Cover credentials redaction, destination validation, wrong-identity rejection, repeated requests, timeout-after-create, partial batch failures, marker reconciliation ambiguity, dependency-link retry, remote movement/deletion, stale reads, offline pending edits, concurrent field changes, and malicious scope text. Extend existing GitHub publication/reconciliation testing patterns without importing GitHub-specific logic. Electron tests cover connection selection, publication preview, link/import, refresh/conflicts, and scope review. Optional real-service smoke tests require a designated test destination and must not run as ordinary CI.

## Out of Scope

Jira implementation; simultaneous mirroring into several task trackers; background webhooks/polling; distributed execution claiming; shared Cubit cloud state; automatic scope adoption; strict remote exactly-once guarantees without provider support; arbitrary custom-field editing; remote destructive rollback; full transcript publication.

## Further Notes

Official provider evidence checked on 24 October 2026:

- [Authentication](https://developer.clickup.com/docs/authentication): personal tokens and OAuth have different intended use.
- [Create Task](https://developer.clickup.com/reference/createtask): task creation supports descriptions and same-List parent relationships.
- [Add Dependency](https://developer.clickup.com/reference/adddependency): tasks can wait on or block another task.
- [Update Task](https://developer.clickup.com/reference/updatetask): selective task updates are available; custom-field writes use a separate operation.

Provider field/version guarantees, rate limits, and final desktop OAuth feasibility still require the prerequisite decision. Public API availability does not mean every workspace enables identical features.
