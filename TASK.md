# Importing GitHub Issues

We will be adding GitHub Issues as an alternative tracking tool.

## Behavior

- For GitHub integration, this feature should use GitHub CLI, mirroring the behavior of the branch/PR features.
- For tracking, this feature should behave identically to ClickUp, re-using code as much as possible.
- It should be possible to manually import a GitHub Issue from the project's remote repository.
  - Automatic import for the active user is desriable but not mandatory.
  - This should support multiple remotes (e.g. `upstream` for projects where the user is working on a fork and contributing to the main repo).
- Since GitHub Issues have no default status flow, status bindings are not required; integration with GitHub Projects is deferred.
  - However, if possible, Cubit should add custom progress labels to the relevant Issue.
- For Work Items with a linked Issue, Cubit should automatically add closing text to the PR.
- A project may mix ClickUp tasks with GitHub Issues, but a single Work Item may only use 1 authoritative tracker.
- There should be GitHub Issues preferences, mirroring ClickUp to the extent it makes sense.

## Interface

Re-use the interface of the ClickUp integration. Explicitly flag anything not covered there for human consideration.

## Final remarks

Before implementing:

- Confirm you have read everything.
- Ask any questions required to resolve ambiguities.
- Once satisfied, divide the task into verifiable steps and explain them.
- Wait for confirmation that you can start implementing.

Good luck.
