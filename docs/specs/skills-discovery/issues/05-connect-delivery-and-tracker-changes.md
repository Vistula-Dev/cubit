# 5: Connect delivery and change review to ClickUp

Revision: 2. Status: approved by the user for ClickUp publication on 24 October 2026.
Source: [Create Task Maker](https://app.clickup.com/t/869fm11km).
Specifications: [B](../02-skills-and-local-delivery.md), [C](../03-clickup-publication-and-sync.md).

## What to build

The new local feature flow and external tracker work as one traceable experience, including usable remote context, blockers, delivery evidence, and reviewed scope changes.

Join the completed local journey to ClickUp: publish accepted specification context and selected task batches, synchronize supported dependencies/delivery summaries, and reconcile external scope proposals through local change review.

## Acceptance criteria

- [ ] Preview/publish generated Work Item batches with accepted objective, criteria, exclusions, relevant decisions, spec revision, and chosen hierarchy; remote context must be usable without local filesystem links or full transcripts.
- [ ] Reuse task 4's durable publication/linking operations instead of introducing another authoritative remote-task map or duplicate create flow.
- [ ] Publish directional blocker links after remote IDs exist; retain edge failures separately and retry missing edges without recreating successful tasks.
- [ ] Keep local execution readiness dependent on actual prerequisite code and Git base evidence rather than remote task/dependency labels.
- [ ] Preview explicit outbound accepted-result/check/PR evidence and mapped business-status updates; no implicit acceptance, merge, or remote closure.
- [ ] Turn external description changes into source-linked proposals against the accepted input; support reject/reconcile, amend/review/adopt, or follow-up through task 3's impact behavior.
- [ ] Never insert new remote scope into an active goal: preserve files and prior attempt/input and use the reviewed continuation/new-attempt rules.
- [ ] Prove the complete integrated journey while preserving independent local use, existing incoming Work Items, all human gates, and failure recovery.

## Blocked by

- [3: Turn specifications into executable local work](03-specifications-to-local-delivery.md)
- [4: Connect ClickUp to existing Work Items](04-clickup-work-item-integration.md)

## AI implementation and continuation guide

Inspect the accepted-context/dependency/change-review contracts delivered by task 3, ClickUp publication/link/refresh contracts from task 4, and existing GitHub accepted-result/check/PR evidence. Reuse those authorities and mappings rather than adding another coordinator.

Work through these checkpoints inside this single task; do not create more tracker subtasks:

1. Join generated local batches to existing ClickUp publication using stable identities and useful accepted spec/decision context in the remote description.
2. Publish directional task blockers once remote IDs exist; persist/retry only failed edges and keep local code readiness independent.
3. Add reviewed delivery-summary/PR-evidence publication and explicit business-status mapping without implicit merge/acceptance/closure.
4. Route changed remote descriptions into local impact/adoption/follow-up review and preserve active inputs and files.
5. Exercise the full feature-to-delivery journey, including dependency partial failure, uncertain publication, and a remote scope edit during active work.

At each checkpoint, add or update an externally observable behavioral test and run the relevant focused checks before continuing. Finish with repository-required formatting, lint/type validation, affected tests, and the complete user journey; report the exact checks and any unresolved failures. Do not mark this task complete on scaffolding, schemas, or a successful agent Turn alone: every acceptance criterion and its integrated UI/API behavior must work.

If execution needs another session, retain a concise checkpoint tied to this same task: current objective and accepted decisions, branch/base/HEAD and dirty state, completed criteria, changed entities, exact checks/results, blockers and failed approaches, next concrete action, and completion criteria. The next session must inspect current repository/Git state before trusting the checkpoint. Preserve source/method/input revisions, do not replay already successful external mutations, and do not turn a human-review checkpoint into an invented approval. A checkpoint is continuity evidence, not a new task or an automatic execution permission.

## Validation

Electron/fake-ClickUp end-to-end journey from reviewed Idea through publication and an external scope edit; inject dependency-link partial failure and an edit during active implementation, assert targeted retries, preserved accepted inputs, correct PR evidence, and no duplicate tasks.

## Ownership and limits

Own only integration between tasks 3 and 4. Jira, background synchronization, arbitrary workflow graphs, team-hosted Conversation storage, stacked PRs, and automatic publication/acceptance remain excluded.

These are intentionally larger work packages at the user's request. Keep the listed work as internal implementation/checkpoint steps, not another set of tracker subtasks. Read the linked specification for detail, preserve its criteria, and coordinate shared contracts with parallel owners. Run focused behavioral checks and Prettier on changed files. Add no package without permission. When assigned for implementation, complete this task within the repository's execution and approval rules; task creation itself does not start a Run or authorize deployment/publication.
