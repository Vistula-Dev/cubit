# Refactoring implementation

We will be refactoring the implementation stage into a more streamlined and user-friendly form.

## Concept

The implementation stage will have the form of a free-flowing conversation with the agent. The final work product of this stage is a set of changes. The process should be iterative: the agent produces changes, the user reviews the code and the application and asks for improvements.

## Entry

- The implementation stage starts automatically once an implementation plan has been accepted.
- On plan acceptance, a modal should prompt for the model target for implementation.
  - Accepting it starts implementation with the indicated model target.
  - Rejecting it cancels the interaction and does not accept the plan or start implementation.

## Process

- Implementation has the form of a conversation.
- The conversation starts with an automatic prompt (mostly already existing) which asks the agent to implement the requested feature.
- The user can then inspect Git changes and the application, and provide feedback.
- The agent should improve the implementation based on user feedback.
- Once the user is happy with the changes, they can accept the implementation to proceed to review.
- The user may not re-accept the implementation if nothing changed, but they may ask for more changes and accept the new outcome.

### Worktree

- Each implementation conversation should use a separate Git worktree, created automatically when the user requests implementation.
- The logic for worktrees already exists in this codebase.
- The worktrees and branches should use a short name relevant to the task (e.g., "Change the main interface color to yellow" should create a name like "yellow-interface"). Branches must never use names composed of random characters (e.g. UUIDs).
- The agent should generally stay on a single branch during implementation, but creating and merging branches is allowed in complex scenarios.
  - Work given to the user for review must only have a single head.
  - The agent must never attempt to merge or perform other Git actions outside the work item's worktree.
  - The agent must not interact with Git remotes.
- The agent must not create commits during implementation.
- Accepting an implementation should instantly create a Git commit with a generated description. The agent should use the following hierarchy for selecting a commit format:
  - The instructions set in project preferences.
  - Any instructions contained in the project repository.
  - If no instructions are found, a lightweight commit message, with a short imperative title and a terse description paragraph as the body (only if required).

### Permissions

- The agent may do anything in the isolated worktree, subject to the chosen permissions level.
- The agent may read files outside the repository, but it must create, edit, or remove them.
- The agent may use any tools and MCPs it understands to obtain information, but it must not use them to cause external side effects (e.g. upload information to a database).
- Implementation conversations should not allow the "Restricted" permissions level, since it prevents file writes.

### Handling failure

- Given the possible duration of implementation runs, it is likely that some of them will fail, be interrupted, or exhaust provider limits.
- The design of the implementation stage must allow clean recovery from a failed or interrupted turn with minimal information loss.
- The interface must display a retry button if and only if retrying is possible.
- Retrying from a failed turn should not create a visible user message.

### Interaction with planning

- It is possible that the user will update and re-accept the implementation plan while an implementation run already exists.
- The new version of the plan should be injected into the implementation conversation and construed as a request for follow-up changes.
- While addressing such requests, the agent should focus on the changes compared to prior versions of the plan.
- Accepting a new implementation plan should re-open an accepted implementation conversation.

### Lifecycle

- All work items in the implementation stage will use a single "implementing" lifecycle state.
- Remove other existing implementation-related states.
- Remove the "planning_completed" placeholder state.
- Use a placeholder state for items that have finished implementation (one might already exist in the codebase).
- The user may simultaneously work in planning and implementation conversations in the same work item.
  - This has the potential to cause state oscillation and flood the timeline.
  - This is NOT the intended behavior. Every work item should display the most advanced state for which a conversation has been started.

### Timeline

The following timeline events will be required:

- Implementation Started (decision); triggered when the user accepts the model target
- Implementation Accepted (decision); triggered on every permitted plan acceptance
- any error and warning needed

Remove any timeline events that no longer make sense in the new setup.

The timeline should memorialize every implementation plan and implementation acceptance, but no associated state changes are expected.

## Interface

- Implementation should use the existing conversation interface. All required additions are detailed in this section.
- Any agent turn which produces Git changes should have a button to view the changes directly below it.
- There should be buttons to view all Git changes in the worktree, and to accept the implementation, analogous to the buttons in the planning view.
- Use existing Git change views, adapting them if necessary.

## Other business

- Remember to add default model settings for the implementation stage.
- In the project editor, add a section for commit message instructions, right above the checks section.

## Final remarks

Before implementing:

- Confirm you have read everything.
- Ask any questions required to resolve ambiguities.
- Once satisfied, divide the task into verifiable steps and explain them.
- Wait for confirmation that you can start implementing.

Good luck.
