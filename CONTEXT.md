# Cubit

Cubit coordinates human-guided software work with agentic execution inside a project's
canonical workspace.

## Language

**Project**:
An executable body of work backed by one canonical Git repository and a collection of Work Items.
_Avoid_: Board, arbitrary directory, non-Git workspace

**Conversation**:
A durable, Project-scoped exchange between a human and an Agent Runtime that may bind to one Work
Item and its Runs.
_Avoid_: Chat thread, Run, Agent Session

**Conversation Turn**:
One user request and the resulting Agent Runtime activity within a Conversation.
_Avoid_: Run, Agent Session, message

**Conversation Promotion**:
The explicit creation of a draft Work Item from a Conversation's original objective and a selected
plan or design, binding the Conversation to that Work Item and proposing the selection as its
Planning Stage Result without starting a Run.
_Avoid_: Automatic implementation, implicit Run start

**Work Item**:
A unit of project work that owns its Runs and moves through a human-guided lifecycle.
_Avoid_: Detached prompt, card-only task

**Diagnostic Report**:
A portable, automatically redacted snapshot of application failure details and
relevant Work Item evidence for bug reporting and remote debugging.
_Avoid_: Raw log dump, full Project backup

**Task Source**:
An external task-management system connected to a Project, such as ClickUp or GitHub Issues.
A Project may use multiple Task Sources independently of its repository integration and may also contain local Work Items.
_Avoid_: Repository integration, Agent Runtime

**External Task**:
A task owned by a Project's Task Source whose shared title and description remain authoritative there.
A task links to at most one Work Item within a Project; that Work Item owns the corresponding development activity in Cubit.
A Work Item has at most one authoritative External Task.
_Avoid_: Run, Stage, independently owned copy

**External Task Status**:
The status of an External Task in its Task Source, separate from the linked Work Item's development lifecycle.
Selected development events may update it through configured mappings without requiring a one-to-one correspondence.
_Avoid_: Stage, Work Item lifecycle

**Work Item Workspace**:
The dedicated Git branch and worktree in which a Work Item's Runs modify the Project. It begins
from an explicit committed base ref.
_Avoid_: Project's primary checkout, dirty implicit baseline

**Stage**:
A phase of a Work Item's workflow, such as Planning or Implementation, that may contain multiple
agentic iterations before human acceptance.
_Avoid_: Kanban column, agent session

**Run**:
A Work Item-owned execution within a Stage whose identity, state, and output survive UI closure. A
Run pins one Execution Profile and may coordinate multiple Agent Sessions when the work exceeds one
context window.
_Avoid_: Modal session, disposable command

**Execution Profile**:
The user-selected Agent Runtime, model, sandbox, and resource limits pinned to one Run. Changing
profile creates another Run rather than mutating an attempt already in progress.
_Avoid_: Provider default, automatic model switch

**Agent Session**:
A context-bounded interaction between a Run and an Agent Runtime. A Session is replaceable without
ending the larger Run.
_Avoid_: Run, stage

**Checkpoint**:
An automatically produced, structured transfer of a Run's current goal, decisions, verified work,
blockers, and next action between Agent Sessions.
_Avoid_: Full transcript, free-form recap

**Action Ledger**:
The compact retained history of a Run's commands, changed files, permission decisions, timestamps,
and outcomes after raw transcript retention ends.
_Avoid_: Full transcript, agent summary

**Stage Result**:
The stage-specific evidence offered for progression: a plan from Planning, workspace changes and
verification from Implementation, or findings and a verdict from Review.
_Avoid_: Raw chat output, checkpoint

**Stage Acceptance**:
The human decision that a Stage's result is acceptable and the Work Item may advance.
_Avoid_: Tool approval, permission prompt

**Agent Runtime**:
The harness that conducts an agentic workflow, invokes tools, and enforces execution policy;
Codex is one Agent Runtime.
_Avoid_: Provider, model provider

**Model Provider**:
The service that hosts and samples models used by an Agent Runtime; Ollama and LM Studio are Model
Providers.
_Avoid_: Agent runtime, harness

**Model Target**:
A model and endpoint combination that an Agent Runtime advertises as executable. Execution Profiles
select compatible Model Targets rather than constructing arbitrary runtime/provider combinations.
_Avoid_: Unvalidated model pairing, display-only provider configuration

**Access Scope**:
The filesystem and machine boundary granted to a Run: read-only, workspace-write, or full-machine
access.
_Avoid_: Approval mode, implicit privilege

**Interaction Mode**:
Whether a Run handles actions autonomously or pauses for a human decision when its Agent Runtime
requests additional authority.
_Avoid_: Access scope, sandbox

**Permission Request**:
A Run-owned request for specific additional authority that pauses supervised execution until the
human allows it once, allows it for that Run, or denies it.
_Avoid_: Stage acceptance, generic blocker

**Publication Approval**:
The human decision authorizing reviewed local changes to affect external or shared systems, such as
push, pull-request creation, merge, deployment, or release.
Explicitly enabled Project task-sync rules provide standing approval only for their configured external task updates.
An explicitly enabled Project Auto-merge setting provides standing approval only to merge pull requests whose Review succeeded.
_Avoid_: Command permission, review completion

**Merge**:
The human-approved integration of a Work Item's pull request into its target branch using a Merge
Method. A merge observed on the repository host completes the Work Item regardless of who performed it.
_Avoid_: Push, local completion

**Merge Method**:
How a pull request's commits enter the target branch: squash, merge commit, or rebase. Each Project
has a default, squash unless changed, which a single Merge may override among methods the repository allows.
_Avoid_: Merge strategy, update method

**Auto-merge**:
Merging a pull request without a further human action once its requirements pass, performed by the
repository host's native auto-merge; Cubit only enables or cancels it. Required human reviewers belong
in the host's branch protection. It is off by default, may be requested per pull request, and never
applies to a pull request opened without a successful Review.
_Avoid_: Merge queue, automatic Review acceptance, Cubit-performed merging

**Agent Credits**:
Attribution that names an agent or its harness as an author, such as co-author trailers and
"generated with" footers. Cubit removes them by default from text it publishes: commit messages,
pull request descriptions, and merge messages.
_Avoid_: Human co-author, provenance record

**Run Budget**:
The user-selected limits on elapsed time, automatic Session restarts, and repeated failures. Usage
limits apply only when an Agent Runtime reports them reliably.
_Avoid_: Guessed monetary cost, unbounded retry loop

## Current Invariants

**Execution Slot**:
The MVP permits one active Run application-wide. User-configurable concurrency is a later product
capability, not part of the current Run contract.
_Avoid_: Per-modal runner, implicit global lock

**MVP Workflow**:
Every Work Item follows one product-defined Stage sequence. Custom workflows and workflow editing
are later capabilities.
_Avoid_: Per-item workflow builder, duplicated lifecycle enum

**Model Routing**:
The human selects each Run's Execution Profile. Recommendations may be presented, but automatic
profile selection requires a future explicit allowlist.
_Avoid_: Silent model switching, speculative smart router

**Autonomous Execution**:
In autonomous mode, a Run proceeds without command-level approval inside its Access Scope. In
supervised mode, additional authority produces a Permission Request visible outside the Run modal.
_Avoid_: Conflating access with interaction, silently denied request

**Review Gate**:
Human Implementation acceptance advances the Work Item to a model-confirmed Review Conversation.
Automated checks finish before the review agent checks compliance with Project standards and
fulfillment of the Work Item. Re-acceptance preserves the Review Conversation and Model Target,
reruns checks, and reassesses prior findings against the new changes. Projects with a valid GitHub
remote complete on PR merge; other Projects complete through human acceptance in Review.
Unresolved actionable findings can generate an editable implementation change prompt. Sending that
prompt resumes the existing Implementation Conversation; generating it alone does not start changes.
An accepted implementation on a published branch may open a PR without a successful Review after
explicit human confirmation. This override preserves the acceptance and publication checks.
_Avoid_: Treating agent completion as human acceptance

**Distinct Waiting States**:
Awaiting a human decision, blocked on a recoverable condition, and terminal failure are separate
states. Work Item presentation is derived from Stage and Run state rather than stored separately.
_Avoid_: Generic failure, independently mutable Kanban status

**Run Stop Conditions**:
A Run stops for a Stage result, an exhausted user-defined budget, a repeated blocker after bounded
recovery, or explicit cancellation. Context exhaustion creates a Checkpoint and another Session.
_Avoid_: Treating session completion as Run completion

**Run Continuity**:
Human answers and resolved blockers resume the same Run, while context exhaustion creates another
Session. A changed Execution Profile or Git base creates another Run.
_Avoid_: Mutating a terminal Run, treating every continuation as a new Run

**Application Closure**:
Modal closure and navigation leave a Run active. For the MVP, application closure asks whether to
cancel; explicit quit cleans up the Run, and renderer failure fails it safely.
_Avoid_: Silent cancellation, MVP background service

**Local Change Authority**:
Implementation and Review Conversations may edit and test only in their Work Item Workspace.
Agents never create commits; the application commits on human Implementation acceptance and when
preparing Review changes for publication or local completion. Review preparation reruns checks.
Externally visible mutations require Publication Approval.
_Avoid_: Autonomous publication, modifying the primary checkout

**Deterministic Coordination**:
The MVP coordinates stages, budgets, checkpoints, execution slots, and stop conditions with
deterministic application logic rather than a supervisory AI model.
_Avoid_: AI scheduler, model-selected lifecycle transitions

**Domain Authority**:
The Electron main process owns authoritative Project, Work Item, Stage, Run, Checkpoint, and
Permission Request state. The renderer sends validated commands and displays queryable projections.
_Avoid_: Renderer-owned execution state, duplicated authority

**Connect First**:
Cubit connects to externally managed Model Provider servers by default. It manages a server only
when the adapter can prove ownership of that exact instance.
_Avoid_: Inferred daemon ownership, stopping an external server

**Run Lease**:
An active Run reserves its immutable Execution Profile and required connections. Conflicting
configuration changes wait or fail, and cancellation aborts startup as well as active Sessions.
_Avoid_: Live profile mutation, uninterruptible discovery

**Default Authority**:
Runs default to autonomous workspace-write access. Full-machine access is selected per Run with a
warning and is never remembered as the default.
_Avoid_: Implicit full access, persisted dangerous default
