# Improving the terminal

We will be improving the terminal.

## General behavior

- The terminal will be located in the bottom panel only.
- The terminal will be available in any context where the project is known.
- The terminal will act like a normal user terminal, with no restrictions beyond those imposed by the operating system.
- The terminal will offer multiple shells, as available on the machine.

## Specific behavior

There is a copy of the VS Code directory at C:\GitHub\vscode. Set up the terminal panel to match the behavior there as closely as possible within our setup. Omit options that are not useful or hard to implement in our application.

In particular:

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

The terminal should match the design of our application. The active terminal should fill the space available to it, without a visible box or border.

## Final remarks

Before implementing:

- Confirm you have read everything.
- Ask any questions required to resolve ambiguities.
- Once satisfied, divide the task into verifiable steps and explain them.
- Wait for confirmation that you can start implementing.

Good luck.
