# End-to-end review sessions

[Flow map](README.md) · [files](evidence/files.md)

Run each walkthrough as a single task. Stop wherever you would expect a different destination, ownership rule or confirmation. Record the desired path here and use the linked chapters for individual controls. These are review scenarios based on source and existing test specifications, not results from an interactive session.

## FLOW-01 First five minutes

**Today** — Launch → sidebar plus → [New Project](projects.md#prj-01-entry-and-exit) → choose existing clone or initialize → Create → locate Project in sidebar → open board → pencil → add checks and standards → return → create assisted item → Start planning. An empty repository still needs a committed base. Model setup lives in [Settings](settings.md).

**Possible problem** — The first successful Create can lead to several later failures without a single place explaining readiness.

**Option** — Land on the new board with a dismissible readiness checklist. Separate required Git and model steps from optional external connections. Return from each fix to the pending action.

**Your decision** — First of all those checks are needed, second of all import of project should be availible first from things like t3code, second from the claude app, chat gpt app, clone github repository and make a repository based on that.

## FLOW-02 Explore before committing to a repository

**Today** — Open [Ideas](ideas.md) → enter objective with optional title and Project → discuss → refresh suggestions → track a question → research → answer → generate and compare revisions → review → generate tickets → check coverage → review breakdown → attach or create Project → create batch → open first unblocked Work Item.

**Possible problem** — The user crosses multiple approvals and tools. A late Project choice can change technical feasibility after review.

**Option** — Keep a visible progress list with the current evidence and next unmet gate. When a Project is attached late, offer a feasibility pass that preserves previous human decisions.

**Your decision** — I like the option

**Related capture decision** — Start with Personal selected. Save and return to the previous task, or choose Save & discuss to open the composer. A Project can come later. See [IDEA-01](ideas.md#idea-01-capture).

**Context decision** — Under [IDEA-02](ideas.md#idea-02-context), attach an existing Project or create one manually before any AI Turn. Preview the research baseline, offer optional reassessment and recover a failed attachment without creating another Project.

**Discussion decision** — Follow a question into research, compare an independent second opinion and return to confirm the answer. Inspect contributing chats before drafting. See [IDEA-03](ideas.md#idea-03-discuss).

## FLOW-03 Talk first, then decide what to build

**Today** — Focus a Project → File → New Conversation → choose runtime and permissions → send → inspect output. The [planning workflow](../../src/main/conversations/workflows/PlanningWorkflow.ts) supports promotion and the domain defines it. The renderer has no corresponding promote command in this snapshot. Creating a Work Item separately or starting with an Idea is a different path.

**Possible problem** — A useful design can become stranded in an ordinary Conversation. Backend support can be mistaken for an available user action.

**Option** — Offer Create draft from this answer on eligible messages. Preview objective, selected plan and destination. Bind on confirmation without launching a Run. Keep Idea approval rules separate.

**Your decision** — I like the option

## FLOW-04 Pick up assigned work

**Today** — Connect an account → configure Lists or Issue repositories → [import](tasks.md) one task → confirm ownership → open linked item → edit and upload → enable assistance in draft → plan → implement → review → complete → inspect mapped status and delivery evidence.

**Possible problem** — There are three notions of progress across business status, Cubit lifecycle and GitHub merge state. A successful update to one can mask a failure in another.

**Option** — Show all three states on the Work Item with last success, pending write and retry for each. Let the board favor the one the user relies on most.

**Your decision** — Make all failrue (but just failrue) states visibile via badge, depending on its size maybe just an icon where if you hover you get info about why and possibly a "fix" (with AI) button

## FLOW-05 Deliver locally or through GitHub

**Today** — [Accept the plan](execution.md#run-03-plan-iterations) → inspect branch and workspace → accept changes → run checks → address findings → reaccept → finish Review. Without a GitHub remote, verify local merge into the source branch. With one, [publish and create or link](github.md) → wait for requirements → merge → observe Done.

**Possible problem** — A remote alone changes the finish route even when account setup is incomplete. A revised plan can reuse execution settings without another picker.

**Option** — Preview the entire destination path before implementation, including branch publication. Show any missing setup early. Ask again when the target or write scope changes.

**Your decision** — Configure delivery once per Project. In Project settings, choose **Merge locally** to merge reviewed work into its source branch on this computer, or **GitHub pull request** to complete work when the PR merges on GitHub. All Work Items follow the Project setting without a delivery prompt at implementation time. Adding a GitHub remote must leave the saved choice intact.

## FLOW-06 Recover an interrupted day

**Today** — Compose with attachments → move the view to another window → return after restart → recover draft → send → stop → inspect files → retry. A draft guard can discard without sending. Pending file transfer can delay detachment. An interrupted planning retry sends a new restricted continuation instruction without attachments. Changed pinned skills can expose Restart with current skills. Generation history directs the user back to the original Idea.

**Possible problem** — Retry can mean a new instruction, a new method or a resumed attempt. Users cannot infer which files or approvals carry over.

**Option** — Give a retry summary of retained history, attachment handling, model, method, branch and remaining time. Distinguish Resume from Restart with changed inputs.

**Your decision** — I like the option Extended by [CMP-11](comparison.md#cmp-11-restart-while-agents-work): after an update or a crash, agents continue by themselves.

**Related decision** — [NAV-13](navigation.md#nav-13-floating-windows) covers waiting for attachments, cancelling or recovering a move and restoring open windows after restart. Transferring a draft never sends it.

**Related decision** — Recover local drafts after interruption, report incomplete recovery and keep external actions separate. See [NAV-14](navigation.md#nav-14-leaving-a-draft).

## FLOW-07 Work in parallel

**Today** — Open two Projects → split and lock a group → launch a terminal → open a Work Item Conversation → inspect [Changes and Files](tools.md) → select the other Project → invoke a Run command → return to the original group and close the window.

**Possible problem** — Focus, selected tab, Project terminal lifetime and global Run capacity have different scopes. An action can appear to target the last visible record.

**Option** — Show an explicit owner on shell, diff and Run commands. Test with identical file and branch names. For an unavailable action, link to the actual blocker.

**Your decision** — Yes show the explicit owner on shell and all other commands. I agree with the option

## FLOW-08 Recover from a partial remote write

**Today** — Edit linked content → lose connectivity during upload → reopen and inspect pending fields → refresh → compare remote changes → retry or discard. Separately, lose a publication response → reconcile marker or verified ID before creating again. For a pushed branch with failed PR creation inspect remote head and find an existing PR.

**Possible problem** — A single Retry policy is unsafe across reads, edits and creates.

**Option** — Maintain separate receipts for local save, outbound request and confirmed remote result. Provide read-only verification first whenever the outcome of a create is unknown.

**Your decision** — Agreed with option

## FLOW-09 Choose an agent under quota pressure

**Today** — Open [Usage](settings.md#use-01-opening-usage) → inspect group and reset → refresh → check provider health and account → search available models → confirm compatibility with attachments and stage → choose target. Existing Runs and Review retain their own selection rules.

**Possible problem** — The user has to reconcile a time window, a runtime, a model and a pinned attempt across multiple surfaces.

**Option** — Put quota freshness and blocked capabilities in the picker. Offer an explicit new-attempt preview when switching a pinned target. Never infer permission to switch from low allowance alone.

**Your decision** — I like the option and make it so it works and assess with provider based because the refresh int3 code works and the claude one here is weird sometime the ui jumps (which is an issue beside fetching the claude data on usage)

## FLOW-10 Find work across Cubit

**Today** — Searching for “dark mode” can return Project, Work Item and Conversation results. Ideas are absent. A matching message can supply an excerpt, but opening the result takes you to the Conversation without targeting that message.

**Possible problem** — You remember a phrase from a design discussion but cannot remember which Project or type of record contained it.

**Option** — Use one local search dialog with contextual results and explicit modes for remote tasks and workspace files.

**Your decision** — Approved. Follow [NAV-07](navigation.md#nav-07-search) for the fourteen decisions. Walk through the target experience with these checks.

1. Open Search with Ctrl/Cmd+P. Type `>` to search commands under [NAV-16](navigation.md#nav-16-shortcut-conflicts), then remove it to return to records. With an empty query, inspect recent items. Type “dark mode” and find the Idea by its Specification and the Work Item by its description.
2. Select a Work Item while Conversations are loading. Its selection stays put when message matches arrive. Change the query to “Fix login” before another response returns. Only results for the current query should appear.
3. Distinguish identically named Work Items by Project and stage. Preview one with Space on the focused row, then reopen Search and use Enter to keep a result open.
4. Search for “dark mode” again and open a message excerpt. Land on the highlighted passage and move to the next occurrence.
5. Turn off fuzzy matching, close and reopen Search, then check Settings. Both surfaces should agree. Turn it back on and try “drk md”.
6. Explicitly select external search to find an unimported task. Switch to file search to locate a file in the intended workspace. Neither action should create a Work Item.

## FLOW-11 Start the day

**Today** — Inbox contains placeholder text. Conversation attention indicators and the Usage popover are separate. Cubit has no daily briefing in this snapshot.

**Possible problem** — After a night away, it takes several views to reconstruct what finished, what is waiting and which agent limits are close to resetting.

**Option** — Start with a daily summary, then move directly into the decisions that need action.

**Your decision** — Approved. The [daily briefing](navigation.md#nav-08u--daily-briefing) opens automatically on a new day when enabled. It is also available from Inbox. Use this example to review the flow.

1. Yesterday a PR linked to a Cubit Work Item merged, a check failed on a Wedding App Work Item tracked in Cubit and a separate agent requested permission. Group progress by Cubit-managed Project. Exclude unrelated GitHub and ClickUp activity. Today the briefing shows the merge under Yesterday and links both outstanding actions under Today. The bell shows **2**.
2. Inspect AI usage. For example, a weekly window is 65% used with 35% remaining. Yesterday at the same time it was 50% used in that same window. Show the 15 percentage point change and the reset time. A provider with no prior reading shows no trend.
3. Click the bell and inspect the pending command in the popover. Answer there or open the exact Conversation. After a successful answer, both the popover and full Inbox show **1**. The failed check remains pending.
4. Choose **Open Inbox**, filter to Wedding App and inspect the failed check. Starting a retry alone does not establish success. After the failure is resolved, the badge clears. Activity still shows the outcome.
5. Turn off automatic opening in Settings. On the following day, open the briefing manually from Inbox. Reading it leaves unresolved decisions intact.
