# Adding the tab system

We will add a tab system to the main panel.

## Tab content

- The main panel will use tabs to allow the user to easily switch between multiple views.
- In principle, anything that can be displayed in the main panel should be valid tab content. In particular, a tab may contain:
  - A chat conversation
  - A project Kanban board
  - A work item view
- Each tab contains a single logical item; for instance, 2 different work items will generally create 2 tabs (respecting persistence).
- There must be no main panel content outside tabs.

## Tab behavior

This is based on the tabs in VS Code. You can use reliable information and code from it as guidance.

- There should be up to 1 temporary tab and unlimited persistent tabs.
- The content of the temporary tab changes with each action that affects it.
- Permanent tabs must never change what they display.

### User interaction

- Single-clicking a navigation item opens the relevant view in the temporary tab.
  - If there is no temporary tab already open, one should appear.
- Double-clicking a navigation item opens the relevant view in a permanent tab.
  - Navigating to an item with the keyboard has the same effect.
- The user can close tabs with the close button, middle-click, or Ctrl/Cmd+F4
- The user can navigate between tabs by clicking on them or using Alt+arrows.
- Closing all tabs is a legitimate action. The main panel should visually disappear (but keep reserving space) if there is nothing to show.
- If navigation is caused by a link or button inside a view, the source view should be promoted to a permanent tab if not already in one, and the destination view should open in the temporary tab.

## Tab appearance

- Tab navigation will use the navigation space deliberately left free above the main panel.
- Each tab must always display the name of the relevant entity (conversation, work item, project), truncated if needed.
- Tabs must only show the close (X) button when they are hovered.
- The tab whose content is currently displayed should be clearly marked.
- Tabs should form a single horizontal row. If there is not enough space on the screen, they should become horizontally scrollable.
  - When that happens, the program must autoscroll on navigation in case the new selected tab would be off the screen.

## Final remarks

Before implementing:

- Confirm you have read everything.
- Ask any questions required to resolve ambiguities.
- Once satisfied, divide the task into verifiable steps and explain them.
- Wait for confirmation that you can start implementing.

Good luck.
