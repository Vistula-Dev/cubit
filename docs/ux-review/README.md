# Cubit interaction review

Start with [the interaction walkthrough](interactions.md) to review 185 individual actions without reading proposed changes first. For example, [follow an imported card through a drag](interactions.md#board-22--drag-a-newly-imported-assisted-card-from-backlog-to-in-progress). Use [eleven end-to-end walkthroughs](journeys.md) to review how actions fit together. For the sidebar example, follow [Create Project](projects.md#prj-01-entry-and-exit) through the repository choices, then [open the board and edit settings](projects.md#prj-06-board-to-details). Ordinary creation closes the dialog and leaves the previous view in front. [Creation from an Idea](ideas.md#idea-02-context) uses a different starting state and can retry attachment independently.

[Global Search](navigation.md#nav-07-search) has fourteen approved decisions, NAV-07a through NAV-07n. Review them together in [FLOW-10](journeys.md#flow-10-find-work-across-cubit).

[Inbox and Account](navigation.md#nav-08-inbox-and-account) covers quick actions, the full Inbox, automatic resolution and the daily briefing. Follow [FLOW-11](journeys.md#flow-11-start-the-day) for a morning example with AI usage trends.

## Annotate in place

The interaction walkthrough has a **Your notes** line for each action. In the design chapters below, each section has a stable ID. **Today** describes the current path. **Possible problem** is a hypothesis you can reject. **Option** is one candidate change. Write after **Your decision** or add as many paragraphs as you need. A blank line means undecided. No option is approved by default.

For example, you could write “Change. Open the board after creation unless I started from an Idea. In that case keep my discussion in front. If attachment fails, let me retry without creating another Project.” That example illustrates the format and carries no decision.

Use **Keep**, **Change**, **Discuss** or **Defer** if useful. For a smaller detail, add a suffix such as PRJ-01a and describe the interaction. Include the destination, focus, what is saved, any external effect and what should happen on failure. If a decision affects another flow, mention its ID.

## Chapters

| Follow the user                                   | Decisions | What to look for                                                       |
| ------------------------------------------------- | --------: | ---------------------------------------------------------------------- |
| [Complete a task across screens](journeys.md)     |        11 | First use, Idea delivery, interruptions, parallel work, partial writes |
| [Navigate and manage views](navigation.md)        |        16 | Menus, search, sidebar, previews, splits, windows, keyboard            |
| [Create a Project or Work Item](projects.md)      |        18 | Repository setup, checks, presets, board, assistance and deletion      |
| [Develop an Idea](ideas.md)                       |        15 | Evidence, questions, revision review, dependencies and accepted scope  |
| [Run and review work](execution.md)               |        21 | Composer, files, permissions, execution, retry and completion          |
| [Work with ClickUp and GitHub Issues](tasks.md)   |        20 | Accounts, import, editing, mapping, conflicts and delivery             |
| [Publish code on GitHub](github.md)               |        14 | Branches, targets, PR creation, standing approvals and merges          |
| [Configure Cubit and agents](settings.md)         |        23 | Preferences, runtime discovery, model selection, allowance and updates |
| [Inspect work and recover](tools.md)              |        17 | Contextual tools, terminal, browser, hover, keyboard and diagnostics   |
| [Compare with T3 Code and VS Code](comparison.md) |        28 | Where Cubit differs, which solution is better and what to change       |

The comparison reviews the approved decisions of the other chapters again. Its sections use **Cubit**, **T3 Code**, **VS Code** and **Better solution** instead of **Today** and **Option**. An answer there can replace an earlier decision.

## Where a redesign changes application behavior

| Decide together                 | Follow these IDs                                  | What needs to stay consistent                                               |
| ------------------------------- | ------------------------------------------------- | --------------------------------------------------------------------------- |
| Which object owns focus         | NAV-03, NAV-12, TOOL-01, TERM-01                  | Selected editor, right panel and command destination across windows         |
| When a draft becomes durable    | NAV-14, PRJ-07, ITEM-02, CHAT-08, TASK-12, SET-02 | Close, blur, save, external upload, restart and conflict rules              |
| What the agent may touch        | CHAT-06, CHAT-07, RUN-04, GH-05                   | Runtime enforcement, working directory, confirmed branch and remote effects |
| Which version governs execution | IDEA-09, IDEA-14, TASK-19, RUN-03                 | Current remote wording, reviewed scope and accepted plan history            |
| What Done means                 | RUN-10, GH-13, GH-14, TASK-05                     | Local merge, host observation and independently retriable task updates      |
| When data can be trusted        | TASK-11, GH-11, USE-01, USE-05, TOOL-07           | Last successful read, stale data, hidden views, retries and missing values  |

## Evidence and limits

This is a source review of [development snapshot d4e0eda](https://github.com/Vistula-Dev/cubit/tree/d4e0eda). It covers the shipped code paths in this checkout. No live accounts were queried, remote changes made or interactive Electron walkthroughs run. Treat visual legibility, focus timing, OS behavior, runtime enforcement and live network outcomes as things to verify. Existing tests describe expectations and can differ from behavior on a particular installation.

- [File map](evidence/files.md) indexes all 603 tracked files under src, including assets, types, preload and main-process modules.
- The 17 linked interaction indexes group 1,187 source locations by feature. They include JSX events, selected callbacks, CSS states, request sites and timers. A shared control and its callers can both appear. These are navigation aids, not a count of unique interactions or a claim that every framework default was exercised. Follow the line link for complete handlers and surrounding conditions.
- [Electron scenarios](evidence/scenarios.md) links 135 named test definitions. Use these as starting points for regression checks. Line links refer to the snapshot and can drift after implementation.

## Turn annotations into tickets later

Use the annotated decisions as the authority. Group accepted changes by the user outcome, keep conflicting or unanswered decisions open and retain all source IDs. Separate UI work from prerequisites such as persistence, data fetching, parsing, permissions or reconciliation when those can be delivered independently.

For each ticket record the starting state, user action, visible outcome, failure and cancellation behavior, saved or remote effects, dependencies and acceptance checks. Include keyboard and pointer paths, narrow layouts, restart or multi-window behavior where relevant. Link the matching evidence and existing tests. No tickets have been filed.
