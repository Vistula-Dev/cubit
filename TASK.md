# Adding the difficulty estimator

We need to implement difficulty estimation for Work Items. We will need to perform several changes to the codebase to make it work correctly.

## Work Item Timeline

Each Work Item must now have a Timeline. This will be the authoritative source of information about everything that happened in the Work Item. It must be a durable record: once an entry is added to the timeline, it must not ever leave it. In particular, if a Work Item returns to an earlier stage (e.g. because the user rejected an implementation), that must be recorded, and the prior events must stay as evidence.

Each timeline entry must have:

- a unique ID
- entry timestamp
- an Entry Type
- a one-line description for display
- payload as required

In the future, entries will need to record the user who caused the event (if relevant), but this is deferred until we have a user system.

An Entry Type is a semantic description of the recorded event. It will be drawn from a catalog, which will expand as the project develops. Each Entry Type has an associated Entry Level. The following Entry Levels will be used, from most to least important:

- Fate (only used for WI creation, WI completion, and terminal WI failure)
- Decision (specific inputs from the user that determine Work Item fate, e.g. accepting an implementation plan)
- Error (any issue from which the system cannot recover without user intervention, may or may not fail the Work Item; generally corresponds to errors in the tools inside)
- Warning (an issue which deserves user attention, but which does not prevent correct progress; generally corresponds to warnings in tools, or to fixable errors)
- Info (relevant information which is not an issue, e.g., completion of an agent run)
- Debug (highly detailed information for diagnosing complex issues, e.g., non-final agent deltas in runs).

For now, we will have the following Entry Types for jobs with assistance:

- Work Item Created (Fate)
- Execution Proposal Requested (Decision)
- Execution Proposal Ready (Info)
- Execution Proposal Failed (Error)

Each entry must be recorded automatically as soon as the relevant action or event occurs.

Deleting a Work Item is destructive, and discards the timeline.

### Jobs without assistance

Jobs without assistance will generate different Timeline Events. The following additional Event Types will be needed:

- Moved to Draft (Decision)
- Moved to Planning (Decision)
- Moved to Implementing (Decision)
- Moved to Review (Decision)
- Moved to Complete (Decision)

### Kanban drag-and-drop

Drag-and-drop should now be disabled for Work Items with assistance. It should work as before for items without assistance, except state changes should be recorded.

### Timeline display

The timeline should be displayed in the Work Item viewer. For now, make a crude, unfiltered display, replacing the obsolete model call form.

## Work Item lifecycle

Work Items will have a different lifecycle depending on whether they have automation (assistance) enabled.

Work Items without assistance will have a simple lifecycle:

- draft
- planning
- implementing
- review
- completed

Work Items with assistance will have a much more elaborate lifecycle with multiple steps and gates. For the time being, the following steps will be relevant:

- draft (task drafting by a human, automation not started)
- execution_proposal (an execution proposal is being or has been generated), belongs to the Planning Kanban stage
- execution_proposal_failed (generating the execution proposal has failed); this belongs to the Attention Kanban stage, but it is a non-terminal error

## Execution Proposal

The Execution Proposal is a brief, structured estimate of the effort and tooling required to complete an automated Work Item. It is not a full implementation plan; that comes later in the process. It is generated locally (Ollama/LM Studio) with a generally lightweight LLM.

### Structure

Each Execution Proposal must contain:

- a difficulty estimate
- a model category recommendation
- a reasoning effort recommendation
- a rationale
- an uncertainty estimate
- a missing context description
- proposed execution limits

The difficulty estimate must use the following scale:

- trivial (change to one or a few lines)
- easy (minor changes that affect one small section of the project)
- medium (changes affecting several components or mechanics)
- high (important changes in multiple places, or adding major new elements)
- very high (major changes across various sections of the project)
- monumental (changes tantamount to a complete rewrite, or requiring a fundamental change of the tech stack)

The estimate should account for the state of the project: the same change may be more impactful in some setups than in others. It must not be based on blindly counting affected components, but rather on a qualitative assessment of the impact of the changes.

Since we currently have no reliable data on model performance, and model availability may change with time, use generic terms for model-related recommendations. For the model, use the scale: fast (like GPT Luna, Claude Haiku), balanced (GPT Terra, Claude Sonnet), strong (GPT Sol, Claude Opus), colossal (GPT Astra, Claude Fable). For the reasoning effor, use the scale: low, medium, high, very high.

The rationale should explain the decisions on difficulty, model, and thinking level. It should be reasonably terse, but without a hard word limit.

The uncertainty estimate should meaningfully assess how precise the estimates are based on the available information. The scale is: low (i.e. high confidence), medium, high.

Missing context should include any information that would improve the quality of the estimation. It should refer to both the task description and the repository context. It may be empty if the model is happy with the available context.

Execution Limits are hard rules that limit the extent of work in the implementation stage (and hence provider token usage). For now, only include a wall clock limit, but create a proper home for the limits that will allow arbitrary extensions.

### Mechanics

The Execution Proposal should be generated through an Agent Run. Create a class for the runs. Remember to separate general Agent Run logic that may be reused in later stages from logic fully specific to this task.

There may be only one active Agent Run for each Work Item, and at least for the time being, only one active Agent Run application-wide.

The Agent Run must be fully detached from the component that created it. The user should be able to exit the viewer and return later to see the results.

### Interface

Add a button to generate an execution proposal for Work Items with assistance. Respect the run rules above.

Create an automation view for inspecting Work Items with assistance. It should at least contain a list of relevant Work Items that permits switching, and a viewer to inspect different part of the automation workflow. Make it modular to easily implement future stages. For now, only include a view for the Execution Proposal.

Make it easy and ergonomic to switch between Kanban and automation views.

## Redundant code

`CodexRun` is slated for removal, so you must not rely on it for the implementation.

You should remove all code (frontend and backend) related to the summary task, except the parts that remain relevant to the instant task (e.g., repository context). Remove all that remains of the model runner in Work Item modals.
