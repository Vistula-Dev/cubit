# Improving the work item creator

We will be improving the work item creation modal.

## Appearance

Work item creation will stay in a modal. The modal will be stylistically similar to the work item details section for existing work items.

In particular, the modal will contain, top to bottom:

- A project picker, defaulting to the project from which it was opened
- A name entry with a clear placeholder, blended with the background
- A status badge picker
  - If assistance mode is disabled, this uses a dropdown to select the starting status (draft/planning/implementing/review/complete)
  - The default value is always "draft"
  - If assistance mode is enabled, this is locked to "draft"
- A description editor with a placeholder, blended into the background
  - Rich text controls, if enabled, should behave identically to the work item details view
- The assistance mode toggle
- The "create work item" button

## Behavior

The behavior stays mostly unchanged, except project and starting state information must be correctly routed.

## Final remarks

Before implementing:

- Confirm you have read everything.
- Ask any questions required to resolve ambiguities.
- Once satisfied, divide the task into verifiable steps and explain them.
- Wait for confirmation that you can start implementing.

Good luck.
