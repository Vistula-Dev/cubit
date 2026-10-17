# Refactoring planning

We will be refactoring the planning stage into a more streamlined and user-friendly form.

## Concept

The planning stage will have the form of a free-flowing conversation with the agent. The final work product of this stage is still a detailed implementation plan, but it is only formalized once the user is satisfied and ready to proceed.

## Entry

- The planning stage starts through an explicit user interaction. The main entry point is the button in the work item view.
- The button should open a modal to select model targets (and effort levels where relevant) for the difficulty estimate and the planning itself. Accepting the modal starts the process, dismissing it does nothing. The modal should be pre-filled with user defaults.
- The planning stage must not start automatically in any situation.
- The planning start action should generate the difficulty estimate (currently called "execution proposal") AND start generating the implementation plan once that is done. No explicit user action is needed in-between.

## Process

- Planning has the form of a conversation.
- The conversation starts with the generated planning prompt.
- The agent should ask questions to resolve ambiguities or clarify concepts from the work item description.
- Once the task is clear, the agent should generate an initial implementation plan according to the existing framework.
- Once the plan has been generated, the user can approve it or provide comments.
- If the user provides comments, the agent should change the plan accordingly.
- When the user accepts the implementation plan, it is versioned and sent to implementation.
- The user should not be able to accept the same plan twice. However, it should be possible to accept the plan again after making changes.
  - If the implementation plan is re-sent, a new version should be preserved.

### Lifecycle

All work items in the planning stage will use a single "planning" lifecycle state. Remove other existing planning-related states. The existing implementation flow is inadequate, so use a temporary "planning_completed" state for accepted items.

### Timeline

The following timeline events will be required:

- Planning Requested (decision); triggered when the user presses the button
- Planning Started (info); triggered when the difficulty estimate is ready and the conversation starts
- Implementation Plan Accepted (decision); triggered on every permitted plan acceptance
- any error and warning needed

Remove any timeline events that no longer make sense in the new setup.

## Interface

- Planning should use the existing conversation interface. All required additions are detailed in this section.
- A difficulty estimate widget should appear between the header and the messages.
  - The widget should be a box distinguished by background color and span the conversation width.
  - The widget should be collapsible and collapsed by default.
  - When collapsed, the widget should only show the 4 main indicators (see the existing view).
  - When uncollapsed, the widget should show all the available information (ditto).
  - Before the difficulty estimate has been generated, the widget should show its title, and a placeholder text with a subtle animation. It should not uncollapse in this state, since there is nothing to show.
- Once an implementation plan is available, there should be a button to accept the plan.
  - The button should be located above the composer and not obscure any messages.
- If an implementation plan has been generated and not accepted, there should be a button to open it below the last relevant agent message, similar in style to an attachment.
- There should be a new contextual (right) sidebar view for browsing implementation plans for the active work item.
  - It should only list saved versions and the current proposal (if any), ordered from most to least recent.
- There should be a new contextual sidebar view for viewing implementation plans.
  - It should generally behave like a file viewer.
  - It should clearly display the version above the file (or indicate that it's a proposal).
  - Only if the plan displayed is a proposal, there should be a button to accept the plan. The button should be on the bottom of the viewer, float to stay in view, but allow scrolling to the end of the document without obstruction.

## Other business

- There should be per-stage default model settings. For now, add settings for the difficulty estimate and planning stages.

## Final remarks

Before implementing:

- Confirm you have read everything.
- Ask any questions required to resolve ambiguities.
- Once satisfied, divide the task into verifiable steps and explain them.
- Wait for confirmation that you can start implementing.

Good luck.
