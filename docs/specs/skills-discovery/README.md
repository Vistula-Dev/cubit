# Skills-based discovery and delivery

Revision: 2. Date: 24 October 2026. Status: approved and published to ClickUp. See the [verified publication manifest](clickup-publication.md).

## Destination

ClickUp: Track Racer → AI Task Orchestrator (Workspace 2694726, List 901221939277).
Source parent: [Create Task Maker](https://app.clickup.com/t/869fm11km).

Publish **five implementation tasks only**, under the existing source task. The three specifications are supporting content, not three extra tracker tasks. Include the relevant specification content in each remote task or attach it so implementation does not depend on local links. Preserve the existing source task's description and status.

## Five tasks

1. [Build the Idea discovery workspace](issues/01-idea-discovery-workspace.md). Personal/Project Ideas, safe advisory Conversations, focused findings and decisions, and human-reviewed specification revisions. **Blocked by: none.**
2. [Build skill presets and runtime integration](issues/02-skills-and-prescribed-workflow.md). Prescribed visual flow, replaceable skills, compatibility, stable identity/capture, and native dispatch through current Conversations. **Blocked by: none.**
3. [Turn specifications into executable local work](issues/03-specifications-to-local-delivery.md). Skill-generated specifications/breakdowns, atomic Work Item batches, accepted execution context, dependency readiness, and scope-change review. **Blocked by: 1 and 2.**
4. [Connect ClickUp to existing Work Items](issues/04-clickup-work-item-integration.md). Authentication decision, connection, publish/link/import, ownership, refresh, pending edits, and conflicts using current Work Items. **Blocked by: none.**
5. [Connect delivery and change review to ClickUp](issues/05-connect-delivery-and-tracker-changes.md). Publish new feature/task context, blocker links and delivery evidence, and reconcile external scope changes with local review. **Blocked by: 3 and 4.**

Each task includes its acceptance criteria and tests. Authentication and the source's MK skill-dependence review remain internal decision gates in tasks 4 and 2, not separate administrative tickets. They must not be claimed complete.

## Parallel implementation

```mermaid
flowchart LR
    A[1. Idea workspace] --> C[3. Local delivery]
    B[2. Skills integration] --> C
    C --> E[5. Connect delivery and tracker changes]
    D[4. ClickUp integration] --> E
```

Start **1, 2, and 4 in parallel**. Task 3 starts when 1 and 2 provide their contracts and working behavior; task 4 can continue alongside it. Task 5 joins 3 and 4.

These are software dependencies, not numbered-order requirements. Parallel implementation work does not change Cubit's one-active-Run product rule.

### Keep the first three independent

- Task 1 owns Idea associations, findings/decisions, and specification revisions. Manual drafting/review proves the complete workspace before skill generation exists.
- Task 2 owns preset/skill contracts and proves selection/native dispatch with existing Project and Work Item Conversations. It does not wait for an Idea view; task 3 joins its method to the new Idea context.
- Task 4 owns ClickUp connections, mappings, publication outcomes, and remote metadata. Existing Work Items prove publication/import/refresh before the new discovery flow exists.
- Task 3 integrates 1 and 2 into local generation/execution; task 5 integrates 3 and 4.
- Agree the narrow command/result shapes when parallel work begins and coordinate edits to shared IPC/persistence composition. No separate foundation/API-contract ticket, generic abstraction layer, or blanket cross-task dependency is needed.

The user explicitly requested fewer larger singular tasks and maximum useful parallelism. Work packages may span sessions. Keep internal steps/checkpoints within each task instead of recreating nineteen subtasks.

## Specifications

- [A: Personal/Project Ideas and reviewed specifications](01-discovery-and-specifications.md)
- [B: Skills and local delivery](02-skills-and-local-delivery.md)
- [C: ClickUp publication and controlled synchronization](03-clickup-publication-and-sync.md)

These retain the detailed requirements. The design journal remains the historical record, not a competing execution contract. Existing deferred scope remains deferred: Jira, background sync, arbitrary workflow graphs, cloud collaboration/distributed claims, stacked PRs, and automatic acceptance/publication.

## Test boundary

Use main-process validated commands, query projections, and events with real persistence. Support this with fake runtime and ClickUp transports, temporary Git histories for workspace/base readiness, and a few complete Electron user journeys. Each owner tests its delivered behavior, including failure/recovery; task 5 verifies the joined flow.

## Initial implementation rules to review

One Project per Idea before task creation; separate specification and breakdown review; archive instead of destructive deletion; explicit blocking questions; code prerequisites delivered into the verified workspace base; accepted scope changes create reviewed new attempts; external integration starts with explicit publication/linking/refresh.

The source's MK review and the approved desktop authentication approach remain actual prerequisites inside their respective tasks. No sign-off or authentication mode is invented.

## Publication

The user approved the revised five-task breakdown and requested publication with enough context for long-running AI implementation. All five tasks are published with four verified native dependency links. Each includes relevant full specification text, existing-module orientation, internal checkpoints, validation, and cross-session continuation guidance. See the [task links and publication verification](clickup-publication.md). The repository's general GitHub issue-tracker configuration was not rewritten.

Publish only these five task titles. Reconcile marker `cubit-skills-discovery-2026-10-24-r2` before creating records, save returned identities/URLs, and add four native waiting-on edges: 3 waits on 1/2; 5 waits on 3/4. Keep source/reference specifications inside the tasks, not as extra tasks. No unsolicited assignees, dates, or status workflow changes.

## Planning validation

Only Markdown changed. Explicitly format every changed document, verify local links and the five-node/four-edge acyclic graph, and preserve the acceptance criteria consolidated into each task. Application tests and live integration execution are not part of this planning edit.
