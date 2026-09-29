# Implementing the left sidebar

We will implement a proper version of the left sidebar. Its primary purpose will be navigation and application control.

## Purpose

The sidebar is the primary navigation area for:

- searching the application,
- opening and managing conversations,
- navigating projects and tasks,
- creating a new project,
- seeing unread / active / attention-required states,
- accessing persistent controls at the bottom.

## Behavior

### Top area

- The application/workspace name is displayed on top. For now, the application only has one workspace.
- The search field opens global search.
- The `+` button starts New Project creation.

### Conversations

- Conversations may either be grouped under their related project, or not grouped at all and sorted by recency; the user can switch between the 2 options
  - In the ungrouped view, conversations should be marked with a project avatar
  - The avatar will consist of the project color and up to 3 initials (e.g. "G" for "Game", "MP" for "My Project", and "Swa" for "Something with a Very Long Name")
  - The avatar must not appear in the grouped view
- Project groups can expand/collapse when enabled.
- Clicking a conversation row opens the conversation in the main panel.
- Conversation rows can show that an item:
  - is unread,
  - requires attention.
- Unread and attention states should be indicated with symbols, not text decoration.
- The currently open conversation has a clear selected state.

### Projects

- There is a separate Projects section below Conversations.
- Each project can expand/collapse.
- Expanded project shows its tasks/items.
- Clicking a project opens the project view.
- Clicking a task opens the task.
- A project may expose a small secondary project-specific control/icon.
- Current project/task is visibly selected.

### Bottom controls

Keep these fixed at the bottom:

- settings,
- usage / LLM cost,
- inbox / notifications / forms / assignments.

Reserve enough space for an account button in the future.
The controls must not scroll away with the project list.

## Additional notes

- Follow the supplied sketch closely. Panic and do nothing if you see no sketch.
- Conversations and Projects form the scrollable middle area.
- The boundary of Conversations and Projects should be movable, the others should be fixed.
- Bottom toolbar remains fixed.
- Expanded/collapsed state should persist between sessions.
- Selected state must be clearly stronger than hover state.
- Secondary row actions should appear on hover where appropriate.
- Long names should truncate cleanly and expose the full value through tooltip or equivalent.
- Use consistent indentation for hierarchy.
- Use one consistent status/icon system across the sidebar.
- Do not rely on color alone for unread or attention states.
- Keyboard navigation should support:
  - moving between rows,
  - opening selected items,
  - expanding/collapsing groups,
  - focusing search.
- Avoid excessive separators, badges, and permanent action buttons.
- Keep the sidebar dense and compact, similar to ClickUp/Jira.
- Reproduce the existing concept rather than inventing new sidebar functionality.

## Final remarks

Before implementing:

- Confirm you have read everything.
- Ask any questions required to resolve ambiguities.
- Once satisfied, divide the task into verifiable steps and explain them.
- Wait for confirmation that you can start implementing.

Good luck.
