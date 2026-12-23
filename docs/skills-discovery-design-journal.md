# Skills, discovery, and delivery design journal

Recorded: 24 October 2026.

Status: collaborative exploration, not an approved implementation specification.

## Working agreement

- Explore Cubit's intended end-to-end experience and design it with the user.
- During exploration, only this journal was editable. The user subsequently authorized Markdown implementation specifications and ClickUp tasks using Ask Matt's flow.
- Application changes, dependency or skill installations, commits, and prototypes remain outside the authorized scope. Publish the concrete ClickUp breakdown after the review required by the selected to-spec/to-tickets skills.
- Preserve confirmed decisions separately from recommendations and unanswered questions.
- Ask Matt and Find Skills are being used as routing and discovery references. Other skill files have been read as design evidence; reading them does not invoke their implementation or publication instructions.

## User's objective

Provide a durable space to discuss an idea, use skills such as grill-me to challenge and refine it, synthesize the decisions into a specification, generate stories/tasks with sufficient context, and deliver those tasks through Cubit's governed execution flow. Matt Pocock's suite should be deeply integrated, with other suites available as alternatives.

## Confirmed decisions

1. Ideas may start in a personal space without a repository. They can also start inside a Project, or attach to a Project later.
2. Workflows are selectable presets with visible skills and steps, operating within Cubit's execution controls.
3. The first complete flow creates local Cubit Work Items. External trackers follow.
4. This phase is design discussion only, with this journal as its record.
5. One Idea can contain a main discovery Conversation and focused research/design Conversations, with source links into one specification.
6. Cubit should prescribe a development flow while allowing users to interchange the skills used within it. The user accepted inspectable presets with individual skill replacement.
7. The first version retains human review of the specification/breakdown and existing per-item acceptance/publication gates. Stronger unattended batch execution is not part of that agreement.

8. Once linked, the primary tracker owns normal task fields while Cubit owns specifications and execution; scope-affecting edits require review.
9. Each Project initially has one primary task tracker, separate from its GitHub code/PR connection.
10. The first visual workflow is prescribed with editable skill slots. An arbitrary stage/transition builder is deferred.

The user agreed to all three round-three recommendations, then requested specifications and ClickUp tasks through Ask Matt's flow.

No other recommendation below is a user-approved decision yet.

## What the code supports today

The code was inspected statically; the application and tests were not run for this design-only exploration.

| Area            | Observed implementation                                                                                                                                                                                                                        | Consequence for this feature                                                                                                                        |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Project         | A canonical Git repository is mandatory. `ProjectData` includes repository location and checks.                                                                                                                                                | A personal idea cannot be represented as a fake Project without breaking the current meaning.                                                       |
| Conversation    | Durable, Project-scoped, with general, planning, and implementation purposes; optionally bound to one Work Item.                                                                                                                               | Reuse the interaction surface, but projectless discovery needs an explicit domain change.                                                           |
| Skills          | The composer accepts skill mentions; main requests the runtime's `skills/list`, filters enabled/user-invocable skills, retains paths internally, and sends native skill inputs to `turn/start`. Catalog invalidation handles `skills/changed`. | Skill invocation already exists. Preset selection, compatibility, provenance, and durable outputs are the larger gaps.                              |
| Skill identity  | The renderer receives name and description; explicit mentions resolve by name in main.                                                                                                                                                         | Names alone cannot disambiguate two suites' identically named skills.                                                                               |
| Promotion       | A completed assistant response plus the original user objective becomes one draft Work Item. The Conversation binds to that item and stores source message IDs.                                                                                | A multi-ticket feature needs a separate one-to-many relationship. Do not bind its entire discovery Conversation to the first child ticket.          |
| Planning        | Starting Planning estimates difficulty and injects a fixed planning prompt. It inspects read-only, asks questions, and extracts an Implementation Plan under required headings.                                                                | A suite's specification output cannot simply replace this per-item planning contract. Automatic starts currently pass an empty explicit skill list. |
| Plan acceptance | `acceptPlanning` validates the current proposal, prepares the Work Item directory, records acceptance, and starts or resumes implementation.                                                                                                   | Accepting an upstream feature spec must not accidentally invoke this execution-starting command.                                                    |
| Implementation  | Operates in the dedicated Work Item workspace with a pinned profile. Developer instructions prohibit agent commits and external side effects.                                                                                                  | A suite's implementation instructions need a declared integration contract.                                                                         |
| Acceptance      | `finishImplementation` commits through the application, saves the result, and runs configured checks.                                                                                                                                          | This path must be considered when defining future review and readiness gates; do not assume checks currently precede acceptance.                    |
| Completion      | Current GitHub integration detects a merged linked PR and records completion.                                                                                                                                                                  | Local Work Items first does not yet settle what local-only delivery completion means.                                                               |
| Integrations    | Application integration contracts and registration currently expose GitHub. Its implementation covers repository/PR publication, not a general issue-tracker bridge.                                                                           | Jira and ClickUp are future application integrations. A connector available to this assistant is not automatically available inside Cubit.          |
| Persistence     | Electron main serializes validated state through `PersistenceService` and `AtomicJsonFile`.                                                                                                                                                    | New durable records should preserve main-process authority and atomic updates.                                                                      |
| Dependencies    | The Work Item schema has no ticket blocker graph or feature-spec association.                                                                                                                                                                  | Safe multi-ticket sequencing is new work; a board's visual order is insufficient.                                                                   |

Primary repository evidence:

- [Domain language and invariants](../CONTEXT.md)
- [Conversation/Run separation ADR](adr/0001-conversations-are-separate-from-runs.md)
- [Existing execution design](agentic-execution-design.md)
- [Conversation contracts](../src/shared/conversations.ts)
- [Project, promotion, and Work Item contracts](../src/shared/projects.ts)
- [Conversation orchestration](../src/main/conversations/ConversationService.ts)
- [Runtime Conversation integration](../src/main/conversations/RuntimeConversation.ts)
- [Planning instructions](../src/main/conversations/prompts/planningConversationPrompt.ts)
- [Work Item lifecycle projection](../src/shared/workItems/workItemLifecycle.ts)
- [Implementation Run contract](../src/shared/workItems/runs.ts)
- [Skill catalog hook](../src/renderer/src/components/conversations/useConversationSkills.ts)
- [Skill autocomplete](../src/renderer/src/components/conversations/conversationSkillSearch.ts)
- [GitHub integration boundary](integrations/github.md)
- [Persistence service](../src/main/persistence/PersistenceService.ts)

Existing coverage inspected by source includes native skill invocation/catalog refresh, promotion provenance, read-only external-call boundaries, planning acceptance, implementation acceptance, and composer skill autocomplete in `tests/conversations.jest.ts`, `tests/implementationConversation.jest.ts`, and `e2e/electron.spec.ts`. This is evidence of intended contracts, not a claim that those tests passed today.

### Existing documentation conflicts to account for

`docs/agentic-execution-design.md` describes an older accepted direction in which agents may commit and review acceptance completes work. `CONTEXT.md`, current implementation instructions, and GitHub integration documentation describe application-created commits at implementation acceptance and completion after PR merge. Treat the current code and newer domain invariants as the baseline for this discussion; reconcile the old document before implementing a final spec.

The README also mentions an Automation view, while the current E2E source asserts that the Automation radio is absent. Do not infer a batch scheduler from that README statement.

## Recommended product shape

The following terms are provisional additions, not edits to the canonical glossary.

| Concept          | Responsibility                                                                                                          | Boundary                                                                             |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Idea             | Durable objective, associated discovery Conversations, decisions, questions, sources, and optional Project association. | Does not own execution Runs. May remain an idea forever.                             |
| Specification    | Versioned description of agreed behavior and constraints for an Idea.                                                   | Distinct from a per-Work-Item Implementation Plan.                                   |
| Workflow preset  | A named method for moving through discovery and delivery, with explicit skill references and expected outputs.          | Does not grant filesystem access or change Cubit's lifecycle rules.                  |
| Ticket breakdown | Reviewable proposal for Work Items, acceptance criteria, requirement coverage, and blocking edges.                      | A proposal is not executable work or an external publication.                        |
| Work Item        | Existing unit of governed project execution.                                                                            | One executable slice, not necessarily an entire feature or a remote story container. |

Recommended relationship:

```mermaid
flowchart TD
    A[Personal or Project Idea] --> B[Discovery Conversations and skills]
    B --> C[Draft specification]
    C --> D[Reviewed specification revision]
    D --> E[Proposed ticket breakdown]
    E --> F[Review scope and blocking edges]
    F --> G[Local Cubit Work Items]
    G --> H[Per-item Planning and acceptance]
    H --> I[Implementation, checks, and review]
    I --> J[Publication and delivery]
    G -. Later .-> K[Jira or ClickUp links]
```

This is a recommended user journey, not a mandatory waterfall. A small change can produce one Work Item; a known incoming task can enter directly; an exploratory Idea need never generate tickets.

### Example journey

1. Start a personal Idea: “I want recurring tasks with exceptions.” No repository is needed yet.
2. Select a Matt-style preset. Ask Matt can recommend an entry point; the user can also choose directly.
3. Use grill-me to discuss recurrence, skipped occurrences, timezone behavior, and what success means. Record decisions with references to the discussion that produced them.
4. Attach the Idea to an existing Project when repository evidence is needed. Reuse its canonical context, instructions, and checks. Attaching does not create a branch or start implementation.
5. Inspect the repository and revisit assumptions that conflict with reality. A previous general assumption becomes a question rather than silently rewriting an accepted decision.
6. Generate a specification draft. Present its sources, unresolved decisions, non-goals, user-visible behavior, and verifiable acceptance criteria.
7. Review a specific revision. Propose a ticket breakdown from that revision, with narrow end-to-end slices and explicit blockers.
8. Review, split, merge, or remove proposed tickets. Confirm the set and create local Work Items atomically.
9. Open any Work Item's context: its objective, criteria, relevant specification revision and decisions, dependencies, and selected execution method.
10. Enter Cubit's existing Planning/Implementation/Review flow. Later, publish ticket metadata to a selected tracker and code through the existing GitHub path under their respective approvals.

## What deep skill integration should mean

Recommendations:

1. Show the selected method, current phase, skill used, expected output, and next available action. The user should not have to remember slash commands.
2. Keep manual skill invocation available. A preset helps route work; it should not hide the underlying skills or prevent a research detour.
3. Treat skills as executable instructions for the Agent Runtime, while deterministic application logic validates artifacts and owns transitions.
4. Resolve explicit skills to stable identities including source/scope and revision or content fingerprint. Preserve access to a Run's referenced content, including relevant support files, so an update cannot silently change the method mid-Run.
5. Distinguish available, selected, explicitly invoked, and runtime-reported activation. Sending a skill input is not proof that every instruction or nested skill was followed.
6. Surface missing tools, unsupported runtime behavior, conflicting lifecycle actions, and unavailable referenced skills before a preset begins.
7. Preserve original skill content. Any adaptation must be visible as a Cubit integration rule; do not silently modify globally installed skill files.
8. Keep discovery and installation separate. Suggest a skill with source and compatibility information; install only through an explicit user action.
9. Load relevant instructions and references progressively. Do not inject every installed suite into every Conversation.
10. Keep active preset choices stable. Switching a discovery method may preserve the Idea and approved decisions, but should show which pending outputs need regeneration. A Run retains the method it began with.

A generic SKILL.md is prose and can reference scripts, assets, other skills, hooks, or tools. The Agent Skills format does not supply a universal typed workflow, stage-output schema, dependency graph, or authorization system. Cubit must supply the few integration contracts it actually needs; it cannot derive reliable lifecycle transitions by parsing arbitrary instructions.

Keep a preset's discovery phases and engineering method distinct from Cubit's governed Stages. Current domain invariants prescribe one product-defined Stage sequence. Selecting a different discovery or implementation method can fit that sequence; allowing a preset to add, remove, or reorder governed Stages would reopen the explicitly deferred custom-workflow decision.

### Compatibility examples from Matt's installed suite

| Skill/flow                | Assumption in the source                                                     | Proposed Cubit handling                                                                                                                                                             |
| ------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ask-matt                  | Routes among engineering flows.                                              | Recommendation surface, not the scheduler or lifecycle authority.                                                                                                                   |
| grill-me                  | Stateless discussion without repository documentation.                       | Fits personal discovery; Cubit can retain the Conversation without pretending the skill itself wrote domain docs.                                                                   |
| grill-with-docs           | Writes glossary and ADRs while interviewing.                                 | Discovery may propose artifacts, but current advisory access is read-only. A deliberate artifact-apply operation or isolated workspace is required before actual repository writes. |
| to-spec                   | Synthesizes the discussion and publishes the spec to the configured tracker. | Separate draft production, revision review, and publication. Local-first operation is an explicit adaptation.                                                                       |
| to-tickets                | Reviews vertical slices, publishes tickets, and declares blockers.           | Draft into Cubit's breakdown format; create local Work Items after review. External publication comes later.                                                                        |
| implement                 | Uses TDD/review and commits the work.                                        | Use its engineering method within a Work Item Run; application acceptance retains commit authority. Declare the deviation.                                                          |
| code-review               | Uses separate standards/spec reviews.                                        | A preset must state runtime/delegation needs. Agent review remains evidence for human review, not Stage Acceptance.                                                                 |
| prototype                 | Uses its own directory/branch and preserves evidence.                        | Separate, explicitly scoped prototype work. No unrestricted write path from an advisory Conversation.                                                                               |
| handoff / clear / compact | Manage harness context and portability.                                      | Preserve source references and durable artifacts; do not treat a displayed slash command as a supported runtime operation.                                                          |
| wayfinder                 | Creates linked decision tickets before a build spec.                         | Potential later preset for large uncertainty; not necessary for the first local discovery-to-work flow.                                                                             |

The installed suite's tracker instructions currently target GitHub for development of Cubit itself. That is separate from the future tracker selection for a Cubit user's Project. Invoking a skill must not accidentally publish the user's product spec to Cubit's own development repository.

## Discovery experience and durable context

Recommended experience: reuse the current Conversation UI inside an Idea view, with an adjacent area for the evolving specification, decisions, unresolved questions, and sources. Reuse workspace splits and tabs instead of inventing a separate editor layout system.

Proposed actions include choosing/changing the discovery method, inspecting Project evidence, challenging assumptions, generating a spec draft, comparing revisions, proposing tickets, and opening resulting Work Items. Research and prototype detours are explicit, optional actions.

The artifact area should distinguish user-confirmed decisions, agent suggestions, evidence, and unresolved questions. An agent summary is not an approval. Store an answer once and render it wherever needed.

Personal discovery requires its own minimal runtime workspace policy. Do not use the user's home directory or manufacture a Git Project just to satisfy an existing required field. Projectless skill discovery and writable scratch artifacts need a deliberate execution-directory design; filesystem read-only does not itself prevent tool-mediated external writes.

Open product questions: whether an Idea can have several Conversations, whether it can eventually span Projects, and whether personal Ideas are only local or shareable. Recommend local and at most one attached Project initially, with the multi-Conversation decision discussed next.

### Context handed to implementation

Each ticket needs enough context for a fresh Agent Session to act without the discovery transcript:

- Outcome, scope, exclusions, and verifiable acceptance criteria.
- Exact specification revision and relevant requirement/decision references.
- Material rationale, constraints, domain vocabulary, and unresolved blockers.
- Evidence sources, including research/prototype results when applicable.
- Dependency identities and the reason each dependency gates this work.
- Selected workflow method and relevant skill identities.
- Repository instructions and current code inspection at execution time.
- Available checks and definition of the required result.

Generate this view from authoritative records. If a frozen input snapshot is retained for audit, label it as historical execution input with its revision; it is not another editable source of truth. Remote ticket descriptions and Markdown exports are likewise identified projections.

Do not send every discovery message to every Work Item. Keep source Conversations accessible and retain decision-bearing material. Matt's guidance prefers continuous context through discovery/spec/ticketing; preserve that continuity where possible and use durable evidence for recovery rather than claiming summaries are lossless. Do not delete discovery evidence on a child Work Item's acceptance.

## Specification revisions and ticket generation

Recommendations:

- Make specification content a first-class artifact with explicit draft and reviewed revisions. Avoid permanently treating one chat response as the whole feature definition.
- Keep feature behavior separate from per-ticket code paths and implementation steps, which can go stale before execution.
- Make blockers visible before creating tickets: unresolved material decisions, unassigned repository, missing acceptance criteria, and invalid dependency edges.
- Show requirement coverage: every in-scope requirement is served by proposed work, explicitly deferred, or left as a visible gap. Coverage links help review; they do not prove completeness.
- Create a narrow end-to-end slice per executable Work Item. Larger feature containers are organizational, not automatically runnable.
- Give breakdown proposals stable ticket identities before creation. Regeneration is a proposed diff; it must not blindly duplicate or overwrite existing Work Items.
- Validate no cycles, self-dependencies, dangling blockers, or incompatible Project associations.
- Create the approved local batch in one main-process persistence update. Repeating the same create operation must reconcile the existing batch rather than create duplicates.

### When the design changes

An accepted revision remains the source for already-derived work. Editing creates a new draft and a visible impact list of affected proposed, queued, active, and delivered Work Items.

Recommend explicit adoption of new requirements per affected item. Never silently change an active Run's goal. Paused work needs a reviewed continuation or new attempt under the existing Run rules; completed work gets follow-up scope when necessary. Unchanged tickets should not need blanket reapproval.

Exact revision ownership, editing behavior, and adoption rules remain to be agreed.

## Dependency-aware execution

Local Work Items first is a persistence/integration choice, not authorization for an unattended batch scheduler. Recommend starting with explicit starts and visible readiness, then discussing batch automation as a separate capability.

The dependency question is also a Git question. If ticket B needs code from ticket A, “A's agent finished” is insufficient. B must start from a committed base containing the accepted prerequisite code. The existing workspace starts from an explicit committed ref; a specification cannot assume dependent workspaces share changes.

Safest initial recommendation: code dependencies unblock after delivery to the configured target branch. Stacked branches can be considered later; they require explicit rules for base selection, rebasing, PR targets, and invalidation.

Distinguish code-availability dependencies from informational decisions if both are needed. Do not automatically treat every preceding ticket as a blocker.

Preserve the one-active-Run invariant initially. Whether advisory discovery may proceed while an implementation Run is active needs a deliberate resource/lease decision; do not infer it from the presence of several open Conversation tabs.

### Automation boundaries to decide

Possible milestones are selecting the next ready Work Item, starting Planning, accepting its plan, starting implementation, accepting its result, publishing changes, and merging. “Automate end to end” needs an explicit boundary at each milestone.

A skill finishing its turn is not a Stage Result, human approval, passed checks, or a delivered dependency. Any future automatic progression needs a declared policy compatible with Cubit's existing human gates.

Local-only completion also needs a definition: local Work Items may still use GitHub PR delivery; fully offline delivery currently lacks that completion trigger. Decide before promising a complete offline flow.

## External trackers later

Keep Cubit Work Item UUIDs independent from remote identifiers. A Jira epic/story/subtask or ClickUp task/subtask can organize work differently; choose mappings explicitly rather than creating another local domain object for every remote type.

Recommended ownership proposal:

| Information                                            | Proposed authority                      |
| ------------------------------------------------------ | --------------------------------------- |
| Idea discussion, decisions, spec revision              | Cubit                                   |
| Run, workspace, plan acceptance, verification evidence | Cubit                                   |
| Remote identity, URL, service-specific hierarchy       | Selected tracker                        |
| Editable title, description, assignee, delivery status | Field-level policy still to decide      |
| Git and PR state                                       | Repository/GitHub, projected into Cubit |

Start with explicit publication of reviewed local work, rather than simultaneous two-way editing. Later import and synchronization must handle conflicts, deletions, status mapping, and remote changes during execution. A tracker marking a task Done must not impersonate Cubit acceptance or proof that code was merged.

Remote publication cannot be atomic with local persistence. Persist publication intent and per-ticket outcomes, reconcile uncertain responses, retry only missing work, and create blocking links once identifiers are known. Do not roll back a partial failure by deleting already-published user work.

Detailed Jira/ClickUp API capabilities, credentials, rate limits, and hierarchy/dependency support have not been researched in this pass; the design must not promise provider parity before that investigation.

## Alternative suite discovery

Checked the Skills directory first, as Find Skills requests. The relevant candidates were already listed; no CLI search or installation was needed.

These are research candidates, not claims of tested Cubit compatibility. Counts are the approximate figures displayed by the linked pages during this exploration and may change.

| Candidate                        | Why consider it                                                                     | Directory install count | Source/repository check                                                          |
| -------------------------------- | ----------------------------------------------------------------------------------- | ----------------------- | -------------------------------------------------------------------------------- |
| Matt Pocock `to-spec`            | Closely matches discussion-to-spec synthesis.                                       | About 715K              | Author's repository, about 302K displayed stars.                                 |
| Matt Pocock `to-tickets`         | Explicit reviewable vertical slices and blockers.                                   | About 706K              | Same repository.                                                                 |
| Obra Superpowers `brainstorming` | Alternative discovery method, followed by planning and a broader engineering suite. | About 404K              | Author's repository, about 304K displayed stars; primary skill source inspected. |

Possible install commands, recorded only for reference:

```text
npx skills add mattpocock/skills@to-spec
npx skills add mattpocock/skills@to-tickets
npx skills add obra/superpowers@brainstorming
```

The Matt skills are already present locally. Installing only a suite's entry skill may omit helpers, integrations, or runtime setup. Resolve dependencies and compatibility before recommending an actual installation. Popularity is a discovery signal, not proof of quality, safety, or workflow fit.

Superpowers' primary source supports a discovery-to-design-to-plan method and a broader engineering workflow. Its instruction structure differs from Matt's, so a preset needs explicit output and handoff mappings. Avoid enabling several suites' automatic routing simultaneously without understanding precedence.

Research sources:

- [Skills directory](https://skills.sh/)
- [Matt Pocock's repository](https://github.com/mattpocock/skills)
- [to-spec directory entry](https://skills.sh/mattpocock/skills/to-spec)
- [to-tickets directory entry](https://skills.sh/mattpocock/skills/to-tickets)
- [Superpowers repository](https://github.com/obra/superpowers)
- [Superpowers brainstorming directory entry](https://skills.sh/obra/superpowers/brainstorming)
- [Primary brainstorming instructions](https://github.com/obra/superpowers/blob/main/skills/brainstorming/SKILL.md)
- [Agent Skills format specification](https://agentskills.io/specification)

## Implementation reach, when authorized

This is a map of likely affected areas, not an instruction to edit them or a final file plan.

1. Shared contracts for Idea associations, specification revisions, preset selections, breakdowns, dependency edges, and creation requests.
2. Main-process persistence and validation for new records and atomic ticket creation.
3. Conversation ownership, projectless execution-directory policy, Project attachment, and evidence access.
4. Skill discovery/identity and preset resolution at the correct runtime and execution directory, including Work Item worktrees.
5. Advisory/artifact output handling and explicit application of proposed repository documentation.
6. Idea navigation and Conversation/artifact views using existing workspace tabs and split layouts.
7. Work Item creation, context projection, readiness, and relation to the feature's spec.
8. Planning and implementation prompt construction, ensuring accepted inputs and explicit skills reach all automatic entry points.
9. Existing acceptance, checks, lifecycle, workspace-base, and publication behavior where the agreed automation policy requires changes.
10. Tests/fixtures for new persistence/IPC shapes, execution boundaries, and complete user flows.
11. Canonical glossary/ADR updates after actual decisions, plus reconciliation of older execution documentation.
12. External integration contracts, storage, and UI only when the selected tracker milestone is authorized.

Do not prebuild a generic workflow engine, visual workflow editor, marketplace, multi-runtime adapter framework, or arbitrary cross-project orchestration. Begin with one complete preset-backed local flow and leave clear seams for a second preset.

## Behavioral checks for a future implementation

- A personal Idea survives restart without a Git Project or execution Run.
- Attaching it preserves discussion and decisions and never implicitly starts implementation.
- An Idea can produce multiple Work Items without losing discovery context or binding the whole Idea to one ticket.
- A reviewed spec revision and ticket breakdown produce exactly one local batch despite repeat clicks/retries.
- Accepted requirements have visible coverage and all blocker links are valid and acyclic.
- Duplicate skill names resolve to the selected suite; missing or changed skills are visible before execution.
- Advisory skills cannot commit, write repository docs, or publish tracker content by bypassing application controls.
- Changing a spec or preset does not silently alter an active Run.
- A dependent ticket's workspace includes its required prerequisite code, rather than merely seeing a completed label.
- A fresh implementation context receives the relevant accepted decisions without requiring the full discussion history.
- Cancellation and failed generation preserve the Idea, approved artifacts, and existing Work Items.
- Later remote publication can recover from a partially successful batch without duplicate tasks.

## Next discussion frontier

The first round settled personal-plus-Project entry, selectable visible presets, and local Work Items first.

Second round, now answered:

1. Several Conversations per Idea: accepted.
2. A prescribed flow with replaceable skills: accepted. Visual builder ambition raised; scope needs clarification.
3. Human review in the first version: accepted.

Later decisions depending on these answers:

- What exact evidence makes a spec ready for breakdown, and who can mark it reviewed?
- Should a user accept a specification explicitly, or is approval of its breakdown sufficient?
- Can one Idea span several Projects, or should the first version require one Project before ticket creation?
- Are local Work Items still delivered through GitHub, or must the first flow work entirely offline?
- Which dependency completion rule and Git-base strategy should apply?
- Should spec review and ticket review be separate actions or one combined review?
- What repository documentation can discovery propose and apply, and in which workspace?
- How should a changed spec affect queued, active, and delivered Work Items?
- When switching presets, which artifacts remain valid and which require another pass?
- What can proceed while an implementation Run holds the execution slot?
- What field ownership and hierarchy mapping should the first external tracker use?

## Session outcome so far

Two rounds of decisions recorded. Existing code and workflow assumptions mapped. Proposed domain boundaries, user journey, integration rules, execution risks, and later questions recorded. No implementation spec or ticket batch has been approved or published.

## Round three: connecting discovery, workflow, and trackers

User concern: how to keep the prescribed skill-based workflow connected, attached, and synchronized with ClickUp, Jira, another tracker, and Cubit's internal Work Items.

Everything in this section is a recommendation under discussion, not an approved integration contract. No provider API claims have been verified here.

### One connected graph, with distinct responsibilities

Recommend stable relationships between the Idea, its Conversations and sources, specification revisions, requirements, proposed tickets, created Work Items, Runs, and external links.

```text
Idea
  Conversations and source evidence
  Confirmed decisions and unresolved questions
  Specification revisions
    Requirements
    Reviewed ticket breakdown
      Work Items with relevant requirement references
        Planning / Implementation / Review
        Runs, checks, workspaces, and code publication links
        Optional external ticket link
```

Do not mirror every object into every external system. A tracker task needs the agreed scope, criteria, relevant spec reference, and delivery evidence. It does not need to become a second editable Conversation database or execution coordinator.

An optional external feature/parent link may represent the overall Idea/specification. Executable Work Items link to remote tasks/stories at the chosen execution granularity. The mapping depends on the Project's selected tracker and its capabilities; do not assume Jira and ClickUp have identical hierarchies.

Prefer one primary task-tracker binding per Project at first. GitHub code/PR publication is a separate binding and can coexist with a Jira or ClickUp task-tracker binding. Publishing the same executable work simultaneously into multiple task trackers introduces additional ownership and conflict questions and should be an explicit later choice.

### What to synchronize

Keep three different activities separate:

1. Context projection: show linked decisions, spec requirements, and Run evidence wherever they are useful inside Cubit.
2. Tracker synchronization: exchange the agreed subset of task fields with an external service.
3. Execution coordination: decide whether work is ready, what it may do, and whether a human accepted it.

Synchronization must not implicitly become execution authorization. An external title edit, assignment, status change, or comment is not permission to start or broaden a Run.

### Proposed field ownership once a task is linked

The most consequential open decision is whether the external tracker becomes authoritative for ordinary task fields after linking.

Recommended direction for teams already using a tracker:

| Information                                                              | Authority after linking                                                           | Cubit behavior                                                                                       |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Idea Conversations, confirmed decisions, specification revisions         | Cubit                                                                             | Publish selected context as an identified projection or reference.                                   |
| Remote task title, priority, assignee, ordinary business status          | Primary tracker                                                                   | Cache for display; Cubit edits become commands to that tracker.                                      |
| Agreed execution scope and acceptance criteria                           | Versioned accepted input in Cubit, with explicit adoption of proposed scope edits | An external description edit produces a reviewable change, not silent replacement of an active goal. |
| Stage, Run state, workspace, permissions, human acceptance, verification | Cubit                                                                             | Project summaries outward; do not reconstruct authority from a tracker status.                       |
| Code/PR state                                                            | Git and the code host                                                             | Read and display actual evidence.                                                                    |
| External identity and task URL                                           | Tracker; Cubit owns the association to its Work Item UUID                         | Preserve the association across renames and moves.                                                   |

Before linking, local Work Item fields are authoritative in Cubit. Linking is an explicit transition that reviews the initial field mapping and resolves which current values should win. A cached remote field is a projection of one authority, not a second authoritative copy.

Alternative considered: retain Cubit as authoring authority and make tracker content primarily a published projection. The user instead accepted tracker authority for ordinary linked task fields, with Cubit retaining accepted specifications and execution authority.

Avoid a fully symmetric “last edit wins” model. It loses meaningful scope changes and can overwrite a teammate's work. When a service lacks a suitable revision/precondition operation, the integration must expose the weaker guarantee and reconcile conservatively; exact behavior awaits provider research.

### Separate business status from execution state

Example: a remote task remains “In progress” while Cubit is paused for an implementation review. Both can be correct: one describes team delivery, the other describes the current execution gate.

Show both in the Work Item view. Provide a small explicit mapping for outbound status updates rather than equating every remote status to a Cubit Stage.

- A teammate marking the remote task Done does not prove checks passed, changes were accepted, or a PR merged.
- Cancelling a remote task should flag/pause affected work according to an agreed policy, preserve local changes, and ask what to do next.
- Remote movement to another list/project is a mapping issue to reconcile, not permission to change the canonical Git Project.
- Deleting or unlinking a remote task must not delete its Idea, code workspace, execution history, or local Work Item.

Which external events pause active work is a later explicit policy decision. For scope-affecting updates, recommend pausing at the next safe execution boundary and preserving the old accepted input until reviewed.

### A concrete external-edit scenario

1. Specification revision 3 defines recurring tasks without email reminders.
2. A reviewed Work Item starts implementation using revision 3.
3. A teammate adds email reminders in the linked tracker description.
4. Cubit identifies an external scope proposal and retains both the accepted input and changed remote content.
5. The user can reject the proposal, amend the spec and explicitly adopt it into affected work, or create a follow-up Work Item.
6. The active agent never receives that change as an implicit instruction. If the UI offers a pause, resumption follows the reviewed choice and existing Run continuity rules.

This is why bidirectional field exchange and automatic goal mutation must be separate features.

### Connection and publication experience

Proposed Project configuration: task tracker, destination/container, identity/credentials, field/hierarchy mapping, and status policy. Personal Ideas remain useful without any of these settings.

At ticket review, show the concrete publication plan: which local Work Items will be created or linked, which will be published, where, and what content leaves Cubit. Local creation remains a valid action without an external connection.

Offer “Link existing task” as well as “Publish new task.” Existing incoming work should be able to enter Cubit without recreating it or pretending it originated in a discovery Idea. An existing task can acquire relevant Idea/spec associations if needed, but discovery is not mandatory for every task.

Recommend beginning the external milestone with explicit publication/linking and refresh, then adding background synchronization once field ownership and conflict behavior are established. Provider events, refresh polling, and credential flows are implementation choices that require separate verification.

### Offline and uncertain outcomes

The UI must distinguish local-only, publication pending, linked, current as of a timestamp, changes pending, conflict, and connection failure. These are synchronization states, separate from execution states.

If a remote-owned field is edited offline, retain a clearly pending command rather than presenting it as remotely saved. Reconnect and check for conflicting remote changes before applying it.

Publication needs persistent per-object intent and outcomes. A timeout after remote creation may mean the task exists; reconcile before retrying. Successful ticket creation and failed dependency linking are separate recoverable outcomes. Never silently duplicate a whole batch or delete successfully published tasks as compensation.

### Several Conversations, one reviewed design

Focused research Conversations submit findings with evidence references. A design challenge Conversation submits objections or alternatives. Neither automatically overwrites confirmed decisions or the reviewed specification.

Recommend keeping a main discovery Conversation as the place to reconcile those contributions. The Idea view can show new findings awaiting consideration and which requirements/decisions they affect. Accepted decisions remain authoritative records; per-Conversation summaries are supporting context.

“Connected” therefore means shared durable references and explicit adoption, not continuously injecting all messages into every active context. If two Conversations disagree, preserve the disagreement until resolved. One agent's confident statement does not settle it.

### Visual workflow scope

The accepted intent is a prescribed development method with replaceable skills. Recommend a visual flow where selecting a step shows its purpose, chosen skill, inputs, output artifact, readiness, and review gate. Users can replace compatible skills in designated slots and see missing prerequisites.

Maintain separate views of the reusable preset and an Idea/Work Item's progress through it. Editing the preset must not silently rewrite active executions. Adding an optional research detour need not redefine the governed Stage sequence.

An arbitrary builder permitting new Stages, transitions, loops, concurrency, and custom gates is a larger capability and conflicts with the current fixed-Stage MVP invariant unless deliberately reopened. Clarify whether the user's “visual workflow builder” means this larger capability or a visual editor for prescribed skill slots.

Resolution: the user accepted the prescribed visual flow with editable skill slots for the first version; the larger arbitrary builder is deferred.

### Cross-device and team boundary

Synchronizing tracker fields does not share Cubit's local specification records, Conversations, approvals, workspaces, or Runs with another installation. A link that only resolves on one machine is not useful context to a teammate.

When team use is selected, choose how shared specifications and relevant decisions are published and accessed, for example a tracker document, repository artifact, or a future shared Cubit service. These are options, not commitments. Keeping local-only conversation links is insufficient for agent-ready remote tickets; include the necessary context in an accessible form.

Shared execution claiming also needs a separate ownership/lease rule if several Cubit installations can act on the same ticket. The existing single execution slot applies to one application instance, not an entire team's machines. Multi-device execution is not implicitly included in tracker synchronization.

### Next questions

1. After linking a task, should the tracker own normal task fields while Cubit owns accepted specifications and execution state? Recommendation: yes, to fit teams' existing tracking habits; review scope-affecting edits explicitly.
2. Should each Project initially select one primary task tracker, with GitHub remaining its separate code/PR integration? Recommendation: yes; defer simultaneous Jira-and-ClickUp mirroring of the same work.
3. Does the visual workflow ambition mean a prescribed flow with editable skill slots, or a full builder with arbitrary stages and transitions? Recommendation: prescribed visual flow first, retaining the stronger builder as a later explicit decision.

All three recommendations above were accepted. The user then requested implementation specifications and ClickUp tasks; the chosen destination is Track Racer → AI Task Orchestrator. An existing matching source task, [Create Task Maker](https://app.clickup.com/t/869fm11km), was found and read. Its request for MK review of skill dependence is retained as a prerequisite, not claimed complete.

## Specification and task preparation

Ask Matt routes this multi-session build through to-spec and to-tickets. Three draft specifications support [the publication review package](specs/skills-discovery/README.md). The user rejected the nineteen-ticket decomposition and requested fewer larger singular tasks with maximum useful parallelism. Revision 2 consolidates the work into five tasks, with Idea workspace, skill integration, and ClickUp integration able to start in parallel; local delivery and the final tracker join carry only their actual prerequisites. Specification documents and authentication/review decisions no longer become separate tracker tasks. The superseded nineteen local ticket drafts were removed, with their scope retained in the five task descriptions and specifications. No ClickUp records have been created. Application code remains unchanged.

ClickUp is an explicit destination override for this requested batch; the repository's general GitHub tracker instructions are not rewritten. The current skills require review of test seams and the concrete breakdown before publication. This is separate from the product decisions already agreed.

The user approved the consolidated five tasks and asked to publish them with sufficient context for long-running AI implementation. All five were created under the existing source task in the selected ClickUp List, with four native waiting-on edges. Each description contains its complete relevant specification text, acceptance criteria, module orientation, implementation checkpoints, verification and session-continuation instructions. Read-back verified full context and dependency direction. Tasks 2 and 4 retain the original skill-dependence and authentication human checkpoints; no review approval was invented. See the [publication manifest](specs/skills-discovery/clickup-publication.md). No application implementation was started.
