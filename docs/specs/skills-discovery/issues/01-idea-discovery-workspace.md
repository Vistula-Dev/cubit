# 1: Build the Idea discovery workspace

Revision: 2. Status: approved by the user for ClickUp publication on 24 October 2026.
Source: [Create Task Maker](https://app.clickup.com/t/869fm11km).
Specifications: [A](../01-discovery-and-specifications.md).

## What to build

A user can develop an Idea personally or within a Project, reconcile several Conversations, and produce a human-reviewed specification.

Combine personal Ideas, safe advisory Conversations, Project attachment, focused research/design Conversations, source-linked findings/decisions, and manually editable versioned specifications in one complete workspace.

## Acceptance criteria

- [ ] Persist personal and Project Ideas, their main/focused Conversations, decisions, questions, and specification revisions under main authority; restore them and their tabs after restart.
- [ ] Derive a safe app-owned advisory directory for personal Ideas; enforce read-only runtime and external-side-effect boundaries without manufacturing a Project.
- [ ] Attach at most one existing Git-backed Project while preserving identity/history and safely changing provider sessions/context; attachment never starts execution.
- [ ] Keep findings/proposals distinguishable from human-confirmed decisions, with source navigation and unresolved disagreements.
- [ ] Draft, compare, and review exact specification revisions with stable requirement identities, acceptance criteria, constraints, and non-goals.
- [ ] Reject stale reviews and unresolved blocking questions. Editing reviewed content creates a draft and preserves historical accepted content.
- [ ] Support archive/reopen without destroying evidence; prevent Project reassociation once derived Work Items exist and prevent destructive cascading removal.
- [ ] Preserve direct Project/Work Item Conversations. Expose Idea/specification operations for task 3 without requiring the skills or tracker tasks.

## Blocked by

None. Can start independently using current Project/Conversation/Work Item behavior.

## AI implementation and continuation guide

Inspect ProjectService, ConversationService, CodexConversation, PersistenceService, the shared Conversation/Project validation contracts, workspace tab/session models, and the existing Conversation and Electron tests. Extend those seams; do not build a second conversation engine.

Work through these checkpoints inside this single task; do not create more tracker subtasks:

1. Establish Idea ownership and validated persistence/query/command behavior; prove personal creation and restoration without a Git Project.
2. Connect the existing advisory Conversation path to main-derived personal context, then add safe Project attachment/session handoff.
3. Expose focused Conversations and explicit source-linked findings/decision adoption, preserving disagreements.
4. Add manual specification drafting, stable requirements, revision comparison, and stale-safe human review.
5. Finish the Idea workspace/navigation/archive/reopen behavior and execute the complete user journey against the public contracts.

At each checkpoint, add or update an externally observable behavioral test and run the relevant focused checks before continuing. Finish with repository-required formatting, lint/type validation, affected tests, and the complete user journey; report the exact checks and any unresolved failures. Do not mark this task complete on scaffolding, schemas, or a successful agent Turn alone: every acceptance criterion and its integrated UI/API behavior must work.

If execution needs another session, retain a concise checkpoint tied to this same task: current objective and accepted decisions, branch/base/HEAD and dirty state, completed criteria, changed entities, exact checks/results, blockers and failed approaches, next concrete action, and completion criteria. The next session must inspect current repository/Git state before trusting the checkpoint. Preserve source/method/input revisions, do not replay already successful external mutations, and do not turn a human-review checkpoint into an invented approval. A checkpoint is continuity evidence, not a new task or an automatic execution permission.

## Validation

Main-command/persistence tests and fake-runtime policy/session tests; an Electron journey creates a personal Idea, discusses it, attaches a Project, adopts a focused finding, reviews a revision, and reopens it after restart.

## Ownership and limits

Own Idea/Conversation association, finding/decision, and specification revision behavior. Manual specification editing makes this independently demonstrable. Skill generation is task 3; arbitrary workflows, shared cloud state, and destructive deletion are excluded.

These are intentionally larger work packages at the user's request. Keep the listed work as internal implementation/checkpoint steps, not another set of tracker subtasks. Read the linked specification for detail, preserve its criteria, and coordinate shared contracts with parallel owners. Run focused behavioral checks and Prettier on changed files. Add no package without permission. When assigned for implementation, complete this task within the repository's execution and approval rules; task creation itself does not start a Run or authorize deployment/publication.
