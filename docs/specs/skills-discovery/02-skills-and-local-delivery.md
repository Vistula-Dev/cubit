# Specification B: Visible skill presets and specification-to-Work-Item delivery

Revision: 1. Date: 24 October 2026. Status: approved for implementation planning and publication on 24 October 2026.
Source: the agreed design discussion and [Create Task Maker](https://app.clickup.com/t/869fm11km).

## Problem Statement

Native skill mentions exist, but they do not describe a complete method, preserve a method's inputs, or turn a reviewed feature into several governed Work Items. Name-based resolution can confuse skills from different sources. Automatic planning entry points do not currently carry an explicit selected skill set. Generated tickets need review, traceability, blockers, and stable execution context.

## Solution

Provide a prescribed visual flow with replaceable skill slots: discovery, specification, ticket breakdown, and the existing Planning/Implementation/Review flow. Start with a Matt-based preset and allow compatible installed skill replacements. Generate drafts through skills, validate results in main, and create local Work Items only after human review. Preserve accepted scope and method inputs for execution.

## User Stories

1. As a creator, I want to see the prescribed flow, so that I understand what happens next.
2. As a creator, I want to inspect a step's purpose, inputs, skill, output, and review gate, so that the method is transparent.
3. As a creator, I want to replace a step's skill, so that I can use an alternative method without removing Cubit's controls.
4. As a creator, I want unavailable or incompatible skills identified before starting, so that a preset cannot silently skip work.
5. As a creator, I want two identically named skills distinguished by source, so that the selected skill is the one actually sent to the runtime.
6. As a creator, I want method changes to apply to future attempts, so that active execution remains reproducible.
7. As a creator, I want a specification generated from accepted decisions and evidence, so that drafting retains the discussion's reasoning.
8. As a creator, I want to review generated content before accepting it, so that agent output remains a proposal.
9. As a creator, I want a ticket breakdown into end-to-end slices, so that each task produces a verifiable result.
10. As a creator, I want to edit, split, merge, and remove proposed tickets, so that granularity reflects the actual work.
11. As a creator, I want requirement coverage and blockers shown, so that missing scope and sequencing mistakes are visible.
12. As a creator, I want repeated creation requests to produce the same batch, so that retries do not duplicate tasks.
13. As a creator, I want each Work Item to explain its source specification and decisions, so that a fresh agent can work from it.
14. As a creator, I want selected skills carried into automatic execution entry points, so that the visual method is actually used.
15. As a creator, I want dependent tasks to start only from code containing accepted prerequisites, so that dependency labels do not hide missing code.
16. As a creator, I want new specification revisions to show affected work, so that changes are adopted deliberately.
17. As a creator, I want incoming Work Items to keep working without an Idea, so that discovery is optional for already-defined work.
18. As a creator, I want human gates and the execution slot preserved, so that a suite cannot silently start, commit, or publish work.

## Implementation Decisions

### B1. Prescribed steps, replaceable skills

A preset is a named, versioned configuration of skill slots and expected result contracts. Its visual presentation does not permit new governed Stages, arbitrary ordering, loops, or concurrent Runs. Separate preset configuration from an Idea's progress projection. Slot replacement validates declared runtime/tool/output compatibility; arbitrary Markdown cannot be reliably inferred to satisfy a typed contract.

Provide one curated Matt-based preset. Do not automatically install or update skills. Installed replacements can be selected if they meet the slot contract; a second built-in suite is not required to prove replacement works. Direct skill mentions remain available within current authority limits.

### B2. Skill identity and method capture

Resolve a selected skill by source/scope and runtime-provided identity/path, not name alone. Record content identity and retain the relevant package/support content needed to explain the actual method used. Validate symlinks and package boundaries when retaining content; never recursively copy unrelated directories or credentials.

Distinguish selected, explicitly dispatched, and runtime-reported activation. Do not claim an activation the runtime cannot prove. Pin the resolved method for an attempt. If a selected package changes, preserve captured content or block with an explicit restart/review action; never silently execute new instructions under the old selection.

Use native runtime skill inputs. Carry selected slot skills through automatic generation, Planning, and Implementation starts as well as manual sends. Main derives the correct personal, Project, or Work Item directory for each phase.

### B3. Integration rules

Declare visible Cubit adaptations for suite assumptions: advisory agents propose documentation rather than writing it; spec/ticket skills draft before publishing; implementation agents do not commit; acceptance and Publication Approval belong to the application/human; unsupported helper/delegation requirements are surfaced.

The source feature asks for MK review of skill dependence before implementation. Record the chosen preset mapping and explicit adaptation list for that review; do not treat a suite's successful invocation as that review.

### B4. Generated artifacts

Specification generation produces a new draft under Specification A's revision rules. Ticket generation consumes a reviewed spec revision and produces a durable proposal: stable ticket identities, objectives, exclusions, acceptance criteria, requirement/decision references, and typed blocking edges. AI work proposes content; deterministic validation owns readiness and transitions.

Use a small explicit output contract around the chosen skill's narrative output. Invalid or incomplete output leaves the previous artifact intact and offers retry with validation errors. Do not infer approval from prose or a matching heading alone. Cancellation preserves prior artifacts.

### B5. Breakdown review and creation

Review supports editing, splitting, merging, and removing proposed tickets while preserving valid references. Reject self-edges, cycles, dangling references, cross-Project execution, and missing criteria. Every in-scope requirement must be covered or explicitly marked deferred/gap; unresolved gaps block creation until the human changes scope or coverage.

Require one attached Project before creating Work Items. Review the current spec/proposal revisions and create the entire batch atomically in main, using stable operation/proposal identity to reconcile repeat requests. Promotion to many tasks must not bind the Idea's discovery Conversation to the first child. Do not create a workspace or start a Run during batch creation.

### B6. Execution inputs and readiness

Project a compact input from accepted requirement/decision records. Preserve a historical input identity for each attempt so later edits cannot change its goal. The per-item Implementation Plan remains distinct.

Gate implementation start on resolved code blockers and an explicit committed base containing required prerequisite commits. Initial behavior waits for prerequisites delivered to the configured target branch and verifies Git ancestry before workspace creation. A completed label, accepted but unmerged branch, or failed remote refresh is insufficient. Missing/stale target evidence blocks with a recoverable message; do not auto-fetch, rebase, merge, or change base without the required authority.

No batch scheduler is included. Existing one-active-Run, model selection, human plan/implementation acceptance, and publication rules remain. Fully offline completion and stacked branches are deferred; local tasks may still use existing GitHub delivery.

### B7. Changed specifications

A new reviewed revision yields an impact view with proposed, queued, active, and delivered items. Unchanged work remains valid. For affected unstarted work, explicitly adopt new inputs and invalidate superseded plans. An active Run can be paused and reviewed, but cannot have its accepted goal overwritten: changed accepted scope creates a new attempt after preserving prior work. Existing same-scope clarification may continue under current Run continuity. Delivered work gets follow-up Work Items rather than rewritten history.

## Testing Decisions

Primary seam: main's public commands, projections, and events using real serialized persistence and a fake runtime. Extend native skill invocation, planning acceptance, Run lifecycle, workspace-isolation, and atomic-update test patterns. Assert identity disambiguation, pinned content, automatic dispatch, no agent-side commit/publication, invalid proposal rejection, exactly-once batch creation, and unchanged active inputs after spec edits. Use real temporary Git histories for blocker/base ancestry. Add Electron flows for slot replacement, draft review, breakdown editing, batch creation, and requirement-to-Work-Item navigation.

## Out of Scope

Arbitrary workflow builder; marketplace; automatic installations; unbounded retries; automatic model routing; parallel implementation Runs; unattended batch progression; stacked PRs; fully offline delivery completion; implementation of an alternative full suite; silently rewriting installed skills; broad unrelated execution redesign.

## Further Notes

Specification A supplies Idea/spec ownership; Specification C adds an optional tracker. Conservative code-dependency readiness and changed-scope/new-attempt behavior are proposed initial rules for review. The source's MK review request is preserved as an explicit integration prerequisite, not asserted complete.
