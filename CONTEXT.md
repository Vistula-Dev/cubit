# Cubit

Cubit coordinates human-guided software work with agentic execution inside a project's
canonical workspace.

## Language

**Project**:
An executable body of work backed by one canonical Git repository and a collection of Work Items.
_Avoid_: Board, arbitrary directory, non-Git workspace

**Conversation**:
A durable, Project-scoped exchange between a human and an Agent Runtime that may bind to one Work
Item and its Runs. An archived Conversation leaves the list but keeps everything else, and its next
Turn restores it.
_Avoid_: Chat thread, Run, Agent Session

**Conversation Turn**:
One user request and the resulting Agent Runtime activity within a Conversation. Messages that steer
it while it runs belong to it, use its branch and permission, and start no other Turn or Run.
_Avoid_: Run, Agent Session, message

**Conversation Promotion**:
The explicit creation of a draft Work Item from a Conversation's original objective and a selected
plan or design, binding the Conversation to that Work Item and proposing the selection as its
Planning Stage Result without starting a Run.
_Avoid_: Automatic implementation, implicit Run start

**Idea**:
A human's early objective, explored in one or more Conversations before any Work Item exists. It
collects findings, questions, and decisions, and may be personal or attached to a Project.
_Avoid_: Work Item, draft ticket, backlog entry

**Discussion Context**:
What one Conversation of an Idea may know of it, saved on that Conversation. Shared Idea context adds
the other discussions, adopted decisions, and questions to the objective. Decisions only adds the
adopted decisions and, if wanted, the questions. Independent assessment adds nothing. Each may read the
attached Project while it is selected, and none may write. Changing to a narrower context starts a new
Agent Session, and leaves out the earlier messages of that Conversation unless the human keeps them.
_Avoid_: Permission, Specification sources

**Research Baseline**:
The Project, repository, branch, commit, and uncommitted files that one Turn of an Idea read, saved on
that Turn. A finding takes it from its source Turn. It is marked as changed during research if the
commit or the local changes differ when the Turn ends, and is unknown where Git cannot tell.
_Avoid_: Copy on the finding, Workspace base commit

**Specification**:
The problem, intended behavior, and testable requirements of an Idea, saved as numbered revisions.
Only a revision that a human reviewed can be broken down into work.
_Avoid_: Implementation Plan, prompt, Conversation summary

**Specification Sources**:
The Conversations of an Idea that its Specification is drafted from. Every one is, also a new or an
archived one, until the human excludes it. Only messages of completed Turns count. Excluding a
Conversation withholds its messages and the findings that only it supports, never adopted decisions
or answers, and a draft names the Conversations that it really used.
_Avoid_: Discussion Context, selected Conversation

**Breakdown**:
The proposed tickets that together cover a reviewed Specification, with their scope exclusions,
acceptance criteria, and blockers. Approved tickets become Work Items that keep an immutable copy of
the accepted scope.
_Avoid_: Implementation Plan, automatic Work Item creation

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
from an explicit committed base ref: the checked-out branch of the Project, first fast-forwarded to
its upstream if it is only behind.
_Avoid_: Project's primary checkout, dirty implicit baseline

**Change Set**:
The files that differ from the base commit of a Work Item Workspace, identified by their exact
content. New changes are those since the last acceptance; the rest is already accepted. If they
cannot be read, they are unavailable, which never means that there are none.
_Avoid_: Diff, uncommitted changes

**Stage**:
A phase of a Work Item's workflow, such as Planning or Implementation, that may contain multiple
agentic iterations before human acceptance.
_Avoid_: Kanban column, agent session

**Run**:
A Work Item-owned execution within a Stage whose identity, state, and output survive UI closure. A
Run pins one Execution Profile and spans the Conversation Turns that continue it.
_Avoid_: Modal session, disposable command

**Execution Profile**:
The user-selected Agent Runtime and model, with the time limit, pinned to one Run. Changing
profile creates another Run rather than mutating an attempt already in progress.
_Avoid_: Provider default, automatic model switch

**Agent Session**:
The provider's own thread behind a Conversation. If the provider loses it or cannot make room in it,
Cubit starts another one once and hands over the retained records: accepted plans and decisions
always, other messages whole while they fit, and the rest in a file that exists while a Turn runs.
A rewind, a restored attempt, a provider switch, or selecting the Project of a discussion again starts
a new one with the same handover.
Records from before a reset, such as a new planning attempt or Run, are never handed over.
_Avoid_: Run, stage

**Saved Version**:
A numbered commit on the Work Item branch that holds the files after an implementation Turn or after
the user's own edits. Saving is not Stage Acceptance, and a number is never used twice. Going back
to a Saved Version adds a new one with the same files, never resets the branch, and moves the later
messages to an Earlier Attempt. Accepted work that is undone this way needs acceptance and Review
again.
_Avoid_: Checkpoint, revision, branch reset

**Earlier Attempt**:
Conversation Turns that were cut off by going back. They stay readable, the agent no longer sees
them, and they can return together with the Saved Version that held their files.
_Avoid_: Deleted messages, Conversation branch

**Action Ledger**:
The compact retained history of a Run's commands, changed files, permission decisions, timestamps,
and outcomes after raw transcript retention ends.
_Avoid_: Full transcript, agent summary

**Stage Result**:
The stage-specific evidence offered for progression: a plan from Planning, workspace changes and
verification from Implementation, or findings and a verdict from Review.
_Avoid_: Raw chat output

**Stage Acceptance**:
The human decision that a Stage's result is acceptable and the Work Item may advance.
_Avoid_: Tool approval, permission prompt

**Agent Runtime**:
The harness that conducts an agentic workflow, invokes tools, and enforces execution policy;
Codex is one Agent Runtime.
_Avoid_: Provider, model provider

**Model Provider**:
The service that hosts and samples models used by an Agent Runtime; OpenAI and Anthropic are Model
Providers.
_Avoid_: Agent runtime, harness

**Model Target**:
A model and endpoint combination that an Agent Runtime advertises as executable. Execution Profiles
select compatible Model Targets rather than constructing arbitrary runtime/provider combinations.
_Avoid_: Unvalidated model pairing, display-only provider configuration

**Conversation Permission**:
What an agent may do during one Conversation Turn, chosen when it is sent: Restricted reads only,
Always ask and Allow safe pause for a human decision, and Allow all does not ask. The Agent Runtime
is told to keep writes inside the Turn's working directory and enforces that itself.
_Avoid_: Run-wide access mode, sandbox setting

**Permission Request**:
A request by an agent for one action that its Conversation Permission does not already allow. The
Turn pauses until the human allows it once, allows it for the rest of the Run, or denies it.
It expires if the Turn ends first, and can then never be answered.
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
The wall-clock limit of one Run. A Turn that is still running when it passes is stopped.
_Avoid_: Guessed monetary cost, unbounded retry loop

## Current Invariants

**Execution Slot**:
Work Item Runs share an application-wide capacity, configurable from 1 to 16 and defaulting to 4.
Lowering the limit leaves active Runs uninterrupted and prevents new claims until capacity is available.
A place is one unit of this capacity. A refused start names the Runs that hold the places.
Project and Idea Conversations do not consume this capacity.
_Avoid_: Per-modal runner, implicit global lock

**Active Work**:
Everything Cubit is doing now: Runs, Conversation Turns, pushes and provider updates. It is derived
from the services that do the work, never stored, and sent to every window when it changes.

**MVP Workflow**:
Every Work Item follows one product-defined Stage sequence. Custom workflows and workflow editing
are later capabilities.
_Avoid_: Per-item workflow builder, duplicated lifecycle enum

**Model Routing**:
The human selects each Run's Execution Profile. Recommendations may be presented, but automatic
profile selection requires a future explicit allowlist.
_Avoid_: Silent model switching, speculative smart router

**Turn Authority**:
The Conversation Permission of a Turn is the only source of what its agent may do. The first Turn of
a Run uses Allow all, and later Turns use the permission chosen in the composer. A request that is
not allowed becomes a visible Permission Request or a recorded refusal.
_Avoid_: Second authority setting on the Run, silently denied request

**Review Gate**:
Human Implementation acceptance advances the Work Item to a model-confirmed Review Conversation.
Automated checks finish before the review agent checks compliance with Project standards and
fulfillment of the Work Item. Re-acceptance preserves the Review Conversation and Model Target,
reruns checks, and reassesses prior findings against the new changes. A Project's explicit delivery
choice determines whether Work Items complete on GitHub PR merge or through human acceptance in Review, which
merges the verified commit into the Work Item's clean source branch in the primary checkout.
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
A Run ends with an accepted Stage Result or a failure, including its wall-clock limit and a restart
of the application while it was working. Stopping a Turn pauses its Run.
_Avoid_: Treating session completion as Run completion

**Run Continuity**:
Human answers and resolved blockers resume the same Run. A changed Execution Profile or Git base
creates another Run. When a full or lost Agent Session is replaced, the new one continues the same Run
from the state that Cubit holds now: the accepted plan, the Workspace and its branch, recorded actions,
and current Review evidence. A Turn that already started to work is not sent again, and a Workspace on
another branch pauses the Run until a person returns to the right one. No record that is handed over
grants a permission, accepts a plan, or approves work.
_Avoid_: Mutating a terminal Run, treating every continuation as a new Run

**Application Closure**:
Modal closure and navigation leave a Run active. For the MVP, application closure asks whether to
cancel; explicit quit cleans up the Run, and renderer failure fails it safely.
_Avoid_: Silent cancellation, MVP background service

**Local Change Authority**:
Implementation and Review Conversations may edit and test only in their Work Item Workspace. Idea and
Planning Turns are read-only. A Project Conversation without a Work Item works in the Project checkout
with the Conversation Permission chosen for each Turn.
Only one Conversation at a time may run a writing Turn in a checkout, and nobody switches its branch
while a Turn uses it. When the checkout was switched outside Cubit, the user chooses the branch before
the Turn starts. Cubit never stashes or discards local changes to switch a branch.
Agents never create commits; the application commits Saved Versions, on human Implementation
acceptance, and when preparing Review changes for publication or local completion. It also makes the
first commit of a Project's repository in the primary checkout when the user asks for it on the board.
For Projects using local delivery, human Review completion merges the verified commit into the clean source branch in the
primary checkout. Review preparation reruns checks. Externally visible mutations require Publication
Approval.
_Avoid_: Autonomous publication, unapproved modification of the primary checkout

**Deterministic Coordination**:
The MVP coordinates stages, budgets, execution slots, and stop conditions with
deterministic application logic rather than a supervisory AI model.
_Avoid_: AI scheduler, model-selected lifecycle transitions

**Domain Authority**:
The Electron main process owns authoritative Project, Work Item, Stage, Run, and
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

## Later Capabilities

These were agreed in the [original design](docs/agentic-execution-design.md) and are not built. Do
not rely on them, and move them above only together with the code.

- **Checkpoint**: a structured transfer of a Run's goal, decisions, verified work, blockers, and next
  action, so that another Agent Session can continue after one context window is exhausted.
- **Wider Run Budgets**: limits on automatic Session restarts, repeated failures, and usage.
- **Full-machine access**: write access outside the workspace, selected per Run with a warning and
  never remembered as the default.
