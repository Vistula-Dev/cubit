# Prescribed skill workflow: MK review

Task: `cubit-skills-discovery-2026-10-24-r2/task-2`.
Prepared: 25 October 2026. Mapping and adaptations approved by the user on
25 October 2026: “Mapping seems fine”.

This is the concrete review package presented before integration implementation.
The approval above covers the mapping and adaptation list, not feature completion.

## Proposed Matt preset, version 1

These are method slots, not additional governed Stages. Work Items retain the
existing Planning, Implementation, and Review sequence. Discovery, specification,
and ticket breakdown are advisory activities. They do not start a Run or create
Work Items implicitly.

| Slot             | Purpose and input                                                              | Initial skill                                                   | Expected output                                            | Human gate                                                                                |
| ---------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Discovery        | Challenge an objective using discussion and repository evidence                | `grill-me`, requiring `grilling`                                | Questions, evidence, and proposed decisions                | Human answers and confirms decisions                                                      |
| Specification    | Synthesize accepted decisions and evidence                                     | `to-spec`                                                       | Proposed specification content                             | Human reviews before acceptance or publication                                            |
| Ticket breakdown | Slice a reviewed specification into executable work                            | `to-tickets`                                                    | Proposed tickets, criteria, and blocking edges             | Human reviews the proposal before creation or publication                                 |
| Planning         | Derive an Implementation Plan from the Work Item objective and accepted inputs | `to-spec`, adapted to the existing Planning result contract     | Proposed Implementation Plan                               | Existing Planning acceptance                                                              |
| Implementation   | Implement the accepted plan inside the Work Item Workspace                     | `implement`, requiring `tdd` and `code-review` where applicable | Workspace changes, verification evidence, and Stage Result | Existing Implementation acceptance; application creates the commit                        |
| Review           | Inspect changes against standards and accepted scope                           | `code-review`                                                   | Separate Standards and Spec findings                       | Human resolves findings and authorizes publication; merged PR evidence completes delivery |

Planning reuses `to-spec` because the inspected Matt installation has no dedicated
planning skill. This adaptation is an explicit review decision: its spec template
and publication instructions must yield to Cubit's Implementation Plan contract.
Review remains advisory to the existing Review Stage and publication controls;
skill completion never advances a Stage.

The table names candidate methods, not resolved identities. At configuration time,
main must resolve each selection against the selected runtime's actual catalog in
the correct execution directory. Duplicate names require an explicit source/scope
and runtime identity/path choice. A matching name alone is insufficient. Missing
or incompatible methods keep the slot visibly unavailable; no installation occurs.

## Visible Cubit adaptations

- Discovery and Planning use read-only authority. Documentation, specifications,
  and tickets are proposals returned through application contracts, not direct
  repository writes or tracker publication.
- Implementation may edit and test only in the Work Item Workspace. The
  `implement` skill's instruction to commit is overridden: only the application's
  human Implementation acceptance creates commits.
- Stage acceptance, Work Item creation, and Publication Approval remain explicit
  application/human decisions. Skill prose and successful Turns cannot grant them.
- The `code-review` skill requires two parallel review agents. The `grill-me`
  method delegates to `grilling`, which can require exploratory sub-agents.
  Unsupported delegation or missing helpers blocks the relevant invocation with
  an explanation; it is never silently replaced with a different method.
- Repository inspection, tracker access, and helper requirements must be checked
  against declared compatibility and available runtime capabilities. Arbitrary
  Markdown is not evidence that a replacement satisfies a slot's output contract.
- The selected package and explicitly required support content are bounded and
  captured with content identity. Canonical path checks reject symlink escapes,
  unsafe references, and unrelated content; directories are not recursively copied.
- Each attempt pins its method identity and relevant content. Before native
  dispatch, changed or missing packages block with an explicit review/restart
  action rather than silently invoking new content under an old selection.
- Selection, explicit native dispatch, and runtime-reported activity are separate
  observations. Native input proves dispatch, not activation.
- Preset edits affect future attempts. Existing attempts keep their methods and
  accepted inputs. Preset configuration does not store progress.

## Implementation reach and checks

The approved spec already identifies the test seams: main's public commands,
projections, and events with real serialized persistence and a fake runtime;
Electron UI behavior for inspection and replacement. No new test seam is proposed.

Implementation must reach the runtime catalog schema and cache, shared skill
identity and request contracts, mention serialization/autocomplete, Project preset
configuration and persistence, attempt method capture, and native dispatch. Both
manual Conversation sends and automatic Planning/Implementation starts must use
main-derived execution directories. Idea advisory contexts are main-owned inputs;
this task does not depend on a new Idea UI or implement ticket batch creation.

Existing inspection points include `ConversationService.loadSkills`,
`publicSkills`, manual send selection, `startPlanning`, `startImplementation`,
`CodexConversation.send`, shared Conversation schemas, and the renderer's skill
menu/search. Current public skills discard paths, and manual selection matches
names; these are the identity-loss points. Automatic Planning currently sends no
skills. Persisted Run methods and Project presets need explicit ownership rather
than renderer state or mutation of installed skills.

Each implementation checkpoint needs observable behavioral coverage. Focused
fake-runtime cases must cover duplicate names, missing helpers, changed/missing
packages, unsafe package boundaries, native inputs, automatic starts, and unchanged
active methods after preset edits. Electron must exercise preset inspection and
replacement on an existing Project. Explicit Prettier, lint, typechecking, affected
tests, and the full suite finish the task, followed by Standards/Spec review and PR.

## Continuation checkpoint

- Branch: `codex/prescribed-skill-workflow`.
- Starting branch: `codex/idea-discovery-workspace`.
- Base: `423ba67bc75cd4d2df71a0f62925f9f8c25aa179`.
- Pre-existing untracked files: `docs/skills-discovery-design-journal.md` and
  `docs/specs/`; preserve them and do not include them incidentally in commits.
- Completed: repository/domain inspection, local candidate skill inspection,
  initial mapping and adaptation proposal. No integration criteria are complete.
- The required mapping/adaptation review is complete; the user approved the
  concrete review package before integration implementation began.
- Implementation and validation are recorded in the pull request. The branch/base
  and pre-existing-file notes above describe the starting state, not current HEAD.
- Completion: all task-2 acceptance criteria, focused and complete journey checks,
  two-axis code review, commit, and requested pull request. Do not claim completion
  on the basis of this review document.
