# Improving the work item view

We will be improving the existing work item view/editor.

## Structure

The work item view should be composed of 2 main parts:

- work item details
- work item timeline

The 2 parts should stack horizontally if there is enough space, and vertically if not.

You should have an image for reference. Complain if you don't see it. This is a design from another app, and it is not binding in any way. The instructions here override it.

### Work item details

The details section should contain the following, top to bottom:

- Small muted project name, doubling as the link to the project board
  - Remember to respect tab navigation rules
- Extra large work item name
  - This is both a display and an editor, so it should blend with the background when not interacted with
- Status badge
- Description
  - Ditto
  - The rich text and copy controls should only appear when the user is editing, but always reserve space to prevent jumping.
- Assistance mode toggle
- A "Start planning" button
  - It's a surprise tool that will help us later, don't worry too much about what it should do
  - It should only be displayed if the work item is in draft
- Delete button, which opens a confirmation modal (the content for the modal already exists)

Anything not listed is not needed at this stage

### Work item timeline

- The timeline should be displayed as a continuous, metro-like flow, starting from creation and ending at completion
- There should be a line on the left hand side, with a station (circle) for each event
- Events should be displayed without a visible card
- Event name should be vertically aligned with the station, and have foreground color
- Event time should appear below the name in smaller, muted text
- Event details should be collapsible and collapsed by default
- Event level should be indicated by station color only (gray for debug, white for info, yellow for warning, red for error, blue for decision, green for fate)
- The timeline should have a dropdown on top to select the lowest level to display, defaulting to "info"

## Other business

- Add a configuration option to enable/disable rich text controls in work item descriptions
  - This should not disable formatting support or Markdown recognition, only hide the buttons
- Add the corresponding entry in the settings

## Final remarks

Before implementing:

- Confirm you have read everything.
- Ask any questions required to resolve ambiguities.
- Once satisfied, divide the task into verifiable steps and explain them.
- Wait for confirmation that you can start implementing.

Good luck.
