# From New Project to a working board

[Flow map](README.md) · [projects](evidence/projects.md) · [workItems](evidence/workItems.md) · [shell](evidence/shell.md) · [sidebar](evidence/sidebar.md)

Trace [creation](../../src/renderer/src/components/projects/NewProjectModal.tsx), [editing](../../src/renderer/src/views/ProjectEditorView.tsx), [board movement](../../src/renderer/src/models/kanban.ts) and [item details](../../src/renderer/src/views/WorkItemView.tsx). See [external tasks](tasks.md) and [GitHub](github.md) for the independently saved sections.

## PRJ-01 Entry and exit

**Today** — Sidebar New Project or File → New Project opens a centered modal over the current workspace. The ordinary form calls createProject without a navigation callback. Success closes the modal and updates the Project list. The Idea route supplies additional draft and attachment behavior. [Trace](evidence/projects.md#newprojectmodaltsx)

**Possible problem** — After Create, the old tab is still in front. A user may wonder whether creation succeeded or which Project now owns the work.

**Option** — Open the new board permanently and highlight its sidebar row. For creation inside an Idea return to the Idea with the new Project selected. Test both entry points.

**Your decision** — I like the option here

**Related Idea decision** — [IDEA-02](ideas.md#idea-02-context) reuses this form with local defaults and optional AI suggestions. Return to the Idea after attachment. On partial success offer Retry attachment against the existing Project.

## PRJ-02 Identity

**Today** — Name and description sit beside a color control initialized from the first swatch. Click the color button to toggle its picker. A screen picker is conditional on platform support. Color carries through to the board title and divider. [Trace](evidence/projects.md#projectcolorinputtsx)

**Possible problem** — Two Projects can look alike and user-selected colors may have low contrast.

**Option** — Preview a real sidebar row and title as color changes. Show a short repository path as a second identifier and keep text readable independently of the accent.

**Your decision** — Yes short repo path as secondary indentifier is a good idea I like the option here

## PRJ-03 Existing repository

**Today** — The default field asks for a local repository folder. Enter a path or browse with the native folder picker. Submit checks the repository. This route expects Git and supplies no remote clone step. [Trace](evidence/projects.md#repositorycreationfieldstsx)

**Possible problem** — Someone pasting a GitHub URL or selecting the parent of several repositories discovers the mismatch late.

**Option** — Validate on folder selection, show the resolved repository root and branch, and explain how to choose an existing clone. Keep the path editable on error.

**Your decision** — If it possible that pasing github repo could also work and point the correct path that is a cool idea, also a picker from github availible repos is a good idea. But besides this I like what option underscores

## PRJ-04 New repository

**Today** — Enable Create a new Git repository. The location becomes a parent folder from Settings, initially ~/CubitProjects. The repository name follows the Project name in kebab case until manually edited. Switching modes resets the location to the configured parent or blank and clears the custom name. The folder name is limited to 255 characters and validated for Windows and Unix. The app expands ~, creates missing parents and rejects an existing destination. [Trace](evidence/projects.md#repositorycreationfieldstsx)

**Possible problem** — The same path field changes meaning. Editing a generated name silently breaks its link to the title.

**Option** — Show the complete destination continuously, add Reset to generated name and preserve separate values for existing and new modes.

**Your decision** — I like the option

## PRJ-05 Initialization and retry

**Today** — Create sets a busy state and disables the fieldset. Failure stays in the form. Git initialization leaves an empty repository without a commit or remote. Failed initialization may leave the directory behind. Reopening the ordinary form remounts it. [Trace](evidence/projects.md#newprojectmodaltsx)

**Possible problem** — Retrying unchanged can hit a path collision. A successful empty repository still lacks a committed base for execution.

**Option** — Separate Project created from Ready to run. Offer recovery for an existing folder and a deliberate first-commit action. Guard dismissal while saving or dirty.

**Your decision** — Yes I like the option

## PRJ-06 Board to details

**Today** — Open a Project to get its board. Show more or less toggles the long description per tab. The pencil opens a Project editor preview. Its return control requests a board preview on click and permanent open on double-click or Enter. [Trace](evidence/shell.md#kanbanviewtsx)

**Possible problem** — A pencil suggests a small rename operation yet is the gateway to checks, standards, skills and integrations.

**Option** — Label it Project settings and add section links from relevant blockers. Preserve board scroll and column state on return.

**Your decision** — Yes label it project setting with a cog

## PRJ-07 Save boundaries

**Today** — Name, rich description, color, commit instructions, checks and standards share an editor draft. Field exits and discrete edits trigger queued saves. Names and check fields are trimmed. Invalid checks or a missing name block saving. A tab guard tracks differences. Presets and integration controls have separate requests. [Trace](../../src/renderer/src/components/projects/useProjectEditor.ts)

**Possible problem** — One screen mixes autosave, immediate writes and explicit Save buttons. A successful integration change can coexist with a failed name edit.

**Option** — Show save status per section, identify which changes are live and retain invalid input. Test rapid edits while an earlier save fails.

**Your decision** — Yes but keep those checks visible but sublte if they are passing, the failing ones should grab attention of the user

## PRJ-08 Standards and commits

**Today** — Add a nonblank repository-relative standards path or remove a listed path. Review uses Project standards. Commit message instructions guide generated Git text. The application also has a commit model and credit removal preference. [Trace](evidence/projects.md#projectstandardsinputtsx)

**Possible problem** — A file path can be mistaken for an uploaded snapshot. A Project instruction can appear to override every Git preference.

**Option** — Resolve paths against the reviewed workspace and preview missing files. Show the effective commit policy and link to global settings.

**Your decision** — I like the option

## PRJ-09 Automated checks

**Today** — Add opens New check. Edit opens an existing name and command or script. Valid input enables submission. Closing a changed dialog asks whether to keep editing or discard. Row delete removes a check. Add stops at 100. Checks precede agent Review. [Trace](evidence/projects.md#projectchecksinputtsx)

**Possible problem** — A shell script looks like ordinary metadata and removal has less friction than abandoning an edit.

**Option** — Show working directory and execution timing before save. Give deletion an undo window. Test blank scripts and a failing command through RUN-08.

**Your decision** — Yes I like the option

## PRJ-10 Prescribed skills

**Today** — Opening loads the Project preset. Choose a workflow preset such as Matt or Superpowers or compatible skill for a step to send a revision-checked change. Busy or empty choices disable selection. Expand Inputs & approval, diagnostics and adaptations. Search the installed catalog by name or source, filter and refresh. [Trace](evidence/projects.md#projectskillpresettsx)

**Possible problem** — An installed skill may be visible yet unusable for the chosen slot. Changing the preset has wider impact than changing one skill.

**Option** — Preview affected steps, missing capabilities and which future executions change. Explain excluded skills directly in the catalog.

**Your decision** — Yes I like the option

## PRJ-11 Destruction

**Today** — Delete Project asks for confirmation and warns that associated Work Items and Runs are discarded. Cancel backs out. The wording describes Cubit records without a detailed inventory of local and external artifacts. [Trace](evidence/shell.md#projecteditorviewtsx)

**Possible problem** — Users cannot infer the fate of repository files, worktrees, remote tasks and branches from “permanently”.

**Option** — List actual affected records and retained artifacts before confirming. Block on active work with a direct route to it. Verify filesystem and remote outcomes separately.

**Your decision** — Yes I like the option

## ITEM-01 Create or import

**Today** — The board’s primary creation action opens a local form. Additional import choices appear for matching accounts and connected Lists or Issue repositories. File → New Work Item opens the active Project board permanently and sets its creation flag. [Trace](evidence/common.md#workitemcreationmenutsx)

**Possible problem** — A missing import action looks like an unsupported integration. File and board offer different entry paths.

**Option** — Keep import choices discoverable with a setup route. Return from setup to the exact board and reopen the intended chooser.

**Your decision** — Yes import choices should be clearly visible during creation action of a board most definetly

## ITEM-02 Draft and destination

**Today** — The form starts with the board Project, empty name and description, draft status and assistance off. Project selection can target another board. A trimmed name and available Project are required. Success clears fields and closes. Failure is routed to the name error. The button is disabled for blank names or missing Projects. A tab guard protects a dirty tab while the form close routine resets values. [Trace](evidence/workItems.md#createworkitemmodaltsx)

**Possible problem** — Creating elsewhere makes the result invisible. A storage failure can look like invalid input. Closing the modal can discard intentional work.

**Option** — Offer Create and open, show a destination link on success and separate field errors from save errors. Apply the dirty guard to dialog dismissal.

**Your decision** —I like the option

**Related decision** — Protect every dismissal of a changed form. Save draft retains incomplete input without creating a board card. See [NAV-14](navigation.md#nav-14-leaving-a-draft).

## ITEM-03 Assistance versus status

**Today** — Manual items can choose a starting status. Assistance disables that picker and submits draft regardless of the previous choice. On detail, assistance saves immediately and is disabled outside draft. Assisted drafts expose Start planning. [Trace](evidence/workItems.md#workitemassistancetoggletsx)

**Possible problem** — “Assistance” sounds like optional hints. It changes lifecycle control and limits manual moves.

**Option** — Describe Manual and Agent workflow as distinct modes with a preview of the next action. Explain the draft-only switch before leaving Backlog.

**Your decision** — Yes I like the option

## ITEM-04 Board movement

**Today** — Backlog, Planning, In progress, Review and Done group by lifecycle and ordering. Collapse a column to a narrow expand control. Cards show name, lifecycle badge and a gear for assistance. Manual cards can cross columns. New imports and Idea batches start assisted. The board can preview an assisted reorder within a column and blocks cross-column movement. The [save handler](../../src/renderer/src/components/projects/useProjects.ts) silently skips every assisted move. The [main process](../../src/main/workItems/workItemCommands.ts) also rejects manual moves of assisted items. Neither type of assisted drag persists. [Trace](../../src/renderer/src/models/kanban.ts)

**Possible problem** — The card responds to the drag but returns to its old position without explaining why. The badge uses lifecycle terminology that differs from column headings.

**Option** — Highlight legal destinations on pickup. Show the next required action for blocked moves. Provide a move menu with the same validation.

**Your decision** — Allow drag-and-drop for assisted cards, including imported tasks. Support both reordering within a column and moving between columns. [Review the individual gestures](interactions.md#imports-and-board-movement). There is one more things the dragging will be less of an issue when you import a task it should evaluate itself where in cycle is this. Cause if you import all is backlong and there can be a task that is already implemented or in progress of implementation the impotrt tool should utilzie both deterministc things such as is there a linked PR to it (review state) or are there pusehs on branch implementation states and then offer that as a defautl stating point for a imported task to the user, shich he could change to other if he wishes to. When picking it should precisely inform what determinic things are done aobut this task. There also should be an option for a LLM via harness to identify that and that should be defualted to cheap models such as haiku or luna on low efforts but that should be configurable in settings and it should both allow for auto passing this via luna, case by case, and inform in case of failrues requireing user interaction and manual classification.

**Still open** — What should a drop into Planning, In progress, Review or Done do to the agent workflow, approval gates and external task status? Which actions require confirmation?

## ITEM-05 Click or drag

**Today** — A pointer movement of eight pixels activates dragging. A press lasting at least 300 ms can suppress opening even without a drag. Double-click keeps a view. Enter and Space open before other keys reach sortable listeners. [Trace](evidence/workItems.md#kanbanboardtsx)

**Possible problem** — A deliberate slow click can do nothing. Keyboard pickup competes with the same activation keys.

**Option** — Use a dedicated drag handle and base click suppression on actual dragging. Verify slow clicks, keyboard reorder, cancel and failed persistence.

**Your decision** — Yes, agreed

## ITEM-06 Detail and history

**Today** — Local name and description save on leaving their editing areas. Linked tasks switch to the source editor. Accepted Idea inputs link back to the Idea. Stage Conversation links and Start planning save the editor before navigating. Timeline starts at Info, filters by minimum level and orders events oldest first. Expand a row for details. [Trace](evidence/shell.md#workitemviewtsx)

**Possible problem** — A save failure can feel like broken navigation. Filters can hide evidence needed to understand a failed Run.

**Option** — Place the blocking save message near the attempted action and offer Show all events from errors. Keep the previous filter for return.

**Related decision** — Live field edits are shared across views of the Work Item. Timeline filtering and reading positions stay independent. See [NAV-12](navigation.md#nav-12-two-views-of-one-record).

**Your decision** — Yes, agreed

## ITEM-07 Delete Work Item

**Today** — The destructive control asks for confirmation including loss of automation Runs. Removing a link is a separate control in the external editor. [Trace](evidence/common.md#deleteconfirmationcontroltsx)

**Possible problem** — A user trying to tidy a board can remove the execution history they wanted to retain.

**Option** — Offer Archive alongside Delete and state explicitly which external records and workspace artifacts survive. Test linked, active and completed items.

**Your decision** — Yes this is a great idea
