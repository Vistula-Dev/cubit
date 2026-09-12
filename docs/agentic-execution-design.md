# Agentic Execution Design

Status: accepted product direction, pre-implementation  
Recorded: 12 September 2026  
Scope: replacement design for the `Agent-Runtimes` branch

## Purpose

AI-Agile is not merely a UI for sending one prompt to a local model. It coordinates long-running,
human-guided software work across planning, implementation, and review. This document records the
decisions needed to replace the current modal-owned Run prototype without losing its useful
provider and process work.

The concise project vocabulary lives in [`CONTEXT.md`](../CONTEXT.md). This document explains the
relationships, invariants, deferred work, and implementation order behind that vocabulary.

## Product model

```text
Project
└── Work Item
    ├── Work Item Workspace (Git branch + worktree)
    └── ordered Stages
        ├── Runs
        │   ├── Execution Profile
        │   ├── Agent Sessions
        │   ├── Checkpoints
        │   └── Action Ledger
        └── Stage Result
```

- A **Project** is backed by one canonical Git repository.
- A **Work Item** is a unit of project work and owns its execution history.
- A **Stage** is a workflow phase. The MVP has one product-defined workflow; a workflow editor is
  not part of the MVP.
- A **Run** is one immutable execution attempt within a Stage. It survives UI navigation and may
  span multiple context windows.
- An **Agent Session** is one context-bounded interaction with an Agent Runtime. Context exhaustion
  ends a Session, not its Run.
- An **Execution Profile** is pinned to a Run. Changing its runtime, model target, access scope, or
  Git base creates another Run.

## MVP workflow and human gates

The MVP workflow is Planning → Implementation → Review.

1. **Planning** produces an implementation plan or handoff. A human must accept it before
   Implementation begins.
2. **Implementation** operates autonomously until it produces workspace changes and a verification
   report. Completion creates a review candidate; it is not human acceptance.
3. **Review** shows the human the changed files, complete diff, checks, and agent report. Acceptance
   moves the Work Item to Done. Rejection returns it to Implementation with review comments.

Stage and Run state are authoritative. The Kanban column and other Work Item presentation are
derived from them; they must not be independently mutated into contradictory states.

Awaiting a human, blocked, and failed are different conditions:

- **Awaiting human** means execution can continue after a decision, answer, or supervised
  permission response.
- **Blocked** means a recoverable external condition remains after bounded automatic recovery.
- **Failed** is a terminal attempt whose recovery budget was exhausted or which cannot safely
  continue.

Completed, cancelled, and failed Runs are immutable. A human answer or resolved blocker resumes the
same Run. Context exhaustion creates a new Agent Session in that Run. A changed Execution Profile
or Git base creates a new Run.

## State ownership and UI behavior

The Electron main process is authoritative for Project, Work Item, Stage, Run, Checkpoint, and
Permission Request state. It exposes validated commands, queries, and event subscriptions. The
renderer displays projections of that state; no modal or component owns execution state.

This gives the following behavior:

- closing a Run modal or navigating elsewhere does not stop or detach the Run;
- reopening any relevant view can query current state and replay retained output;
- the MVP has one explicit application-wide execution slot;
- a second start request reports the active Run rather than failing generically;
- closing the application with active work asks whether to cancel;
- explicit quit cancels and cleans up owned processes;
- a renderer failure fails active work safely rather than leaving an invisible process.

A tray, background service, configurable concurrency, and restart recovery are later capabilities.
Disk persistence can be added when Work Item persistence is implemented, without changing which
process owns the state.

## Deterministic coordination

The MVP uses a deterministic Run Coordinator. It owns:

- the single execution slot;
- Stage and Run transitions;
- execution dependency leases;
- budgets and bounded retry decisions;
- Checkpoint requests and Session continuation;
- stop, cancellation, blocker, and human-wait semantics.

The coordinator is not an AI supervisor. Agent Runtimes do intellectual work; application logic
enforces lifecycle rules. Automatic model routing is deferred. For the MVP, a human selects each
Run's Execution Profile. A Planning result may recommend a profile, but the application does not
silently change models or consume another subscription.

## Runtime and model boundaries

An **Agent Runtime** is the harness that conducts the agent loop, invokes tools, and applies runtime
policy. Codex is the first runtime; Claude Code and OpenCode are possible later adapters.

A **Model Provider** hosts and samples models. Ollama and LM Studio are Model Providers, not Agent
Runtimes.

An Agent Runtime advertises compatible **Model Targets**. An Execution Profile selects one of those
targets instead of forming an arbitrary runtime × provider × model combination. A Model Target
includes the provider endpoint needed for execution, so a custom Ollama or LM Studio port cannot be
used for health checks while execution silently falls back to a default port.

Do not introduce a generic Agent Runtime interface solely for Codex. Keep the boundary explicit and
extract the shared adapter contract when a second runtime is implemented. The Model Provider side
already has multiple implementations and may share a small adapter contract where their behavior
actually overlaps.

Local model servers are connect-first. AI-Agile may manage a server only when it can prove ownership
with a process handle or runtime-issued instance identity. It must not infer ownership merely because
an endpoint became available. LM Studio daemon management is deferred.

An active Run leases its Agent Runtime, selected Model Target, endpoint configuration, and Work Item
Workspace. Conflicting settings changes are rejected while the lease is active. Cancellation aborts
startup immediately instead of waiting for discovery or full model enumeration.

## Access and human interaction

Execution policy has two independent axes:

1. **Access scope:** read-only, workspace-write, or full-machine access.
2. **Interaction mode:** autonomous or supervised.

Every Agent Runtime adapter must map these choices to native runtime behavior or reject an
unsupported combination. It must never silently broaden or weaken the selected policy.

Runs default to autonomous workspace-write access. Full-machine access is chosen per Run, displays
a prominent warning, and is never retained as the default.

In supervised mode, a Permission Request pauses its Run and remains visible outside the originating
modal. The MVP offers:

- allow once;
- allow the exact capability for the remainder of this Run; or
- deny.

Permanent permission grants wait for persisted approvals and audit history. Permission Requests are
not Stage acceptance.

Autonomous local work does not authorize external side effects. Push, pull-request creation, merge,
deployment, release, and similar mutations require **Publication Approval**.

## Git isolation and publication

Git is mandatory for MVP Projects. Each Work Item receives a dedicated branch and worktree created
from an explicit committed base ref. Runs never silently inherit a dirty primary checkout.

Agents may edit, test, and create append-only local commits in the Work Item Workspace. They may not
automatically rebase, rewrite history, force an operation, merge, push, deploy, or publish. Review
compares the entire Work Item branch against its recorded base, including any remaining dirty diff.

Unpublished or dirty worktrees are never deleted automatically. Cleanup is a separate explicit user
action. Publication occurs only after human Review and Publication Approval.

## Checkpoints, retention, and budgets

The Run Coordinator requests a Checkpoint automatically before replacing an Agent Session. A
Checkpoint contains:

- current objective and Stage;
- accepted decisions and constraints;
- completed work with file or artifact references;
- Git branch, HEAD, and dirty-file summary;
- verification performed and results;
- blockers and failed approaches;
- exact next action and completion criteria; and
- Agent Runtime, model, and Session provenance.

Checkpoint revisions are small and append-only. The newest revision resumes the Run; older revisions
provide inexpensive audit history. The workspace and Git state remain authoritative for code—the
agent-authored Checkpoint does not override them.

Full conversation history remains local only until Stage acceptance by default. Afterwards, retain
Checkpoints, Stage Results, and a compact Action Ledger of commands, changed files, permission
decisions, timestamps, and outcomes. Raw transcript retention or export is opt-in.

A Run Budget limits elapsed time, automatic Session restarts, and repeated failures. Usage or cost
limits are enforced only when an Agent Runtime reports them reliably. Budget exhaustion produces a
Blocker rather than pretending the underlying work failed.

## Assessment of the current branch

Treat the existing Run implementation as a spike, not as the final public contract.

### Preserve and adapt

- provider discovery and bounded local endpoint checks;
- strict protocol validation;
- safe credential storage and renderer redaction boundaries;
- owned-process JSON-lines handling and process-tree cleanup;
- the CI/manual split between deterministic tests and machine-dependent local-model tests.

### Replace or reshape

| Current shape                                                | Required shape                                                        |
| ------------------------------------------------------------ | --------------------------------------------------------------------- |
| `RunPanel` owns Run identity, state, and output              | Renderer queries and subscribes to main-owned Run projections         |
| Run request contains arbitrary `cwd`                         | Request identifies a Work Item; main derives its leased worktree      |
| `CodexRun` equals one Codex thread and one turn              | Codex executes an Agent Session inside a longer-lived Run             |
| `ProviderManager` owns provider checks and one transient Run | Run Coordinator owns Runs; runtime/provider services own integrations |
| Codex, Ollama, and LM Studio share one Provider type         | Agent Runtime and Model Provider are separate concepts                |
| Runtime and provider/model are freely selected               | Execution Profile selects an advertised compatible Model Target       |
| `on-request` is displayed but every request is declined      | Supervised mode surfaces retained Permission Requests                 |
| Provider status is the only busy signal                      | An active Run leases its exact dependencies and configuration         |
| Modal closure discards observability                         | Run state and retained output are queryable after navigation          |
| Work Item lifecycle and Run lifecycle are unrelated          | Work Item presentation derives from Stage and Run state               |

Known prototype behaviors that must not survive the redesign:

- closing the modal can leave an invisible, uncontrollable active Run;
- provider settings can invalidate dependencies during active execution;
- startup cancellation can wait behind provider checks and sequential model enumeration;
- custom local-provider ports may be checked without being used by Codex execution;
- LM Studio ownership is inferred without a durable process or instance identity; and
- generic errors hide which recoverable condition actually blocked a Run.

## Jira replanning order

Use the following as epics or vertical slices. Do not start with multi-runtime abstraction or
workflow configuration.

1. **Authoritative domain state**
   - Define validated Project, Work Item, Stage, Run, Session, and state projection contracts.
   - Move authority to the main process.
   - Derive Kanban presentation from workflow state.
2. **Git-backed Projects and Work Item Workspaces**
   - Register and validate a canonical repository.
   - Create a branch/worktree from an explicit clean base.
   - Derive execution paths in main; remove renderer-supplied `cwd`.
3. **Single-slot Run Coordinator**
   - Start, query, subscribe, cancel, block, resume, and replay retained output.
   - Preserve control across modal closure.
   - Lease exact runtime, target, configuration, and workspace dependencies.
4. **Codex Agent Session integration**
   - Recast the current Codex code as Session execution inside a Run.
   - Support multiple turns and bounded startup cancellation.
   - Advertise only verified Model Targets, including their endpoints.
5. **Planning, Implementation, and Review results**
   - Add accepted Planning handoff.
   - Produce Implementation review candidates.
   - Display full code/diff/check evidence and support reject-to-Implementation.
6. **Automatic Checkpoints and continuation**
   - Capture the agreed structured Checkpoint.
   - Continue with another Session without changing Run identity.
   - Retain the Action Ledger and apply transcript retention policy.
7. **Access and interaction modes**
   - Map access scope and interaction mode through Codex.
   - Surface Permission Requests centrally.
   - Keep Publication Approval separate from runtime permissions.
8. **CI-safe behavioral coverage**
   - Test main-owned Run recovery after renderer/modal detach.
   - Test workspace derivation and rejection of arbitrary paths.
   - Test dependency leases, immediate startup cancellation, permissions, and terminal immutability.
   - Keep actual Ollama and LM Studio inference tests manual and outside CI.

Each slice should leave one end-to-end behavior usable. Configurable workflows, parallel Runs,
automatic model routing, permanent grants, managed LM Studio, background execution, restart recovery,
and hosted transcript retention remain explicitly deferred.

## Candidate ADRs

If this direction survives implementation, record separate ADRs for the decisions most expensive to
reverse:

1. main-process ownership of domain and execution state;
2. one Git branch/worktree per Work Item;
3. Agent Runtime and Model Provider as separate concepts; and
4. deterministic orchestration with explicit human Stage and Publication gates.
