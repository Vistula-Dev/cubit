# Refactoring review

We will be improving (or rather, bringing back) the proper review step.

## General concept

The review step is focused on verifying the correctness of the implementation.

The review will consist of 3 main parts:

- automated checks,
- compliance check,
- fulfillment check.

The review, like other steps, will have the form of a conversation.

## Entry

Review begins automatically after accepting the implementation. As with other transitions, this requires confirming the model in a modal.

It is possible that the user changes the implementation after initial acceptance and re-accepts. As with the planning-implementation transition, this should prompt a re-review with the same model target.

## Automated checks

- The core mechanics behind automated checks already exist.
- The checks should run after accepting the implementation.

### User interface

Project settings:

- The checks should be displayed as a table with columns "Name" and "Command".
- Each table row should have "Edit" and "Delete" icon buttons.
- There should be an "+ New check" button below the table.
- The button should open a modal for creating a check, with inputs for name and command/script (the latter being a textarea).
- The check editor modal should look substantially like the creator.
- The check editor should have a save button and a confirmation prompt on unsaved close.

Review conversation:

- There should be an automated checks widget on top of the conversation, similar to the difficulty widget in planning.
- When collapsed, the widget should display the number of pending, running, successful, and failed checks.
- When expanded, it should display a list of checks with their status.
- Status symbols should be: yellow dot for pending, spinner for running, green dot for successful, red dot for failed.
- Checks should be further expandable to show the command, stdout, and stderr.

## Compliance check

- The aim of the compliance check is to verify the implementation against project standards.
- Each project will have a list of files which contain coding standards.
- The list should be initially populated through automated discovery, with the possibility of change by the user.
  - The files discovered should include: README.md, CONTRIBUTING.md, AGENTS.md, CLAUDE.md.
  - Do research to find other common names for files with standards.
  - Avoid auto-adding entire directories like `docs/`, although adding specific relevant files is allowed.
- The compliance check will be performed by the review agent through an engineered prompt.
- Project standards should be considered absolute truth.

## Fulfillment check

- The aim of the fulfillment check is to verify that the implementation matches the initial work item.
- The check is performed by the review agent.
- The agent must verify that all requirements are met, and all stated constraints are satisfied.
- The work item is considered absolute truth.
  - If a part of the work item is clearly not fulfilled, it is an error-level issue.
  - If the user provided planning or implementation comments that contradict the initial work item, this should be pointed out in the review, but it is not critical.

## Review conversation

The agent performing the review should instantly receive:

- the work item name and description,
- the last accepted implementation plan,
- the list of files with Git changes,
- the list of failing automated checks.

The agent should be readily able to access:

- the full planning conversation,
- the full implementation conversation,
- the full list of automated checks,
- stdout and stderr of automated checks.

The agent should start after automated checks finish. The agent should first run the compliance and fulfillment checks, and then produce a report.

The report should contain sections about:

- automated checks (omitted if all pass),
- compliance,
- fulfillment.

After the report is generated, the conversation proceeds freely. While the aim of this step is mostly minor quality improvements, the agent has full read-write permissions in the work item worktree.

## Acceptance

- For projects with a configured remote, there should be no acceptance action, and review should lead to opening a PR.
- For these projects, the conversation should have a button to open the PR details viewer, styled similarly to the buttons in previous steps.
- Only in projects without a remote, there should be an "Accept implementation" button which completes the work item.

## Final remarks

Before implementing:

- Confirm you have read everything.
- Ask any questions required to resolve ambiguities.
- Once satisfied, divide the task into verifiable steps and explain them.
- Wait for confirmation that you can start implementing.

Good luck.
