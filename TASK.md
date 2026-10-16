# Improving the search modal

We will be improving the search modal.

## General behavior

- The terminal will be located in the bottom panel only.
- The terminal will be available in any context where the project is known.
- The terminal will act like a normal user terminal, with no restrictions beyond those imposed by the operating system.
- The terminal will offer multiple shells, as available on the machine.

- Remove the superfluous "Search" header and the X button.
- Make the placeholder in the text entry muted, keeping user input foreground.
- Each result should consist of an icon indicating its type (project/conversation/work item), followed by its name in foreground color.
- If the match was in the content rather than the name, there should be a contextual snippet below the name line.
  - In that case, the matching string should be highlighted.
  - The context should be roughly 3 words on either side of the hit, and be surrounded by ellipses unless it hits the beginning/end of the relevant content.
- Add a selector to choose whether to search projects only, conversations only, work items only, or all three, defaulting to all three. It should be to the right of the text entry and primarily use icons.

- There should be a brief description of the active terminal.
- It should be possible to open multiple terminals of different kinds.
  - Terminal navigation should only appear when more than 1 terminal is active.
- It should be possible to create a split terminal view.
- It should be possible to close the active terminal.
  - Closing all terminals should close the panel, and opening the panel should start a terminal if none is present.
- It should be possible to navigate and clear the active terminal.
- It should be possible to enlarge and close the bottom panel.
  - Stretching the bottom panel should snap at the top, similar to how side panels snap at the sides.
- Disregard the tab navigation from VS Code (Problems/Output/etc.), it is out of scope for the time being.

## Appearance

- The current behavior is mostly correct.
- If practical, implement basic fuzzy search (i.e., "hell wld" should find "hello world" since all characters appear in the correct order). Globs, regex, and other advanced search grammars are out of scope.
- Make sure Ctrl+K always opens search, at least when no other modals are open.

## Final remarks

Before implementing:

- Confirm you have read everything.
- Ask any questions required to resolve ambiguities.
- Once satisfied, divide the task into verifiable steps and explain them.
- Wait for confirmation that you can start implementing.

Good luck.
