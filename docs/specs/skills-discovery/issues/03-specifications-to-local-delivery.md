# 3: Turn specifications into executable local work

Revision: 2. Status: approved by the user for ClickUp publication on 24 October 2026.
Source: [Create Task Maker](https://app.clickup.com/t/869fm11km).
Specifications: [A](../01-discovery-and-specifications.md), [B](../02-skills-and-local-delivery.md).

## What to build

The complete local journey works: selected skills generate reviewed specifications and task proposals, then accepted work executes with correct context, prerequisites, and change handling.

Combine skill-driven specification generation, editable requirement-linked breakdowns, atomic Work Item batch creation, execution context handoff, code-dependency readiness, and specification impact/adoption.

## Acceptance criteria

- [ ] Generate/revise specification drafts from accepted decisions/evidence using the selected captured method; invalid or cancelled generation preserves existing artifacts and never approves them.
- [ ] Generate editable end-to-end task proposals with stable identities, criteria, scope exclusions, requirement/decision references, and blockers; support splitting/merging/removing proposals.
- [ ] Show coverage and explicit deferrals/gaps; reject cycles, self/dangling blockers, missing criteria, invalid revisions, and incompatible Project associations.
- [ ] After separate human spec/breakdown reviews and one Project attachment, atomically create one repeat-safe local batch; duplicate/concurrent requests reconcile rather than duplicate.
- [ ] Preserve Idea ownership and navigation to sources instead of binding the discovery Conversation to the first generated task. Batch creation starts no Run or workspace.
- [ ] Carry bounded accepted requirement/decision/specification context and method into existing per-item Planning and Implementation, including a fresh session; retain immutable historical execution inputs.
- [ ] Gate every implementation entry path on required prerequisite delivery and a committed base containing the required code; missing/stale evidence blocks safely. Do not silently rebase, fetch, merge, or publish.
- [ ] Review changed-spec impact: explicitly adopt into unstarted work, invalidate superseded plans, preserve active scope/history, and create a new attempt or follow-up for changed accepted scope.
- [ ] Preserve existing model selection, one-active-Run, human acceptance/publication gates, and manual/incoming Work Items without an Idea.

## Blocked by

- [1: Build the Idea discovery workspace](01-idea-discovery-workspace.md)
- [2: Build skill presets and runtime integration](02-skills-and-prescribed-workflow.md)

## AI implementation and continuation guide

Inspect the Idea/specification operations delivered by task 1 and preset/native-dispatch contracts from task 2, then Conversation promotion, startPlanning/acceptPlanning, Work Item persistence/timeline, ProjectService workspace creation, and existing fake-runtime/Git lifecycle tests.

Work through these checkpoints inside this single task; do not create more tracker subtasks:

1. Consume the delivered Idea/method contracts to generate specification drafts with provenance and schema validation; retain earlier drafts on errors or cancellation.
2. Implement requirement-linked editable breakdown proposals with coverage, blocking edges, and deterministic invalid-graph/stale-revision checks.
3. Create the approved local Work Item batch atomically with stable operation identity and navigable source associations; prove duplicate/concurrent create safety.
4. Project immutable accepted input and selected skills into existing Planning/Implementation, while preserving direct/manual work without an Idea.
5. Apply blocker and Git-base readiness checks at every start/resume route that can bypass them; preserve one-active-Run and publication authority.
6. Add reviewed specification-change impact/adoption, active-scope preservation, new-attempt/follow-up rules, and finish the complete local flow test.

At each checkpoint, add or update an externally observable behavioral test and run the relevant focused checks before continuing. Finish with repository-required formatting, lint/type validation, affected tests, and the complete user journey; report the exact checks and any unresolved failures. Do not mark this task complete on scaffolding, schemas, or a successful agent Turn alone: every acceptance criterion and its integrated UI/API behavior must work.

If execution needs another session, retain a concise checkpoint tied to this same task: current objective and accepted decisions, branch/base/HEAD and dirty state, completed criteria, changed entities, exact checks/results, blockers and failed approaches, next concrete action, and completion criteria. The next session must inspect current repository/Git state before trusting the checkpoint. Preserve source/method/input revisions, do not replay already successful external mutations, and do not turn a human-review checkpoint into an invented approval. A checkpoint is continuity evidence, not a new task or an automatic execution permission.

## Validation

One Electron local idea-to-Work-Item journey backed by main-command/fake-runtime tests; assertions for stale approvals, malformed artifacts, exactly-one atomic batch, source/input retention, scope changes during active work, and real temporary Git histories for blocker/base readiness.

## Ownership and limits

Own the join between Idea/specification and selected method, then existing governed execution. No external tracker dependency, unattended scheduler, stacked branches, fully offline completion redesign, or automatic acceptance.

These are intentionally larger work packages at the user's request. Keep the listed work as internal implementation/checkpoint steps, not another set of tracker subtasks. Read the linked specification for detail, preserve its criteria, and coordinate shared contracts with parallel owners. Run focused behavioral checks and Prettier on changed files. Add no package without permission. When assigned for implementation, complete this task within the repository's execution and approval rules; task creation itself does not start a Run or authorize deployment/publication.
