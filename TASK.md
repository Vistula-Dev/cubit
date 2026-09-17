# Adding Implementation Plans

The next step is adding Implementation Plans to the application. The Implementation Plan follows the Execution Proposal and contains much more detail.

## Relation to lifecycle

- Work Items with a valid Execution Proposal are ready to proceed to Implementation Plan.
- Execution Proposal has no proper gate, so there is no backward path from there.
- Proceeding to Implementation Plan is a user decision.
- The following lifecycle states are required:
  - `preparing_implementation_plan`
  - `implementation_plan_ready`
  - `implementation_plan_failed`
- Non-failed states from this stage belong in the Planning Kanban column. The failed state belongs to Attention and is non-terminal.

### Timeline events

The following Timeline eventsd will be needed:

- Implementation Plan requested (Decision)
- Implementation Plan ready (Info)
- Implementation Plan failed (Error)

## Implementation Plan structure

The Implementation Plan is a detailed document that describes the approach for implementing the requested feature. It will later be used for the implementation step.

The Implementation Plan should contain the following sections:

- Scope: the details of the feature to be implemented as inferred from the WI description and the existing repository; any reasonably imaginable aspects of the requested feature that are not in scope should be mentioned
- Relevant code: first, relevant entities in the code (e.g. classes, types, components, or similar); second, files and/or modules affected by the changes; if a complete list of either would be excessively long, it can be abbreviated to 5-10 most relevant items, but a note below should mention the number of items left out
- Implementation steps: the specific plan for implementing the requested feature, divided into atomic and ideally verifiable steps
  - Atomic means that the step has one clear purpose, even if that means touching multiple lines across many files; there is no hard rule, but generally adding a new class, component, or mechanic is atomic
  - Verifiable means that the agent can check the correctness of the step, either by executing tests or by applying tools
  - There is no hard limit on the number of steps, but it should be guided by the complexity of the task (e.g. 20 is fine for a complex refactor, but adding one component likely fits in 3)
- Validation strategy: the plan to ensure the alignment of the implementation with the requirements, which may include automated tests, checks by the agent, and user verification; however, given the AFK nature of the setup, the agent should be able to validate to high confidence without a human in the loop
- Risks: any risks which need to be mitigated, such as security, safety, access levels, unintended actions, and others; may be empty if the requested change introduces no novel risks
- Unresolved questions: any details in the implementation that cannot be inferred from the available information; may be empty
- Limitations: any limitations of the proposed implementation that cannot be easily circumvented; may be empty
- Assumptions: anything the agent needed to assume because relevant information was missing; may be empty

In the extremely unlikely case that a grossly ungrounded (absurd) task proceeds to this stage, the agent should explain this in the Scope section and omit the rest.

## Agent setup

### Agent selection

The user may select:

- any online OpenAI model from Codex
- any local model from Ollama or LM Studio, provided that it is compatible with tools

### Available tools

The agent should have access to the shell tool and the ability to list and read files in the project repository. The agent must not have the ability to write to any files.

### Required information

The agent should inspect the following, to the extent it is meaningful for the given task and context:

- all relevant files, both code and non-code (manifests, configs)
- repository instructions, especially README and AGENTS.md
- project structure, including subdirectories and modules
- existing coding patterns
- existing checks, including tests and CI hooks

The agent must also receive the Work Item title and description, as well as the content of the Execution Proposal. If the run comes after a Gate 1 rejection, it must receive the previous version of the plan and the rejection comment.

### Corrections after rejection

If the agent receives a Gate 1 rejection, it must start from the existing plan and work in the scope of the rejection comment. Any unrelated part of the plan must remain intact.

## Gate 1

Gate 1 is the first major decision point in the process. At this stage, the human developer receives a complete evidence package and decides whether the item is ready to proceed to implementation.

### Evidence

The evidence presented at this gate must include:

- the Work Item name and description
- the Execution Proposal
- the Implementation Plan

### Decision

The possible decisions are:

- Accept: this proceeds to implementation
- Reject with comments: this sends the Work Item back to preparing the Implementation Plan; a comment is mandatory

### Timeline events

The following Timeline events will be needed:

- Implementation Plan accepted (Decision)
- Implementation Plan rejected (Decision)

Remember that rejecting the plan should not roll back the Timeline, but rather stay as a recorded decision.

## Interface

- The Implementation Plan should have its own page in the Automation View
- The Implementation Plan page should become accessible only if the Work Item has a valid Execution Proposal
- The Implementation Plan page should hold the form for requesting the plan, and show the plan when available
- The Implementation Plan request form should allow the user to select the model, and reasoning effort if supported
- It should be possible to re-request the plan after a failure, but not after one is ready
- If multiple versions of the Implementation Plan exist (i.e., after rejections), the user should be able to browse them
- Gate 1 should have its own page
- The Gate 1 page should display the full current evidence package in a convenient form
- The Gate 1 page should have a button to accept the plan and a text editor to write a rejection comment

## Other business

Add the option to reset a task to draft without deleting

- This is a destructive action: it keeps the Timeline, but discards other evidence (Execution Proposals, Implementation Plans, etc.)

## Final remarks

Please split this task into verifiable steps and present the steps to me before making any changes. If anything is unclear after reading this file, please ask follow-up questions. Good luck and have fun.
