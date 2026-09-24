# Adding implementation runs

We will add proper implementation runs to the application. This will require careful Git management and agent wiring.

## Git worktree

- Each Implementation Run must start from a clean Git state. If the current Git branch in the project repository is not clean, the application must show an error and prevent starting a run. The application MUST NOT take any action to clean the branch by itself.
- The implementation run must happen entirely in a separate Git worktree. A primary implementation branch should be created from the current checkout of the repository.
- The agent is allowed to create additional branches and merge them back into the primary branch if required. However, the run should end with a single Git head.
- The agent is allowed to create commits within the run worktree.
- The run MUST NOT make any changes to branches outside its worktree, such as commits, merges, or rebases.
- The run MUST NOT interact with any remote repositories, for example by creating a pull/merge request or releasing a version.
- If multiple Agent Runs are needed for one Work Item (e.g. due to errors), they should use the same Git worktree.
- The Git worktree should be cleaned up only after the Work Item is fully completed.

The following Timeline events are needed for this section:

- Git Worktree Created (Info); this event must preserve the repository path, branch name, and the hash of the commit used as worktree base

## Lifecycle

The following lifecycle states will be used:

- `implementation_pending`
- `implementing`
- `implementation_paused`
- `implementation_failed`
- `implementation_cancelled`

All success states belong to the "Implementation" Kanban column. All non-success states belong to the "Attention" column.

Add a placeholder `implementation_complete` state.

## Agent setup

- This stage can use both online and local models.
- Online models must function well. Local models need not deliver high-quality output, but they must strictly follow the rules (e.g. Git principles, execution limits).
- The model must have unbounded read-write access to the repository within the run worktree. It must not have access to other Git branches or any file outside the repository.
- Online models must have broad access to any tools, skills, hooks, and MCPs installed at user level. Project-level settings are deferred.
- Local models must have reasonable access to tools and skills, balancing capability with context saturation.
- The agent must receive the approved version of the Implementation Plan as context. Earlier evidence is redundant.
- Execution limits must be strictly enforced, even if the provider does not handle them natively.

## Timeline events

The following timeline events will be used during implementation:

- Implementation Started (Decision); must preserve the selected model target, reasoning effort (if relevant), and execution limits
- Implementation Agent Delta (Debug); must preserve the delta content
- Implementation Tool Used (Debug); must preserve the tool used and any relevant parameters
- Implementation Command Run (Debug); must preserve the exact command executed and its output
- Implementation Finished (Info); must preserve agent output, if any
- Implementation Warning (Warning)
- Implementation Error (Error)

## Interface

### Starting and controlling implementation

There should be a view to control the implementation run. It should allow the user to:

- select the model end reasoning effort
- set and change execution limits
- start an implementation run
- pause and resume the implementation run
- inject user messages into the implementation run (use the existing conversation mechanics as the base)
- cancel the implementation run
- see relevant information about the progress of the run.

The view should display the suggestions from the Execution Proposal until the run is started.

### Viewing implementation results

There should be an implementation results view. This is not yet an approval view. The results view should offer a neat display of Git changes from the base to the head of the run worktree.

## Existing implementation

There is some code related to implementation runs already in the codebase. The mechanisms described in this document are the only correct implementation. If needed, modify the existing code to match the rules here.

## Final remarks

Confirm you have read this document in full. Before writing any code, ask questions to clarify any uncertainties in the task. Once satisfied, divide the task into verifiable steps and wait for confirmation. Good luck.
