# Specification A: Personal and Project Ideas with reviewed specifications

Revision: 1. Date: 24 October 2026. Status: approved for implementation planning and publication on 24 October 2026.
Source: the agreed design discussion and [Create Task Maker](https://app.clickup.com/t/869fm11km).

## Problem Statement

Cubit can discuss repository work and promote one assistant response into one Work Item. A person exploring an idea before choosing a repository cannot use that flow. A feature involving several tasks has no durable home for its research, decisions, and reviewed specification. Copying chat responses into task descriptions loses provenance and makes later changes ambiguous.

## Solution

Provide an Idea that can start personally or within a Project. An Idea owns its objective, main discovery Conversation, focused Conversations, findings, decisions, questions, and specification revisions. Project attachment adds repository evidence without starting execution. Human review establishes a particular specification revision as the input for ticket generation.

## User Stories

1. As a creator, I want to start an Idea without a repository, so that early thinking does not require project setup.
2. As a creator, I want to start an Idea within a Project, so that discovery can use its repository context.
3. As a creator, I want my Idea and discussion restored after restart, so that exploration is durable.
4. As a creator, I want to rename and archive an Idea, so that I can organize unfinished thinking.
5. As a creator, I want to attach an existing Project later, so that general discovery can become grounded in code.
6. As a creator, I want attachment to preserve prior discussion, so that I do not lose the reasoning behind the idea.
7. As a creator, I want focused research and design Conversations, so that side investigations do not overwhelm the main discussion.
8. As a creator, I want findings to reference their source Conversation and messages, so that I can verify their evidence.
9. As a creator, I want to confirm or reject a proposed decision, so that agent suggestions do not become requirements by accident.
10. As a creator, I want conflicting findings to stay visible until resolved, so that one agent cannot silently settle a disagreement.
11. As a creator, I want unresolved questions alongside the specification, so that missing decisions remain apparent.
12. As a creator, I want a specification artifact distinct from chat, so that a feature has an editable, reviewable definition.
13. As a creator, I want to compare revisions and review an exact revision, so that approval has an unambiguous meaning.
14. As a creator, I want editing to preserve the reviewed revision, so that derived work remains explainable.
15. As a creator, I want source navigation from decisions and requirements, so that summaries do not replace evidence.
16. As a creator, I want separate specification review and ticket review, so that behavior and decomposition can be assessed independently.

## Implementation Decisions

### A1. Idea and Conversation ownership

An Idea has a stable identity, objective, title, archival state, optional Project association, and one main discovery Conversation. Additional focused Conversations belong to the same Idea. Existing direct Project and Work Item Conversations remain valid. Preserve one authoritative relationship for ownership and derive UI grouping from it.

The Electron main process owns records and validates mutations. Extend current persistence and workspace navigation patterns instead of creating renderer-owned state or a second conversation engine. Follow existing schema-version policy; do not build compatibility layers or silently reset user data.

### A2. Personal execution and Project attachment

Main derives an application-owned advisory directory for a personal Idea. It must not fall back to the home directory or accept a renderer-supplied execution path. Advisory runtime access is read-only, and existing external side-effect restrictions remain enforced. App-owned records can still be saved by main; the advisory agent does not write those files directly.

An Idea can associate with at most one Project in the initial version. Attachment validates an existing Git-backed Project, preserves identities/history, refreshes skill/context discovery, and makes repository evidence available to subsequent Turns. If the runtime cannot change a thread's directory safely, use a new provider session with explicit source context while preserving the durable Conversation. Do not silently resume an old directory-bound provider thread against a different repository.

Once Work Items derive from an Idea, reassociation to a different Project is unavailable. It never starts a Run, creates a worktree, writes repository documentation, or publishes remotely. Referenced Project removal must fail with an actionable message rather than cascade-delete Idea evidence.

### A3. Findings and decisions

Focused Conversations submit findings as proposals with source references. A human explicitly adopts a finding as a decision, rejects it, or leaves it unresolved. A summary is supporting context. Reconcile contributions in the main discovery surface; do not automatically broadcast all new messages into active agent contexts.

### A4. Specification revisions

A specification captures problem, intended behavior, requirements with stable identities, acceptance criteria, constraints, decisions, non-goals, evidence, and unresolved questions. It is distinct from a Work Item's Implementation Plan.

Users can initially draft/edit a specification manually; skill-driven generation is specified separately. Review applies to a specific revision, checked atomically to reject stale approval. Editing reviewed content creates a new draft. Unresolved questions explicitly marked as blocking prevent review; agents cannot clear that flag without a human decision. Nonblocking unknowns remain visible.

The workflow has separate human actions to review the specification, review/create its ticket breakdown, and accept per-item execution results. Review of a specification never invokes the existing command that accepts an Implementation Plan and starts implementation.

### A5. Retention and presentation

Reuse workspace tabs, splits, Mantine, theme tokens, and accessible controls. The Idea shows Conversations beside decisions/specification, with source navigation. Archival hides the Idea from default lists without destroying evidence or derived Work Items. Destructive Idea deletion is outside this version.

Do not prune discovery history when a child Work Item is accepted. Copies displayed elsewhere are projections; frozen historical inputs are identified by their revision.

## Testing Decisions

Use the main-process command/query/event contract as the primary seam. Extend existing persistence and Conversation lifecycle integration patterns. Use a fake runtime to assert derived directories, read-only access, explicit context handoff on Project attachment, and rejected side effects. Use a temporary Git repository for Project association. Add Electron user flows for personal creation, restart/reopen, attachment, focused findings, and reviewing a stale versus current specification revision. Assert externally observable behavior, not internal React state or private helper calls.

Each implementation slice includes its behavioral check. Preserve current Project/Work Item Conversation behavior while adding Idea ownership.

## Out of Scope

Multi-Project Ideas; shared cloud storage; simultaneous collaborative editing; arbitrary workflow editing; repository documentation writes by advisory agents; destructive Idea deletion; implementation or publication triggered by ordinary discussion; a new runtime abstraction.

## Further Notes

Initial boundary choices are proposed for review: one Project per Idea, separate spec/breakdown review, archive instead of destructive deletion, and explicit blocking-question markers. They turn previously open details into a concrete initial contract and are not claimed as earlier user decisions. Skill-guided generation and ticket creation are covered by Specification B.
