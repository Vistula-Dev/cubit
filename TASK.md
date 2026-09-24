# Adding checks and terminal

We will be adding automated checks and an inspection terminal.

## Automated checks

- Checks are associated with the project.
- At this stage, each check is a shell script (quite possibly a single command). More advanced CI setups are deferred.
- Each check has an ID, a name (for display), and the script to execute.
- The check is considered successful if the script exits successfully, failed if it produces an error code, cancelled if the exit code indicates so, and timed out if they cannot finish in a fixed time limit.
  - In a multi-line script, failure in any line should cause the failure of the check, unless explicitly suppressed (e.g. through || in Bash).

### Lifecycle

- Checks should run automatically after completing an implementation run.
- Checks should use the `checking` lifecycle state.
- After running the checks, the item should act as before with a complete implementation.
- Failing checks should put the item in a `checks_failed` state, allowing the user to investigate.

### Timeline

The following timeline events are relevant:

- Checks Started (Info)
- Check Successful (Debug)
- Check Failed (Debug)
- Checks Complete (Info); should contain the number of successful, failed, and cancelled checks

Check Successful and Check Failed events should collect:

- the exact command executed
- the working directory
- start and finish time
- exit code
- stdout
- stderr
- outcome (pass/fail/cancelled/timeout)

Remember to keep secrets out of the timeline as much as possible.

## Terminal

- A terminal for a Work Item must become available once an implementation has been created and checks have run.
- The terminal must use xterm.js. You may install it.
- The terminal must be owned by the main process and communicate with the renderer via IPC.
- The terminal must start inside the project directory with the primary implementation branch checked out.
- The terminal should ideally reject commands that would clearly affect files outside the repository (e.g. cd, vim, output redirection). It should allow commands that save data to a predetermined location not set by the user (e.g. cache data).
- The terminal should have its own view separate from conversations. The exact location is secondary since a UI reorganization is coming very soon.

## Final remarks

Ask any required questions before writing code. Once happy, split the process into verifiable steps and implement them one by one with human verification.
