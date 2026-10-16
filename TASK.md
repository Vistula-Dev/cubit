# Improving the project view

We will be improving the project view.

## Appearance and composition

- Remove the "Open conversation" button
- Remove the "Kanban/automation" switch
  - Kanban should be the only view for now
- Move the "New work item" button outside the "Backlog" category.
  - Make it a proper button above the Kanban columns, aligned to the left.
- Reduce vertical padding on column headers.
- Add a work item counter to columns. Make it a white circle/pill with the number inside. The number should be in the column's color.

### Column collapsing

- Add a collapse button to column headers.
- The button should only be visible on hover.
- The button should collapse the column to a vertical stripe.
- The collapsed column should display its name and WI counter rotated clockwise to fit.
- Clicking the collapsed column should uncollapse it.
- When a column is collapsed, other columns should move to the left to compensate, but not increase their size.
- In the vertical layout (narrow screen), the category should simply collapse to its header with anything below moving up accordingly.

## Other business

Change the project editor to be a tab instead of a modal. Make it match the design and behavior of the work item editor, except for the timeline. Try your best with the checks section but it's not too important at this stage.

## Final remarks

Before implementing:

- Confirm you have read everything.
- Ask any questions required to resolve ambiguities.
- Once satisfied, divide the task into verifiable steps and explain them.
- Wait for confirmation that you can start implementing.

Good luck.
