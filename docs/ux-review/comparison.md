# Cubit beside T3 Code and VS Code

[Flow map](README.md) · [Run and review work](execution.md) · [Publish code on GitHub](github.md) · [Navigate and manage views](navigation.md) · [Configure Cubit and agents](settings.md) · [Inspect work and recover](tools.md)

This chapter compares the approved decisions in this review with two products that people already like to use. It covers three questions. Where does Cubit differ? Which solution is better for the user? What should change?

**Cubit** means the approved plan in this review, not the version you can install today. Most of it is not built yet. Where Cubit already matches the others, the topic is only listed in [the last sections](#cmp-27-where-cubit-already-matches).

### Built since these decisions

This chapter includes everything merged into `dev` up to 27 December 2026.

| Merged change                                                                                                                       | What it changes here                                                                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **Maximum concurrent Runs** in Settings → Agents, 4 by default and up to 16 ([#153](https://github.com/Vistula-Dev/cubit/pull/153)) | Builds the main part of [CMP-01](#cmp-01-several-runs-at-once) and replaces [RUN-05a](execution.md#run-05-capacity-and-duration) |
| **Retry with another model** after a failed difficulty estimate ([#137](https://github.com/Vistula-Dev/cubit/pull/137))             | Builds most of [RUN-02g](execution.md#run-02-estimate)                                                                           |
| **Push timeout** per Project, from 1 to 15 minutes ([#136](https://github.com/Vistula-Dev/cubit/pull/136))                          | Long Git hooks no longer end a push after two minutes. Relevant for [CMP-12](#cmp-12-save-and-push)                              |
| Cubit can read how full an agent's context is and ask it to compact ([#152](https://github.com/Vistula-Dev/cubit/pull/152))         | Prepares [COMPACT-01](execution.md#automatic-compaction-across-workflows). Nothing uses it yet                                   |

### Review status and first questions

The user decided all 28 topics on 2026-12-27. Each **Your decision** line gives the result, and the recommendations below it describe the approved behavior. The **Cubit** paragraphs describe the plan before this comparison. Where a decision replaced an earlier one, the affected chapter was updated. "Better today" names the product whose solution I would rather use for that task. It is a judgment, not a measurement.

| Question                                                            | Better today          | Recommendation                                          | Where                                             |
| ------------------------------------------------------------------- | --------------------- | ------------------------------------------------------- | ------------------------------------------------- |
| May several Runs work at the same time?                             | Now equal             | Built. Decide what counts and what happens at the limit | [CMP-01](#cmp-01-several-runs-at-once)            |
| Must every Work Item have a plan first?                             | T3 Code and VS Code   | No, offer **Start without a plan**                      | [CMP-02](#cmp-02-small-tasks-without-a-plan)      |
| Can you comment on a plan, or accept it without starting?           | VS Code               | Yes to both                                             | [CMP-03](#cmp-03-answer-a-plan)                   |
| Does Cubit stop an agent after 90 minutes?                          | T3 Code and VS Code   | Remind instead of stopping                              | [CMP-04](#cmp-04-time-limit)                      |
| How precisely can you answer a permission request?                  | VS Code, then T3 Code | Allow similar commands, and say why you refuse          | [CMP-05](#cmp-05-answer-a-permission-request)     |
| Can you go back to an earlier message in every Conversation?        | T3 Code and VS Code   | Yes, with **Edit from here**                            | [CMP-06](#cmp-06-go-back-to-an-earlier-message)   |
| Can you ask something without disturbing the agent?                 | T3 Code and VS Code   | Yes, add a side question                                | [CMP-07](#cmp-07-ask-on-the-side)                 |
| Does work continue after an update restarts Cubit?                  | T3 Code and VS Code   | Yes, and also after a crash                             | [CMP-11](#cmp-11-restart-while-agents-work)       |
| Does Cubit push before you looked at the work?                      | T3 Code and VS Code   | No, only after your click                               | [CMP-12](#cmp-12-save-and-push)                   |
| Can you undo one file and mark files as viewed?                     | VS Code               | Yes to both                                             | [CMP-13](#cmp-13-check-changes-file-by-file)      |
| Can an agent repair a failing pull request?                         | T3 Code and VS Code   | Yes, with a button or by watching it                    | [CMP-14](#cmp-14-repair-a-pull-request)           |
| Where do finished Conversations go?                                 | T3 Code               | Archive, and automatically when a Work Item is Done     | [CMP-16](#cmp-16-put-finished-conversations-away) |
| Does Cubit tell you outside its window that an agent needs you?     | VS Code               | Only after you turn it on                               | [CMP-18](#cmp-18-notifications)                   |
| Does the built-in browser remember sign-ins, and may agents use it? | T3 Code and VS Code   | Remember per Project. Agents look, click and type       | [CMP-20](#cmp-20-built-in-browser)                |
| Is there a light mode?                                              | T3 Code and VS Code   | Yes, and later a theme editor                           | [CMP-22](#cmp-22-light-mode-and-contrast)         |

### Sources and limits

T3 Code was read at [commit 3633144](https://github.com/pingdotgg/t3code/tree/3633144be6d6d7f26581b35a65e9de26253f776e), VS Code at [commit cf7f2fc](https://github.com/microsoft/vscode/tree/cf7f2fc413db5784bb4b103ada8fa7b27cc3fbfb) and its [documentation at commit 98fd20e](https://github.com/microsoft/vscode-docs/tree/98fd20ed40dfda56a143a4f10fa7f244e70ad07a), all in December 2026. Most statements come from the user guides. Defaults that the guides leave out were read in the source and link there. I did not run either product. "The guide names no limit" means that I found none in the pages I read. Earlier chapters used older T3 Code commits.

VS Code has two places for agents: the Chat view in the editor and the separate **Agents window**. Some of its features depend on the agent in use, and some are experimental. Where that matters, the text says so.

## Working with an agent

## CMP-01 Several Runs at once

**Cubit** — Up to four Runs work at the same time across all Projects. **Maximum concurrent Runs** in Settings → Agents accepts 1 to 16 ([#153](https://github.com/Vistula-Dev/cubit/pull/153)). Lowering it never stops a working Run. Project Conversations and Idea discussions do not count. At the limit, a new start fails with "The concurrent Agent Run limit has been reached." It does not say which Runs are working. Accepting work, running checks and writing a pull request description also need a free place.

**T3 Code** — Each task is its own thread. A thread can get its own worktree, and the guide names no limit on how many run together. It only blocks a branch switch while a thread uses that checkout. [Working with threads](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/thread-sidebar.md)

**VS Code** — The Agents window exists to run independent tasks in parallel. It advises a separate worktree for each and warns that worktrees still share ports and databases. [Agents window](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/agents-window.md) · [Worktrees](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/worktrees.md)

**Why it matters** — Four agents are working. A fifth Work Item, "Refund export", is finished and you want to accept it. Cubit refuses, because writing the commit message needs a place too. You have to wait for an agent that has nothing to do with it.

**Better solution** — The main difference is gone. Cubit's limit is now a useful protection for your computer and your allowance, and neither guide describes one. What is left is how Cubit behaves when the limit is reached.

**Cost** — Low. The setting exists. Naming the working Runs is already approved in [RUN-05b](execution.md#run-05-capacity-and-duration).

**Your decision** — Approved CMP-01a to CMP-01e. The built limit of 4 stays. Accepting, checks and descriptions never wait for a place. At the limit, Cubit offers **Start when one finishes**.

### CMP-01 recommendations for review

- **CMP-01a · Keep** — Several Runs at once, 4 by default and at most 16, as built in [#153](https://github.com/Vistula-Dev/cubit/pull/153). This replaces [RUN-05a](execution.md#run-05-capacity-and-duration).
- **CMP-01b · Keep** — One Run per Work Item, and one writing agent per checkout as in [CHAT-07h](execution.md#chat-07-choose-branch). Local merges into the same repository still happen one after another.
- **CMP-01c · Change** — Only agents that plan, implement or review count towards the limit. Accepting work, checks, commit messages and pull request descriptions always start. Today they count.
- **CMP-01d · Add** — If all places are taken, name the Runs that use them and offer **Start when one finishes**. It uses exactly the choices you confirmed, can be cancelled and expires when Cubit closes. This brings back [RUN-05m](execution.md#run-05-capacity-and-duration) in a smaller form.
- **CMP-01e · Explain** — When a second Run starts, say once: "Two Runs use your Codex limit faster. They have separate files but share ports and databases."

## CMP-02 Small tasks without a plan

**Cubit** — A Work Item always goes through a difficulty estimate, a plan, your acceptance, implementation, your acceptance again and a Review. For a small change you can use a Project Conversation, but it works directly in your checkout and has no Review ([CHAT-01e](execution.md#chat-01-start-in-context), [CHAT-01f](execution.md#chat-01-start-in-context)).

**T3 Code** — You write a message and the agent starts. Planning is a mode you may choose. Isolation in a worktree is a separate choice for the same message. [Working with threads](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/thread-sidebar.md)

**VS Code** — Planning is recommended for uncertain or large changes. For "a small, well-defined edit" the guide says to ask the agent directly. [Planning](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/planning.md)

**Why it matters** — "Rename the button Save to Apply" needs one line. In Cubit you choose between six steps and an unprotected change in your own folder. Neither fits.

**Better solution** — Theirs for small tasks. Cubit's full path is better for work that you would regret getting wrong. You should be able to choose per Work Item.

**Cost** — Medium. The stages stay the same and Planning can be skipped. [CONTEXT.md](../../CONTEXT.md) says today that every Work Item follows one sequence.

**Your decision** — Approved CMP-02a to CMP-02d. A Work Item may start without a plan, and the estimate becomes optional.

### CMP-02 recommendations for review

- **CMP-02a · Add** — Beside **Start planning** offer **Start without a plan**. The agent gets the description of the Work Item. Worktree, saved versions, your acceptance and the Review stay exactly the same.
- **CMP-02b · Change** — Make the difficulty estimate optional with the checkbox **Estimate difficulty first** in [the start dialog](execution.md#run-01-start-planning). Cubit remembers the last choice per Project.
- **CMP-02c · Explain** — Mark such an item **No plan** and tell the reviewer. The Review then checks the change against the description only.
- **CMP-02d · Add** — While the agent works without a plan, **Plan first instead** stops it, keeps the files and opens Planning.

## CMP-03 Answer a plan

**Cubit** — You discuss the plan in messages. Each proposal has a number, versions can be compared, and accepting always starts the implementation ([RUN-03c](execution.md#run-03-plan-iterations), [RUN-03e](execution.md#run-03-plan-iterations)). Editing the text of a plan is deferred ([RUN-03m](execution.md#run-03-plan-iterations)).

**T3 Code** — A proposed plan is a card that you can expand, copy, download or save into the repository. You can select a passage and attach a comment to it. [Messages and context](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/composer.md)

**VS Code** — The **Review Plan** card opens the whole plan. You can edit it or add comments beside lines, then send all comments together. It separates **Implement Plan**, **Approve Plan Only** and **Reject**. [Planning](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/planning.md)

**Why it matters** — A plan has 14 steps and you disagree with two. In Cubit you describe in words which steps you mean. You also cannot approve a plan in the evening and start it the next day.

**Better solution** — VS Code for answering a plan. Cubit is better at history, because it keeps and compares every version.

**Cost** — Low to medium. The comment chips are already planned for code in [TOOL-07j](tools.md#tool-07-inspect-changes).

**Your decision** — Approved CMP-03a to CMP-03d. Comments on selected text and **Accept plan only**. No direct editing.

### CMP-03 recommendations for review

- **CMP-03a · Add** — Let the user select text or a step in a plan and choose **Comment**. Comments collect in the draft and are sent together, exactly like comments on code.
- **CMP-03b · Add** — Offer **Accept plan only** beside **Accept and start**. The Work Item shows **Plan v2 accepted, not started** with **Start implementation**. The start then checks the branch again as in [RUN-04b](execution.md#run-04-workspace-and-dependencies).
- **CMP-03c · Keep** — No direct editing of the plan text. Comments produce a new version with a reason in the history, which editing would not. This confirms [RUN-03m](execution.md#run-03-plan-iterations).
- **CMP-03d · Keep** — Numbered versions and **Compare with v1**. Neither guide describes a comparison between plan versions.

## CMP-04 Time limit

**Cubit** — An agent turn is stopped after 90 minutes. You can change the limit at the start, add 30 minutes near the end, and the clock pauses while the agent waits for you ([RUN-05f](execution.md#run-05-capacity-and-duration), [RUN-05h](execution.md#run-05-capacity-and-duration), [RUN-05n](execution.md#run-05-capacity-and-duration)).

**T3 Code** — The guide names no time limit. A turn ends when the agent finishes, you stop it, or a usage limit is reached. [Messages and context](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/composer.md)

**VS Code** — The guide names no time limit either. Its Autopilot mode even continues over several turns until the task is complete. [Approvals](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/approvals.md)

**Why it matters** — You start a large task and leave for lunch and a meeting. After 90 minutes Cubit stops an agent that was working well. If you had set 240 minutes, a stuck agent would have worked for four hours without anybody noticing.

**Better solution** — Theirs as the starting point, because a clock cannot tell useful work from a stuck agent. A reminder solves the real problem, which is that nobody noticed.

**Cost** — Low. It uses the same timer.

**Your decision** — Approved CMP-04a to CMP-04c. Remind instead of stopping.

### CMP-04 recommendations for review

- **CMP-04a · Change** — After 90 minutes remind instead of stopping: "“Detect first launch of the day” has worked for 90 minutes." Offer **Keep going** and **Stop**. Without an answer the agent continues. This replaces the limit in [RUN-05f](execution.md#run-05-capacity-and-duration) and [RUN-05i](execution.md#run-05-capacity-and-duration).
- **CMP-04b · Add** — Keep a fixed limit as a choice at the start: **Stop after…**, off by default.
- **CMP-04c · Add** — If the agent has produced no output and changed no file for 15 minutes, say "No activity for 15 minutes" in the Conversation and in Inbox. This is the more useful sign that it is stuck.

## CMP-05 Answer a permission request

**Cubit** — **Allow once**, **Allow for Run** and **Deny**. For a command, **Allow for Run** covers only the exact same command in the same folder ([CHAT-10d](execution.md#chat-10-permission-pause), [CHAT-10e](execution.md#chat-10-permission-pause)). Levels are **Restricted**, **Always ask**, **Allow safe** and **Allow all**. Implementation starts with **Allow all** ([CHAT-06l](execution.md#chat-06-choose-access)).

**T3 Code** — Approve, decline or always allow for this session. While a request from Claude is open, typing a message declines it and sends your words as the reason. Levels are Supervised, Auto-accept edits, Auto and Full access, which is the default. In **Auto** the provider itself approves routine actions and asks about risky ones. [Permission modes](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/permission-modes.md)

**VS Code** — You choose what to allow, for example the exact command or everything that begins with `npm run build`. Then you choose how long: once, this session or always. It starts with manual permissions and also has a level where a model decides what needs you. [Approvals](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/approvals.md)

**Why it matters** — The agent runs `pnpm test launch`, then `pnpm test launch --watch=false`. Cubit asks twice. If you answer **Deny**, the agent does not know why and may try something similar.

**Better solution** — VS Code for the scope of a permission. T3 Code for refusing with a reason. **Allow all** as the default matches T3 Code, and your decision to keep it is sound, because VS Code's default would stop a long Run many times.

**Cost** — Low for the reason. Medium for similar commands, because Cubit must compare commands safely.

**Your decision** — Approved CMP-05a to CMP-05c. **Deny and explain…** and commands with the same beginning, until the Run ends. No permanent permissions. CMP-05d is deferred.

### CMP-05 recommendations for review

- **CMP-05a · Add** — Beside **Deny** offer **Deny and explain…**. The text goes to the agent with the refusal. A plain message in the composer never answers a request, as decided in [CHAT-10m](execution.md#chat-10-permission-pause).
- **CMP-05b · Add** — For a simple command, offer **Allow commands starting with `pnpm test`** until the Run ends. Never offer this for a command that joins several commands or writes into a file.
- **CMP-05c · Keep** — No permission that lasts beyond the Run. VS Code has **Always Allow**, but such rules are easy to forget. [CHAT-06l](execution.md#chat-06-choose-access) already gives each Project a default level.
- **CMP-05d · Defer** — A level where the provider decides what is risky. Both products have it. Codex, Claude Code and Antigravity offer it, OpenCode does not, so its meaning would differ per provider.

## CMP-06 Go back to an earlier message

**Cubit** — **Go back…** exists on saved versions of a Work Item. It restores the files and removes later messages, which stay readable under **Earlier attempt** ([RUN-06p](execution.md#run-06-inspect-implementation)). In Project Conversations, Planning and Idea discussions you cannot go back.

**T3 Code** — **Edit from here** under any message you sent puts that text back into the composer and removes what came after. You choose whether files go back too. Files can go back only in a worktree that no other thread uses. [Messages and context](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/composer.md)

**VS Code** — You can edit an earlier request, which reverts file changes from there on and sends the new text. **Restore Checkpoint** restores files and Conversation without sending. [Review and revert](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/review-code-edits.md)

**Why it matters** — Your third message was unclear and the agent went in the wrong direction for ten minutes. The clean fix is to rewrite that message. In a Project Conversation you can only add more messages on top.

**Better solution** — T3 Code, because it asks what should happen to the files. Cubit is better afterwards, because the removed part stays readable.

**Cost** — Medium. [RUN-06p](execution.md#run-06-inspect-implementation) already needs a way to shorten the provider's history.

**Your decision** — Approved CMP-06a to CMP-06c. **Edit from here** in every Conversation. Files go back only in a Work Item worktree.

### CMP-06 recommendations for review

- **CMP-06a · Add** — Offer **Edit from here** on every message you sent, in every Conversation. The text returns to the composer. Later messages move to **Earlier attempt**.
- **CMP-06b · Protect** — In a Work Item worktree offer **Also restore files**. In your own checkout never restore files, and say "Files stay as they are now." Otherwise your own edits could be lost.
- **CMP-06c · Keep** — **Go back…** on saved versions stays as it is and uses the same dialog.

## CMP-07 Ask on the side

**Cubit** — A message sent while the agent works is steered into its turn or waits in the queue ([CHAT-08k](execution.md#chat-08-send-and-recover)). An Idea can have several discussions, but a Conversation cannot branch.

**T3 Code** — `/btw` or **Side chat** opens a second chat with the same context while the first keeps working. The answer can be added to the main chat. `/fork` or **Fork from this response** starts an independent copy. [Working with threads](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/thread-sidebar.md)

**VS Code** — The same two ideas with the same words: `/btw` for a side chat and `/fork` for a copy, also from an earlier message. [Manage sessions](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/sessions/manage-sessions.md)

**Why it matters** — The agent is implementing and you wonder "Why does it store the date in local time?" In Cubit the question goes to the working agent and can distract it, or waits until the end.

**Better solution** — Theirs. Both arrived at the same solution, which is a strong sign.

**Cost** — Medium. It needs a second provider session that starts from the same history. Not every provider may allow that.

**Your decision** — Approved CMP-07a to CMP-07d. The user added **Fork**, which was first suggested for later. A fork of a Work Item becomes a new Work Item with its own worktree.

### CMP-07 recommendations for review

- **CMP-07a · Add** — Add **Ask on the side** and `/btw`. It opens beside the Conversation, knows what was said so far and can only read files. It never changes the main Conversation.
- **CMP-07b · Add** — Offer **Add to message**, which puts the answer into the main draft as a chip. Nothing is sent by itself.
- **CMP-07c · Protect** — A side question does not count as a Run and does not wait for one. It uses your allowance, which the first use explains.
- **CMP-07d · Add** — Offer **Fork** and `/fork`, also from an earlier answer. A fork of a Work Item is a new Work Item with its own worktree, starting from the files as they are now. It links back to the original. In a Project Conversation the fork stays in the same checkout, and only one of the two writes at a time as in [CHAT-07h](execution.md#chat-07-choose-branch). VS Code forks share a worktree and [do not isolate changes](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/sessions/manage-sessions.md).

## CMP-08 Quote and reuse messages

**Cubit** — Terminal output, web page text, files and code comments can be added to the draft as chips ([TERM-03c](tools.md#term-03-keyboard-and-clipboard), [TOOL-08h](tools.md#tool-08-embedded-browser), [TOOL-07j](tools.md#tool-07-inspect-changes)). A passage from an answer cannot. There is no way to bring back an earlier message except copying it.

**T3 Code** — Select text in an answer and click **Cite**. The chip can carry a comment and leads back to the source. Arrow Up in an empty composer brings back earlier prompts. **Ctrl+S** puts a draft aside for later. [Messages and context](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/composer.md)

**VS Code** — **Quote** adds the selected text to the draft. [Manage sessions](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/sessions/manage-sessions.md) It also keeps a history of sent prompts. [Source](https://github.com/microsoft/vscode/blob/cf7f2fc413db5784bb4b103ada8fa7b27cc3fbfb/src/vs/workbench/contrib/chat/common/widget/chatWidgetHistoryService.ts)

**Better solution** — T3 Code, because the quote keeps its source and can carry a comment.

**Cost** — Low. The chips exist already.

**Your decision** — Approved CMP-08a and CMP-08b. **Quote** and Arrow Up. CMP-08c is deferred.

### CMP-08 recommendations for review

- **CMP-08a · Add** — When text in an answer is selected, show **Quote** beside it. It becomes a chip like terminal output, with an optional comment and a link to the message.
- **CMP-08b · Add** — Arrow Up in an empty composer brings back the last message you sent there. Press it again for older ones, Arrow Down for newer ones. Escape empties the composer again.
- **CMP-08c · Defer** — Putting drafts aside. Cubit already keeps one draft per Conversation and marks it ([NAV-14p](navigation.md#nav-14-leaving-a-draft)).

## CMP-09 How much agent activity to show

**Cubit** — A failed command shows its exit code and last lines, and the full output is in **Activity** ([CHAT-09d](execution.md#chat-09-read-output)). All other steps are always listed. There is no choice.

**T3 Code** — Four levels: show all steps, hide successful steps, hide all steps, or show only your message and the final answer. Requests, questions and errors are always shown. [Activity log](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/activity-log.md)

**VS Code** — Experimental settings group the steps and fold away the reasoning. [Settings reference](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/reference/ai-settings.md)

**Better solution** — T3 Code. A long Run produces hundreds of steps, and most people want to see only those that failed.

**Cost** — Low.

**Your decision** — Approved CMP-09a and CMP-09b. One setting that starts with **Show all**.

### CMP-09 recommendations for review

- **CMP-09a · Add** — Settings → Conversations → **Agent steps**: **Show all** (default), **Hide successful steps** and **Only the final answer**. Requests, questions and errors always stay visible.
- **CMP-09b · Protect** — The setting changes only the display. **Activity**, Search and exported evidence keep every step.

## CMP-10 When an allowance runs out

**Cubit** — Usage shows the limits and when they reset ([USE-05b](settings.md#use-05-read-the-bar)). A Run that hits a limit fails, and you resume it by hand or start a new attempt with another model ([RUN-06j](execution.md#run-06-inspect-implementation), [FLOW-09](journeys.md#flow-09-choose-an-agent-under-quota-pressure)).

**T3 Code** — The thread is marked **Limited** and offers **Resume at reset** or **Snooze until reset**. Either can become the default. You can cancel the waiting resume. [Working with threads](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/thread-sidebar.md)

**VS Code** — You can send a request later at a chosen time. [Agents window](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/agents-window.md) I found no automatic resume after a limit in the pages I read.

**Why it matters** — The Codex limit is used up at 23:10 and resets at 02:00. T3 Code continues at night. In Cubit nothing happens until you return.

**Better solution** — T3 Code.

**Cost** — Medium. It needs a reliable reset time from each provider. It also means that an agent starts while you are away, but only for work that you already approved.

**Your decision** — Approved CMP-10a to CMP-10c. **Continue at 02:00** is offered each time, and nothing continues without that click.

### CMP-10 recommendations for review

- **CMP-10a · Add** — When a limit stops a Run, show **Continue at 02:00**, **Choose another model** and **Not now**. Nothing continues unless you click the first one.
- **CMP-10b · Protect** — Continue only if Cubit is open and the branch, the plan and the access level are unchanged. Otherwise put it in Inbox with the reason.
- **CMP-10c · Explain** — Show "Continues at 02:00" on the Work Item with **Cancel**. If the provider gives no reset time, do not offer it.

## CMP-11 Restart while agents work

**Cubit** — For an update, Cubit offers **Restart when finished**, **Stop work and restart now** or **Later** ([UPD-01c](settings.md#upd-01-cubit-itself)). After any restart, stopped work waits for **Resume**.

**T3 Code** — Active threads continue by themselves after an update, a crash or a reboot. Threads that waited for your answer do not. After three crashes in a row it stops trying. [Updating](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/updating.md)

**VS Code** — Active sessions continue after VS Code restarts itself, but not after you quit. Before restarting it warns about sessions that wait for your answer. [Manage sessions](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/sessions/manage-sessions.md)

**Why it matters** — An important fix for Cubit is ready and an agent needs another 40 minutes. You wait, or you stop it and remember to resume it.

**Better solution** — VS Code's rule. A restart that Cubit does itself should not cost you anything. After a crash or after you quit, asking first is safer.

**Cost** — Medium. It needs the same **Resume** that is already planned.

**Your decision** — The user chose the behavior of T3 Code instead of the suggestion: agents always continue by themselves, also after a crash. CMP-11a to CMP-11c were rewritten for it.

### CMP-11 recommendations for review

- **CMP-11a · Change** — After an update, a crash or a restart of the computer, agents continue by themselves once Cubit is open again. In [UPD-01c](settings.md#upd-01-cubit-itself), **Restart now and continue afterwards** takes the place of **Stop work and restart now**. **Restart when finished** stays the default.
- **CMP-11b · Protect** — Do not continue work that waits for your answer, that you stopped or that you ended with **Stop and quit**. After three crashes in a row, wait for **Resume**. These are T3 Code's rules, except for quitting.
- **CMP-11c · Protect** — Tell the agent that it was interrupted and must check what was already done before it repeats a command. Show "Continued after a restart" in the Conversation. Settings → Agents → **Continue work after restarts** is on by default and can be switched off.

## Review and deliver

## CMP-12 Save and push

**Cubit** — When the agent finishes, Cubit commits the work as a saved version and, as first decided, pushes it to GitHub by default, before you look at it ([RUN-06n](execution.md#run-06-inspect-implementation), [GH-05a](github.md#gh-05-automatic-branch-publication)). You accept later. A file that looks like a secret stops this ([RUN-06o](execution.md#run-06-inspect-implementation)).

**T3 Code** — It keeps hidden checkpoints for going back. Commit and push happen when you click them or ask the agent. The buttons are even hidden by default. [Source control](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/source-control.md)

**VS Code** — Changes stay uncommitted until you select **Commit** or **Create PR**. Its **Commit** button in the Agents window skips your Git hooks. [Agents window](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/agents-window.md)

**Why it matters** — A saved version protects your work better than either product does. But code that nobody has read becomes visible to everyone with access to the repository, and may start paid checks.

**Better solution** — For saving, Cubit. For pushing, the others are more careful and Cubit loses less work if a computer breaks. You chose pushing for that reason, so I recommend keeping it and making the first time a clear choice. Cubit already asks once per Project before it updates ClickUp ([TASK-05](tasks.md#task-05-map-progress), [GH-14](github.md#gh-14-downstream-completion)).

**Cost** — Very low.

**Your decision** — The user chose to push only after a click, as in T3 Code and VS Code. This replaces the earlier default in [GH-05a](github.md#gh-05-automatic-branch-publication). Cubit still saves a version on this computer. CMP-12b and CMP-12c were rewritten for it.

### CMP-12 recommendations for review

- **CMP-12a · Keep** — Save a version on this computer whenever the agent finishes. Never skip Git hooks.
- **CMP-12b · Change** — Push only after a click. After saving, the Conversation shows "Saved version 2 on this computer" with **View changes** and **Push…**. Creating a pull request also pushes, because that is your click.
- **CMP-12c · Keep** — The Project setting stays, with a new starting value: **Push work** offers **Only when I click** (default), **When I accept** and **When the agent finishes**.

## CMP-13 Check changes file by file

**Cubit** — One **Changes** tab with a file list, all saved versions and comments on lines ([TOOL-07c](tools.md#tool-07-inspect-changes), [TOOL-07h](tools.md#tool-07-inspect-changes)). Undoing works only for a whole version. Undoing one file, staging and a **Viewed** mark are deferred ([TOOL-07n](tools.md#tool-07-inspect-changes)). Code has no colors, because that needs a new package ([TOOL-05l](tools.md#tool-05-browse-files)).

**T3 Code** — Changes by turn, uncommitted, compared with the base branch, or by commit. Files in a pull request can be marked as viewed, and the mark is cleared when they change. Code is colored and there are colors for color-blind users. [Diffs](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/diffs.md) · [Source control](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/source-control.md)

**VS Code** — **Mark as Reviewed** in the Agents window, cleared when the file changes. In the editor, **Keep** or **Undo** for one change, one file or everything. Test files can be listed after the code. [Review and revert](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/review-code-edits.md)

**Why it matters** — The agent changed twelve files. Eleven are right, but it also reformatted `package.json`. In Cubit you go back to the previous version and lose the other eleven, or ask the agent to undo one file.

**Better solution** — VS Code for undoing one file. Both for the viewed mark. Accepting work is a central step in Cubit, so checking it should be at least as comfortable as in the others.

**Cost** — Medium. Colors need a package. T3 Code uses `@pierre/diffs`. Adding any package needs your permission.

**Your decision** — Approved CMP-13a to CMP-13c. Undo one file, **Viewed** marks and colored code. The package for colors still needs a separate permission. CMP-13d is deferred.

### CMP-13 recommendations for review

- **CMP-13a · Add** — In a Work Item worktree offer **Undo changes in this file…** in the file menu. It restores the file from the start of the work or from an earlier version, saves a new version and offers **Undo**. This takes one part out of [TOOL-07n](tools.md#tool-07-inspect-changes).
- **CMP-13b · Add** — Add a **Viewed** checkbox per file and show "7 of 12 viewed" beside **Accept**. A mark disappears when the file changes. It never blocks acceptance.
- **CMP-13c · Add** — Color the code in **Changes** and in the file preview. Compare two or three packages first and ask you before adding one.
- **CMP-13d · Defer** — Undoing single lines and staging. With numbered versions they are rarely needed, and your own editor does both.

## CMP-14 Repair a pull request

**Cubit** — Shows checks, conflicts and blockers of a pull request, puts new blockers into Inbox and names the next step ([GH-11j](github.md#gh-11-watch-for-changes), [GH-12h](github.md#gh-12-merge-method)). Fixing starts with a request that you write yourself. In [FLOW-04](journeys.md#flow-04-pick-up-assigned-work) you asked for a "fix (with AI) button" on failures. No GitHub section has one yet.

**T3 Code** — You can tell an agent to watch a pull request. It wakes up when a check fails, someone comments or a conflict appears. It stops watching after a merge or after ten comments in a row. [Source control](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/source-control.md)

**VS Code** — **Agent Merge** can answer reviews, fix failed checks, resolve conflicts and optionally merge. It must be enabled and warns that it starts agent turns by itself. [Agents window](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/agents-window.md)

**Why it matters** — A check fails in pull request #42 because a test expects the old text. You open GitHub, copy the log, return to Cubit and describe the problem.

**Better solution** — Theirs, but with your click at the start. In Cubit an accepted version has a Review, so a repair must go through your acceptance again.

**Cost** — Medium. Cubit must read the log of a failed check from GitHub.

**Your decision** — Approved CMP-14a to CMP-14d. The user added automatic watching, which was first suggested for later. A watching agent may push its repairs to that pull request. It never merges.

### CMP-14 recommendations for review

- **CMP-14a · Add** — Beside a failed check, a conflict and unanswered review comments, show **Fix with agent…**. It opens the request with the log, files or comments already attached. You can edit it before sending.
- **CMP-14b · Protect** — A repair started with the button continues in the Implementation Conversation. You accept it again and Review runs again, as in [RUN-09](execution.md#run-09-return-to-implementation). Text from GitHub is marked as quoted content and never as your instruction.
- **CMP-14c · Add** — Offer **Watch and repair** on one pull request at a time, off by default. The agent starts when a check fails, a conflict appears or a person with write access comments. It pushes its repair to that pull request only, although [GH-05k](github.md#gh-05-automatic-branch-publication) otherwise waits for acceptance. Say so when the user turns it on: "Repairs reach #42 before you see them."
- **CMP-14d · Protect** — Mark each such version **Pushed by agent, not accepted** and list it in Inbox. Watching turns automatic merge off. Before merging in Cubit you accept the versions and Review runs again. Stop watching after a merge, after **Stop** or after ten wakes by comments in a row, as T3 Code does, and also after three repairs that did not help.

## CMP-15 Prepare and clean up worktrees

**Cubit** — Every implementation gets a worktree from the newest remote commit. A Project can define one setup command ([RUN-04n](execution.md#run-04-workspace-and-dependencies)). After Done, Cubit offers to remove the worktree, but never does so by itself ([RUN-10p](execution.md#run-10-finish)). There is no list of all worktrees, except after erasing data ([SET-09h](settings.md#set-09-erase-installation-data)).

**T3 Code** — Setup scripts run when a worktree is created. Automatic cleanup is off by default. When it is on, it protects uncommitted work. [Project settings](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/project-settings.md)

**VS Code** — It can copy chosen ignored files, such as local configuration, into a new worktree. That setting is experimental. **Worktree Cleanup** lists all worktrees with branch, path and size, and you remove the selected ones. [Worktrees](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/worktrees.md)

**Why it matters** — Your app needs `.env.local`. It is not in Git, so it is missing in every new worktree and the first check fails. After two months, 30 worktrees with their own `node_modules` can fill a disk.

**Better solution** — VS Code for both. A list is easier to trust than automatic deletion.

**Cost** — Low.

**Your decision** — Approved CMP-15a to CMP-15c. The user added automatic cleanup, off by default.

### CMP-15 recommendations for review

- **CMP-15a · Add** — In Project settings add **Copy into new worktrees**, a list such as `.env.local`. Only files that Git ignores can be listed. Say that the agent can read them. Copies are never committed, as in [RUN-06o](execution.md#run-06-inspect-implementation).
- **CMP-15b · Add** — In Settings add a **Worktrees** list with Project, Work Item, branch, size and last use. Select several and choose **Remove**. The protections from [RUN-10p](execution.md#run-10-finish) apply to each.
- **CMP-15c · Add** — Offer automatic cleanup, off by default as in T3 Code: "Remove worktrees 14 days after a Work Item is Done." It uses the protections from [RUN-10p](execution.md#run-10-finish), never removes uncommitted work and lists what it removed.

## Find and organize

## CMP-16 Put finished Conversations away

**Cubit** — Ideas and Work Items can be archived ([IDEA-15](ideas.md#idea-15-archive-and-return), [ITEM-07](projects.md#item-07-delete-work-item)). A Conversation can only be renamed or deleted for good. [NAV-06](navigation.md#nav-06-managing-a-conversation) still asks whether it should have an archive.

**T3 Code** — **Settle** moves a thread to a finished group, where search still finds it and a new message brings it back. This happens by itself after seven days or when its pull request is merged. **Snooze** hides it until a chosen time. **Archive** removes it from the list and from search. [Working with threads](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/thread-sidebar.md)

**VS Code** — **Archive**, called **Mark as Done** in the Agents window, is separate from **Delete**. A filter brings archived sessions back. [Manage sessions](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/sessions/manage-sessions.md)

**Why it matters** — One Work Item creates a Planning, an Implementation and a Review Conversation. Twenty finished items leave 60 rows in the sidebar. The only way to clean up is to delete history you may need.

**Better solution** — T3 Code, because it cleans up by itself and nothing is lost. Three different ways to put something away are too many for Cubit. One is enough.

**Cost** — Low.

**Your decision** — Approved CMP-16a to CMP-16d. One **Archive**, and automatically seven days after a Work Item is Done.

### CMP-16 recommendations for review

- **CMP-16a · Add** — Add **Archive** to the menu of a Conversation, above **Delete**. It asks nothing and offers **Undo**. This answers the open question in [NAV-06](navigation.md#nav-06-managing-a-conversation).
- **CMP-16b · Add** — When a Work Item is Done, archive its Conversations after seven days. The Work Item still links to them. Never archive while an agent works, a request is open or the draft contains text.
- **CMP-16c · Keep** — Search finds archived Conversations and labels them **Archived**. Sending a message restores one. T3 Code hides archived threads from search, which makes them hard to find again.
- **CMP-16d · Add** — Show **Archived** as a filter in the sidebar, like the one for Ideas in [IDEA-01z](ideas.md#idea-01-capture).

## CMP-17 Work through Inbox

**Cubit** — One Inbox for all Projects with **Needs attention**, **Awaiting decision** and **Activity**. Entries leave by themselves when they are resolved ([NAV-08](navigation.md#nav-08-inbox-and-account)).

**T3 Code** — No separate inbox. The thread list shows which threads need you, and **Snooze** hides one until later. [Working with threads](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/thread-sidebar.md)

**VS Code** — An optional Inbox mode of the session list. An entry can be acknowledged, put on hold or snoozed. After you answer, the next entry opens by itself. [Organize sessions](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/sessions/organize-sessions.md)

**Better solution** — Cubit. It includes tasks, plans, merges and conflicts, not only chats, and you can answer in place. Two small things are worth taking from VS Code.

**Cost** — Low.

**Your decision** — Approved CMP-17a to CMP-17c. **Later** and **Next**. The next entry does not open by itself.

### CMP-17 recommendations for review

- **CMP-17a · Add** — Offer **Later** on an entry with **In 1 hour**, **Tomorrow morning** and a chosen time. It leaves the count until then and returns earlier if something new happens. It answers nothing.
- **CMP-17b · Add** — After you answer an entry in the full Inbox, show **Next: 4 left** and focus it. Do not open the next one automatically, because a second Enter could answer something you have not read.
- **CMP-17c · Keep** — No **Acknowledge**. In Cubit an open decision stays visible until it is decided or postponed.

## CMP-18 Notifications

**Cubit** — Notifications from the operating system are optional and chosen by category ([NAV-08](navigation.md#nav-08-inbox-and-account)). The starting value is not decided.

**T3 Code** — Off by default. You can choose notifications, sound or both. [Source](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/packages/contracts/src/settings.ts#L465-L473)

**VS Code** — On by default when the window is not in front, for questions and for finished answers. [Source](https://github.com/microsoft/vscode/blob/cf7f2fc413db5784bb4b103ada8fa7b27cc3fbfb/src/vs/workbench/contrib/chat/browser/chat.shared.contribution.ts#L744-L754)

**Why it matters** — An agent asks for permission after five minutes. You work in another program and notice it an hour later.

**Better solution** — VS Code. A message is useful exactly when you cannot see Cubit, and disturbing when you can.

**Cost** — Very low.

**Your decision** — Notifications start switched off, as in T3 Code. CMP-18a was rewritten for it. Approved CMP-18b and CMP-18c.

### CMP-18 recommendations for review

- **CMP-18a · Change** — Notifications start switched off. Settings offers the categories **Needs your answer**, **Finished** and **Failed**, and sound as a separate choice. Once on, they appear only while no Cubit window is in front. The first time an agent waits for an answer, Inbox says once: "Cubit can tell you when it is in the background" with **Turn on notifications**.
- **CMP-18b · Protect** — Show the Work Item and the reason, but no command, code or message text. A notification can appear on a shared screen.
- **CMP-18c · Add** — Clicking it opens the exact place. If several arrive within a few seconds, show one: "3 agents need you".

## CMP-19 Ask first or offer Undo

**Cubit** — Both, with different times. A discarded text can be restored for 30 seconds ([NAV-14s](navigation.md#nav-14-leaving-a-draft)), a deleted report for ten ([UI-05j](tools.md#ui-05-notices-and-diagnostics)), a setting until Settings closes ([SET-02c](settings.md#set-02-save-or-reset-a-preference)). Closing changed forms opens a dialog ([NAV-14i](navigation.md#nav-14-leaving-a-draft)).

**T3 Code** — Settling, snoozing, archiving and discarding a draft happen at once and show **Undo** for five seconds, also with Ctrl+Z. Deleting a thread asks first. [Working with threads](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/thread-sidebar.md)

**VS Code** — When you quit, unsaved edits are kept without a question and return at the next start. [Hot exit](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/editing/codebasics.md)

**Why it matters** — People stop reading dialogs that appear often. Then they also click through the one that deletes something.

**Better solution** — T3 Code for a simple rule. VS Code for quitting.

**Cost** — Low. Most parts are already planned.

**Your decision** — Approved CMP-19a to CMP-19d. **Undo** if possible, otherwise ask first. Quitting keeps drafts without a question.

### CMP-19 recommendations for review

- **CMP-19a · Standardize** — Use one rule everywhere. If an action can be taken back, do it at once and offer **Undo**. If it cannot, or if others see the result, ask first and name what is lost.
- **CMP-19b · Standardize** — Show **Undo** for ten seconds and pause the time while the pointer or keyboard focus is on it. Discarded text keeps its 30 seconds. Settings keep their own rule.
- **CMP-19c · Add** — Ctrl+Z does the same as **Undo** while no text field, editor or terminal has the focus.
- **CMP-19d · Protect** — Quitting Cubit never asks about drafts and unfinished forms. It keeps them and restores them, which [NAV-14u](navigation.md#nav-14-leaving-a-draft) already prepares. It still asks about working agents ([CHAT-11b](execution.md#chat-11-stop-retry-and-quit)).

## Tools and appearance

## CMP-20 Built-in browser

**Cubit** — One page per view. Each Project has its own sign-ins, which are forgotten when Cubit quits ([TOOL-08g](tools.md#tool-08-embedded-browser)). The agent cannot see or use the browser ([TOOL-08i](tools.md#tool-08-embedded-browser)). Developer tools, page sizes, several tabs and agent control are deferred ([TOOL-08m](tools.md#tool-08-embedded-browser), [TOOL-08n](tools.md#tool-08-embedded-browser)).

**T3 Code** — Profiles keep sign-ins. Agents can open pages, click, type and take screenshots, which can be switched off. **Take control** lets you interrupt. You can pick an element and send it with a comment. [Built-in browser](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/browser.md)

**VS Code** — Sign-ins are kept and shared by default, or separated per workspace. It has developer tools and several tabs. Agents can open and test pages. [Integrated browser](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/debugtest/integrated-browser.md) · [Browser tools for agents](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/browser-tools.md)

**Why it matters** — You sign in to your own app every morning. And when an agent changes a button, it cannot check how the button looks. You are the only one who can.

**Better solution** — Theirs on both points. An agent that can look at its own result makes fewer mistakes. Separate sign-ins per Project are better in Cubit than VS Code's shared default.

**Cost** — Low for keeping sign-ins. High for agent access, which needs its own permission rules.

**Your decision** — Approved CMP-20a to CMP-20d. The user extended CMP-20b: agents may also click and type, not only look.

### CMP-20 recommendations for review

- **CMP-20a · Change** — Keep sign-ins per Project after a restart and offer **Clear sign-ins for this Project** in the browser menu. This changes your decision in [TOOL-08g](tools.md#tool-08-embedded-browser). The trade-off is that sign-ins stay on this computer.
- **CMP-20b · Add** — Agent access follows the first browser version and is complete from the start: open pages, take a screenshot, read errors, click and type. Pages from this computer need no question. Every other website asks first with **Allow once** and **Allow for Run**.
- **CMP-20c · Protect** — The agent uses its own empty sign-in space, never yours. Show **Agent is using the browser** with **Take over** and **Stop**. A Project setting switches it off.
- **CMP-20d · Change** — Move **Open developer tools** and page sizes for phone and tablet from [TOOL-08m](tools.md#tool-08-embedded-browser) into the first version. They need little work and web developers look for them.

## CMP-21 Commands you start often

**Cubit** — A Project has automated checks and one setup command. Named commands such as **Start development server** are deferred ([TERM-01j](tools.md#term-01-open-a-shell)).

**T3 Code** — Project actions for setup, development, tests and cleanup, each with a button and a possible shortcut. An action can open its page in the browser. [Project actions](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/t3-json.md)

**VS Code** — Tasks run scripts from the repository and can be started by name. [Tasks](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/debugtest/tasks.md)

**Why it matters** — To see a change you open a terminal in the right worktree, type `pnpm dev`, wait for the address and open it. You do this for every Work Item.

**Better solution** — T3 Code, because one click ends at the running page.

**Cost** — Medium.

**Your decision** — Approved CMP-21a to CMP-21c.

### CMP-21 recommendations for review

- **CMP-21a · Add** — In Project settings add **Commands** with a name, the command and an optional address. A **Run** button in the terminal bar starts one in the workspace you are looking at. This brings back [TERM-01j](tools.md#term-01-open-a-shell).
- **CMP-21b · Protect** — Commands start only when you click them. They are stored in Cubit and never taken from a repository without asking. Cubit can suggest scripts from `package.json`.
- **CMP-21c · Add** — With an address, show **Open in Browser** when something answers there. While the command runs, the button becomes **Stop**.

## CMP-22 Light mode and contrast

**Cubit** — One dark theme. Themes and a light mode are deferred ([SET-04h](settings.md#set-04-type-and-scale)).

**T3 Code** — Light, dark and system, plus a theme editor that also imports VS Code themes. [Appearance](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/appearance.md)

**VS Code** — Many themes, including high contrast on every platform. [Themes](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/configure/themes.md) · [Accessibility](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/configure/accessibility/accessibility.md)

**Why it matters** — In a bright room, or with some eye conditions, dark text on a light background is easier to read. This decides whether a person can use Cubit at all, so it is more than taste.

**Better solution** — Theirs. A theme editor is useful but not needed for reading comfortably.

**Cost** — Medium. Colors already come from the theme, so the work is one second set of values and checking every view.

**Your decision** — Approved CMP-22a and CMP-22b. The user added a theme editor in CMP-22c, which was first suggested for later.

### CMP-22 recommendations for review

- **CMP-22a · Add** — Settings → Appearance → **Theme**: **Dark**, **Light** and **Match system**. **Dark** stays the default for existing users. This brings back the first part of [SET-04h](settings.md#set-04-type-and-scale).
- **CMP-22b · Protect** — Check the contrast of text, borders, focus outlines, diffs and Project colors in both. Follow the high contrast setting of the operating system.
- **CMP-22c · Add** — After light mode works everywhere, add a theme editor like T3 Code's: copy a theme, change its colors and import a VS Code theme. Only the named colors of Cubit's theme can change. Warn when text becomes hard to read and offer **Reset**. Custom CSS stays out.

## CMP-23 Settings you changed

**Cubit** — One place per setting, applied at once with **Undo** and a reset ([SET-02](settings.md#set-02-save-or-reset-a-preference)). Some settings belong to a Project, such as pushing ([GH-05a](github.md#gh-05-automatic-branch-publication)) and access ([CHAT-06l](execution.md#chat-06-choose-access)). Changed settings are listed only when you reset all of them ([SET-02j](settings.md#set-02-save-or-reset-a-preference)).

**T3 Code** — You choose for which Project a setting applies. An icon shows where the current value comes from and resets it. Shared defaults can live in the repository as `t3.json`. [Project settings](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/project-settings.md)

**VS Code** — A colored bar marks changed settings and `@modified` lists them. A Project can store its settings in the repository. [Settings](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/configure/settings.md)

**Better solution** — VS Code for finding what you changed. T3 Code for showing where a value comes from. Cubit's **Undo** beside the setting is better than both.

**Cost** — Low.

**Your decision** — Approved CMP-23a and CMP-23b. CMP-23c is deferred.

### CMP-23 recommendations for review

- **CMP-23a · Add** — Mark each changed setting and offer the filter **Changed**, which lists all of them.
- **CMP-23b · Add** — In Project settings say under each value "Same as in Settings" or "Only for Daily Briefing", with **Use the value from Settings**. Apply this only to settings that exist in both places.
- **CMP-23c · Defer** — Project settings stored in the repository. They help teams, but a downloaded repository could then change what runs on your computer.

## Features that Cubit does not have

## CMP-24 Both others have it

Topics with their own section above are not repeated. **Later** means that the idea is good but other work comes first. **No** means that it does not fit Cubit.

| Feature                                                                                                                                                                                                                                                                                                                           | What it does                                                                      | Recommendation                                                                                                                                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Same prompt to several models ([T3 Code](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/thread-sidebar.md), [VS Code](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/compare-models.md))                                     | Two or more agents solve one task in separate worktrees. You keep the best result | **Later.** Several Runs can work at once now, but one Work Item still has one Run. VS Code can even let a further model judge the results           |
| Scheduled agent tasks ([T3 Code](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/project-settings.md), [VS Code](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/automations.md))                                              | An agent runs every morning or when something happens on GitHub                   | **Later.** The [Daily briefing](navigation.md#nav-08u--daily-briefing) covers the most common wish without an agent                                 |
| Chat without a Project ([T3 Code](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/thread-sidebar.md), [VS Code](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/agents-window.md))                                             | Ask something that belongs to no repository                                       | **No.** A personal Idea already does this and keeps the result ([FLOW-02](journeys.md#flow-02-explore-before-committing-to-a-repository))           |
| Several repositories in one task ([T3 Code](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/multi-repo-projects.md), [VS Code](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/agents-window.md))                              | One change across a frontend and a backend repository                             | **Later.** Cubit's branches, Reviews and pull requests are built around one repository                                                              |
| Agents on another computer, in the browser or on a phone ([T3 Code](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/remote-access.md), [VS Code](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/sessions/manage-sessions.md)) | Start or answer an agent away from your desk                                      | **Later.** Answering a permission request on a phone would be the most useful first part                                                            |
| Editing files ([T3 Code](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/diffs.md), VS Code is an editor)                                                                                                                                                                             | Correct one line without leaving the application                                  | **No change.** [TOOL-05l](tools.md#tool-05-browse-files) defers it. **Open in editor** is enough for now. Comments on lines cover small corrections |
| Agent settings in one place ([T3 Code](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/tools.md), [VS Code](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/reference/mcp-configuration.md))                                       | Add external tools (MCP servers) once and use them with every agent               | **Later.** Today each agent uses its own configuration                                                                                              |

**Your decision** — Approved as listed. Everything marked **Later** stays later.

## CMP-25 Only T3 Code has it

| Feature                                                                                                                                                                                                                                              | What it does                                                                | Recommendation                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| [Suggested next message](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/composer.md)                                                                                                                    | Shows a likely next message that **Tab** accepts                            | **No.** Each suggestion uses your allowance, and Cubit's next step is already a button                                 |
| [Goals](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/composer.md)                                                                                                                                     | The agent continues until a stated goal is met                              | **Later.** A plan with checks is Cubit's version of a goal. Repeating until the checks pass could build on it          |
| [Review guides](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/source-control.md)                                                                                                                       | An agent orders a large change into a short tour                            | **Later.** It would help you before **Accept**, especially for more than ten files                                     |
| [Import of projects and chats](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/welcome-page.md)                                                                                                          | Finds folders and conversations of Claude Code and Codex on the first start | **Yes, already wanted** in [FLOW-01](journeys.md#flow-01-first-five-minutes). Import the last 30 days, as T3 Code does |
| [Costs and long history](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/usage.md)                                                                                                                       | Estimated costs, tokens and 90 days of history                              | **Later.** The Daily briefing shows trends first. Estimated costs confuse people who pay a fixed price                 |
| [Dictation](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/voice-input.md) and [reading aloud](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/composer.md) | Speak a message, listen to an answer                                        | **No.** Windows and macOS offer dictation in every text field                                                          |
| [Triage an issue](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/triage.md)                                                                                                                             | An agent reads the application's own logs and explains a problem            | **Later.** It could start from a problem report in [UI-06](tools.md#ui-06-export-evidence)                             |
| [Many code hosts, Linear and Jira](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/source-control.md)                                                                                                    | The same work with GitLab, Bitbucket, Azure DevOps and others               | **Later.** One further host or task service at a time, when users ask                                                  |
| [Workflows](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/workflows.md)                                                                                                                                | Programs that connect several agents, waits and approvals                   | **No.** Cubit has one clear path on purpose                                                                            |
| [Dragging files onto a thread](https://github.com/pingdotgg/t3code/blob/3633144be6d6d7f26581b35a65e9de26253f776e/docs/user/thread-sidebar.md)                                                                                                        | Drop a file on a row in the list to attach it there                         | **Yes, small.** It fits the drag gestures that Cubit already has                                                       |

**Your decision** — Approved as listed, with **Dragging files onto a thread** as a small addition.

## CMP-26 Only VS Code has it

| Feature                                                                                                                                                                    | What it does                                                                        | Recommendation                                                                                                                                                                         |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Workspace Trust](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/editing/workspaces/workspace-trust.md)                       | Asks whether you trust a folder before agents, terminals and scripts may run there  | **Yes, in a small form.** Ask once when you clone a repository of someone else: "Agents can run code from this repository." The agents' own hooks in such a folder could run otherwise |
| [Sandbox for commands](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/approvals.md)                                | Limits which files and addresses a command can reach, even after you allowed it     | **Later.** Codex brings its own. [CHAT-06f](execution.md#chat-06-choose-access) and [CHAT-06h](execution.md#chat-06-choose-access) say honestly where there is none                    |
| [Several sessions side by side](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/agents-window.md)                   | Watch parallel agents in a grid                                                     | **Already possible** with groups and windows in [NAV-11](navigation.md#nav-11-layout-and-locks). It is useful now that several Runs can work at once                                   |
| [Terminals return after a restart](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/terminal/advanced.md)                       | Shows the old output and starts the shell again                                     | **No change.** [TERM-01i](tools.md#term-01-open-a-shell) defers it, because output can contain passwords. **Open again** covers the rest                                               |
| [Accessible view and help](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/configure/accessibility/accessibility.md)           | Shows any content as plain text for screen readers, with help for the current place | **Later.** First test the announcements that are already decided                                                                                                                       |
| [Window always on top](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/configure/custom-layout.md)                             | Keeps a small window visible over other programs                                    | **Yes, small.** It suits a floating window that shows a working agent ([NAV-13](navigation.md#nav-13-floating-windows))                                                                |
| [Export and copy a whole conversation](https://github.com/microsoft/vscode-docs/blob/98fd20ed40dfda56a143a4f10fa7f244e70ad07a/docs/agents/run/sessions/session-history.md) | Saves all messages as a file                                                        | **Yes, small.** Offer **Copy as Markdown** in the Conversation menu                                                                                                                    |
| Extensions, debugging, language support                                                                                                                                    | Turns the application into a complete editor                                        | **No.** Cubit works beside your editor                                                                                                                                                 |

**Your decision** — Approved as listed, with the question before trusting a cloned repository, **Window always on top** and **Copy as Markdown** as small additions.

## What Cubit does itself

## CMP-27 Where Cubit already matches

These approved decisions follow one or both products. No choice is needed unless you see a mistake.

| Topic                                        | Same as | Where                                                                                          |
| -------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------- |
| Preview tabs, pinned tabs, groups and splits | VS Code | [NAV-09](navigation.md#nav-09-view-selection), [NAV-11](navigation.md#nav-11-layout-and-locks) |
| Shortcuts, Command Palette, own key bindings | VS Code | [NAV-16](navigation.md#nav-16-shortcut-conflicts)                                              |
| Windows return after a restart               | VS Code | [NAV-13r](navigation.md#nav-13-floating-windows)                                               |
| Send, steer and queue while an agent works   | Both    | [CHAT-08k](execution.md#chat-08-send-and-recover)                                              |
| Long pasted text becomes a file              | T3 Code | [CHAT-03j](execution.md#chat-03-compose)                                                       |
| **Allow all** for implementation by default  | T3 Code | [CHAT-06l](execution.md#chat-06-choose-access)                                                 |
| Worktree from the newest remote commit       | T3 Code | [RUN-04c](execution.md#run-04-workspace-and-dependencies)                                      |
| Comments on code collect in the draft        | T3 Code | [TOOL-07j](tools.md#tool-07-inspect-changes)                                                   |
| Settings apply at once                       | Both    | [SET-02b](settings.md#set-02-save-or-reset-a-preference)                                       |
| Default terminal shell                       | VS Code | [TERM-01e](tools.md#term-01-open-a-shell)                                                      |
| List of running local servers                | T3 Code | [TOOL-08e](tools.md#tool-08-embedded-browser)                                                  |
| `localhost` links open in the application    | VS Code | [TOOL-08f](tools.md#tool-08-embedded-browser)                                                  |
| Usage read without your hooks                | T3 Code | [USE-03h](settings.md#use-03-claude-limits)                                                    |

**Your decision** — Approved. No changes.

## CMP-28 Only Cubit has it

These are the reasons to choose Cubit. The question is not whether to copy something, but whether they are easy enough to use. In the pages I read, neither product describes a match.

| Feature                                                                                                                                                                                                  | Closest thing elsewhere                                                                                               | Keep it, and watch out for                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| From Idea to Specification to Tickets, with decisions and open questions ([IDEA-03](ideas.md#idea-03-discuss), [IDEA-08](ideas.md#idea-08-generate-or-write), [IDEA-11](ideas.md#idea-11-draft-tickets)) | A plan inside one chat                                                                                                | **Keep.** It is the largest part of Cubit and the most to learn. A new user should be able to ignore it completely and start with a Work Item |
| A board where agents and people share the same Work Items ([ITEM-04](projects.md#item-04-board-movement))                                                                                                | Lists of chats                                                                                                        | **Keep.** Both others organize conversations. Cubit organizes work, which is easier to understand after a week away                           |
| A Review by a separate agent with checks and a verdict ([RUN-08](execution.md#run-08-checks-and-verdict))                                                                                                | You can ask another agent for a review                                                                                | **Keep.** Show clearly that **No changes needed** is an opinion and not a proof                                                               |
| Your acceptance before Review and before merging ([RUN-07](execution.md#run-07-accept-and-review), [RUN-10](execution.md#run-10-finish))                                                                 | VS Code has **Keep** and **Undo**                                                                                     | **Keep**, but count the steps. With [CMP-02](#cmp-02-small-tasks-without-a-plan) a small task needs two decisions: accept and merge           |
| Numbered saved versions ([RUN-06n](execution.md#run-06-inspect-implementation))                                                                                                                          | Checkpoints                                                                                                           | **Keep.** They survive outside Cubit as normal commits                                                                                        |
| ClickUp with status, conflicts and evidence ([TASK-05](tasks.md#task-05-map-progress), [TASK-13](tasks.md#task-13-conflicts-and-pending-edits), [TASK-20](tasks.md#task-20-delivery-evidence))           | T3 Code edits issues in GitHub, Linear and Jira                                                                       | **Keep.** Neither guide mentions ClickUp. Comparing two edits of one task is more careful than what I found in T3 Code                        |
| Difficulty estimate with a suggested model strength ([RUN-02](execution.md#run-02-estimate))                                                                                                             | VS Code can choose a model automatically                                                                              | **Keep, but optional** ([CMP-02b](#cmp-02-recommendations-for-review)). It delays every start and only advises                                |
| Inbox for decisions from all Projects ([NAV-08](navigation.md#nav-08-inbox-and-account))                                                                                                                 | VS Code's optional Inbox mode for chats                                                                               | **Keep.** Improve it with [CMP-17](#cmp-17-work-through-inbox)                                                                                |
| Daily briefing ([FLOW-11](journeys.md#flow-11-start-the-day))                                                                                                                                            | A scheduled agent task that you set up yourself                                                                       | **Keep.** It mostly uses records that Cubit already has. Make sure it is never the first thing a new user sees while it is still empty        |
| Merge locally with the same checks as a pull request ([RUN-10a](execution.md#run-10-finish))                                                                                                             | You merge by hand                                                                                                     | **Keep.** It serves people without GitHub                                                                                                     |
| Git hooks are never skipped ([RUN-06q](execution.md#run-06-inspect-implementation))                                                                                                                      | VS Code's Agents window skips them for its commits. T3 Code asks before a push that runs hooks, below **Full access** | **Keep.** Teams rely on their hooks                                                                                                           |

**Your decision** — Approved. Keep all of them.

## Order of work

This order gives the most benefit early. It is a proposal, was not decided and creates no tickets.

1. **Small and useful at once:** notifications ([CMP-18](#cmp-18-notifications)), archive ([CMP-16](#cmp-16-put-finished-conversations-away)), quote and Arrow Up ([CMP-08](#cmp-08-quote-and-reuse-messages)), one rule for **Undo** ([CMP-19](#cmp-19-ask-first-or-offer-undo)), copied files ([CMP-15](#cmp-15-prepare-and-clean-up-worktrees)), pushing only after a click ([CMP-12](#cmp-12-save-and-push)).
2. **Changes how it feels to work:** no required plan ([CMP-02](#cmp-02-small-tasks-without-a-plan)), clear behavior at the Run limit ([CMP-01](#cmp-01-several-runs-at-once)), reminder instead of a limit ([CMP-04](#cmp-04-time-limit)), one file at a time ([CMP-13](#cmp-13-check-changes-file-by-file)), going back ([CMP-06](#cmp-06-go-back-to-an-earlier-message)).
3. **Larger additions:** side questions and forks ([CMP-07](#cmp-07-ask-on-the-side)), repairing pull requests ([CMP-14](#cmp-14-repair-a-pull-request)), light mode ([CMP-22](#cmp-22-light-mode-and-contrast)), agents that use the browser ([CMP-20](#cmp-20-built-in-browser)).

**Still to verify** — Whether every provider can continue after a restart, start from a copied history and shorten its history. Whether each gives a reset time that Cubit can trust. How much an additional Run slows down an ordinary computer. How T3 Code and VS Code feel in daily use, because this comparison is based on their guides and source.
