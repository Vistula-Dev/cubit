# Conversation, planning, implementation and Review

[Flow map](README.md) · [conversations](evidence/conversations.md) · [modelTargets](evidence/modelTargets.md) · [richTextEditor](evidence/richTextEditor.md) · [common](evidence/common.md)

Follow [the Conversation view](../../src/renderer/src/views/ConversationView.tsx), [composer](../../src/renderer/src/components/conversations/composer/ConversationComposer.tsx), [Run contract](../../src/shared/workItems/runs.ts) and [workflow rules](../../CONTEXT.md). The rules describe intended guarantees. Verify runtime enforcement separately for each harness.

### Automatic compaction across workflows

**Today** — Project chats, Idea discussions and the three Run stages send Turns through [RuntimeConversation](../../src/main/conversations/RuntimeConversation.ts). A long session can exhaust its working context. A lost session can also leave the next Turn with only the tail of the transcript. The 100,000-byte Specification gate is specific to Ideas.

**Shared decision** — Apply [IDEA-04](ideas.md#idea-04-evidence-budget) automatically by default. Prefer native compaction and recover from authoritative Cubit records if needed. Keep the same workflow and permissions. If an operation might already have run, reconcile its outcome before continuing. Stop, timeouts, concurrency limits and approval gates still apply. [Backend work #142](https://github.com/Vistula-Dev/cubit/issues/142) precedes the controls and notifications.

| Where                                                                              | Example to verify after compaction or session loss                                                                                                                                                      |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Project Conversation                                                               | The user says “inspect only” early on. Preserve the target, access restrictions, pending permission requests and draft. A new session cannot grant write access.                                        |
| Idea discussion                                                                    | A later correction supersedes the first proposal. Retain the correction, unresolved questions and source links even if the original Turn is outside the active window.                                  |
| [Planning](../../src/main/conversations/workflows/PlanningWorkflow.ts)             | The user rejects a schema change in iteration two. Restore the current plan, pinned skills and feedback. Keep planning read-only and wait for explicit acceptance.                                      |
| [Implementation](../../src/main/conversations/workflows/ImplementationWorkflow.ts) | An edit lands just before the session disappears. Inspect the same Run, worktree, branch and actual diff against the accepted plan before resuming. Never repeat the edit blindly.                      |
| [Review](../../src/main/conversations/workflows/ReviewWorkflow.ts)                 | Restore access to the scoped context file, standards, reviewed changes, checks and unresolved findings. A missing result stays unknown. A summary cannot establish a passing check or approval.         |
| Fresh requests                                                                     | An oversized first request has no earlier Turns to compact. Check the input budget first, then retrieve or stage evidence where supported. Explain any remaining limit without dropping required input. |

## CHAT-01 Start in context

**Today** — File → New Conversation requires a focused Project. It opens a permanent view with no Conversation ID yet. A stage link opens an existing Work Item Conversation. The header uses a stage badge and, when bound, a link to the Work Item. Idea discussion has a different header. [Trace](evidence/conversations.md#conversationheadertsx)

**Possible problem** — A stage-like badge can imply that an ordinary Project exchange has a Work Item, isolated workspace or approval gates.

**Option** — Name the mode Project, Idea or Work Item and show its working directory and write scope before the first send.

**Your decision** —

## CHAT-02 Select a target

**Today** — Mounting the Conversation provider hook requests refresh for every provider. The model picker uses available runtime targets and efforts. Missing choices can block sending. Active work constrains selection and Review locks its target. Existing selections can outlive changed defaults. [Trace](evidence/shell.md#conversationviewtsx)

**Possible problem** — An unrelated provider check can add noise. The same model name under different harnesses can mean different capabilities.

**Option** — Show runtime, model and effort together, load the selected provider first and offer a direct reconnect link. Explain whether changing a target will start another Run.

**Your decision** —

## CHAT-03 Compose

**Today** — Rich controls toggle heading, bold, italic, strike, inline code, lists, quote, code block and where enabled a rule. Hover exposes tooltips and shortcuts. Copy as Markdown uses the serialized content. Recognized pasted Markdown converts after the converter loads. File paste follows a separate path. [Trace](evidence/richTextEditor.md#editorcontrolstsx)

**Possible problem** — The same paste can appear differently during startup. Formatted lists can hide what will reach the agent.

**Option** — Offer a raw Markdown preview and Paste as plain text. Test fenced code, tables, links and pasting immediately after opening.

**Your decision** —

**Related decision** — Restore unsent text, files, mentions and model choices. Mark the Conversation as Draft and warn if persistence fails. See [NAV-14](navigation.md#nav-14-leaving-a-draft).

## CHAT-04 Mention skills

**Today** — At a word boundary type $, / or /skill: outside code with a collapsed selection. Search matches name, description, scope or path and favors name prefixes. Click or use arrows and Enter or Tab to insert. Escape dismisses. Hover reveals a path. Catalog failure offers retry. [Trace](evidence/richTextEditor.md#skillmenutsx)

**Possible problem** — A slash in a path can invoke the picker. Enter also sends messages.

**Option** — Show the source and selected action beside the highlighted entry. Test no match, an open menu, Escape and a second Enter without accidental sending.

**Your decision** —

## CHAT-05 Attach

**Today** — Use the file picker, drop overlay or paste route. Reading, ready and failed entries have different actions. Preview ready files, retry failures or remove queued items. Pending reads inhibit send. The [policy](../../src/shared/attachmentPolicy.ts) caps at eight, 10 MiB per image and 50 MiB per file, with tighter runtime capabilities possible. [Trace](../../src/renderer/src/components/conversations/composer/AttachmentQueue.ts)

**Possible problem** — Changing models after attaching files may invalidate the request. A file-only send supplies an implicit instruction.

**Option** — Show effective types, count and remaining bytes before picking. Revalidate on target changes and preview “Please inspect the attached files.” for attachment-only sends.

**Your decision** —

## CHAT-06 Choose access

**Today** — Advisory discussion is Restricted. The composer falls back to Restricted without a Run and Allow all with one. Available choices include Always ask, Allow safe and Allow all. The selector offers Restricted in Planning. Some runtimes show a best-effort command warning on hover or focus. Idea and Planning work is subject to read-only rules. [Trace](evidence/conversations.md#permissionselecttsx)

**Possible problem** — A permission label alone does not explain the stage restriction or a harness that cannot reliably pause. A new Run can start with wider authority than expected.

**Option** — Display the effective directory, allowed writes and approval behavior before starting and sending. Put any enforcement limitation next to the confirmation, including the first Turn.

**Your decision** —

## CHAT-07 Choose branch

**Today** — Idle Project context loads Git information. Writable messages default to the primary branch, others to the current branch. Branch selection is disabled while active and refreshed after a Turn. Sending to a known unowned writable branch asks for confirmation. Cancel leaves the draft. [Trace](evidence/conversations.md#worktreebartsx)

**Possible problem** — The next message may target a different branch than the last. Switching can affect the working checkout.

**Option** — Show previous → proposed branch and path before send. Explain whose checkout changes and keep cancellation side-effect free.

**Your decision** —

## CHAT-08 Send and recover

**Today** — Enter sends outside composition and modifier exceptions. Shift+Enter continues a list or leaves an empty list and otherwise permits a line break. Send serializes Markdown, rejects empty requests, guards double submission, takes the draft and restores it before newer text on a reported failure. Send and stage errors appear below the composer while a failed Turn carries its own error. During active work the button becomes Stop. [Trace](../../src/renderer/src/components/conversations/composer/useMessageSending.ts)

**Possible problem** — A missing acknowledgement can make users resend. Enter in a multiline prompt is easy to hit accidentally.

**Option** — Offer a configurable send key. Distinguish submitting, accepted, streaming and failed. Keep retry bound to the original request and files.

**Related decision** — Share the existing Conversation’s prompt, files and skill mentions across views. Submit or restore the shared draft once. Keep unrelated new Conversations independent. See [NAV-12](navigation.md#nav-12-two-views-of-one-record).

**Your decision** —

## CHAT-09 Read output

**Today** — Turns show streamed text and activity. Copy user or assistant content as Markdown. Citations link to sources. Idea messages can be saved as findings. Scroll to latest returns to the tail and source navigation can target a specific message. [Trace](evidence/conversations.md#turnviewtsx)

**Possible problem** — Autofollow can compete with reading an earlier command or following a citation.

**Option** — Pause following while reading history, count new messages and provide Back to source position. Signal copy success or failure.

**Approved for global Search** — From Search, open the matching message, highlight it and support previous and next matches. [NAV-07j](navigation.md#nav-07j-jump-to-the-match)

**Your decision** —

## CHAT-10 Permission pause

**Today** — Expand an activity summary to read details. A pending permission opens expanded and offers Allow once, Allow for Run when eligible, or Deny. The Conversation waits. The sidebar can mark attention. Resuming the same work differs from accepting a stage or approving publication. [Trace](evidence/conversations.md#conversationactivitytimelinetsx)

**Possible problem** — A broad approval may be mistaken for permission for just the shown command.

**Option** — Show the actual operation, directory, scope and expiration. Make the narrow option primary and record the answer visibly in the activity.

**Related Inbox decision** — Answer a permission request from [Inbox](navigation.md#nav-08-inbox-and-account) or its exact Conversation location. Both views reflect the same resolution.

**Your decision** —

## CHAT-11 Stop, retry and quit

**Today** — Stop interrupts a Turn and can leave a Run paused. Closing its tab leaves execution alive. The lifecycle contract distinguishes blocked, awaiting input, stopped, failed and accepted. Quit during active work requires a decision. A restart during execution can fail the Run. [Trace](evidence/conversations.md#conversationstageactionstsx)

**Possible problem** — A stopped stream can look like rolled-back filesystem changes. A closed tab can hide live work.

**Option** — Keep a window-level running indicator with Return, Stop and Inspect changes. Explain retained partial output at quit and after recovery.

**Your decision** —

## RUN-01 Start planning

**Today** — On an assisted draft, Start planning first saves details. Choose separate estimation and planning targets. Confirming sends both and opens the returned Conversation. Cancel leaves the item. Missing models or errors prevent progress. [Trace](evidence/conversations.md#startplanningmodaltsx)

**Possible problem** — Two similar selectors obscure the separate requests and why planning has not yet started.

**Option** — Preview the sequence, chosen defaults, repository readiness and likely account use. Focus the first unresolved prerequisite.

**Your decision** —

## RUN-02 Estimate

**Today** — While estimation is pending the Conversation is busy. Results expose difficulty, model category, reasoning effort and uncertainty. Failures are retained and retry is available. The recommendation informs human selection. [Trace](evidence/conversations.md#planningestimatetsx)

**Possible problem** — A recommendation can look like an automatic model change or a precise cost estimate.

**Option** — Compare recommended and selected targets. Explain evidence and uncertainty. Retry only estimation and keep the original objective visible.

**Your decision** —

## RUN-03 Plan iterations

**Today** — Read planning output, continue discussion and inspect the current proposal or a dated version in the plan viewer. On first acceptance Cubit requests an implementation target in a confirmation. With an existing idle Implementation Conversation the revised plan can go directly to that Conversation using the existing target. An active implementation blocks acceptance. Busy work blocks acceptance. [Trace](evidence/conversations.md#implementationplanstsx)

**Possible problem** — Accept can mean save this plan or launch execution. Viewing history increases the risk of accepting the wrong proposal.

**Option** — Put version, model, base branch and the next write action on one confirmation. Keep historical versions clearly identified.

**Your decision** —

## RUN-04 Workspace and dependencies

**Today** — Implementation needs an eligible committed base and required code dependencies. The Project checkout’s branch is used and a behind-only tracking branch can fast-forward before workspace creation. The Work Item has its own branch and worktree. Automatic branch publication is a separate setting, enabled by default. [Trace](../../src/main/workItems/WorkItemWorkspaces.ts)

**Possible problem** — Starting can affect the primary checkout and publish a branch before a user visits GitHub controls.

**Option** — Preflight dirty, unborn, behind and divergent cases. Show exact base commit, incoming updates, blockers and intended remote write before confirmation. Link to [publication decisions](github.md).

**Your decision** —

## RUN-05 Capacity and duration

**Today** — The domain contract allows one active governed Run across Projects. Execution limits default to 90 wall-clock minutes. Continuation and blocker resolution can stay in a Run. Changing profile or base requires a new attempt. [Trace](../../src/main/AgentRunSlot.ts)

**Possible problem** — A disabled action in another Project can look like a local issue. A paused or retried attempt may have less time than expected.

**Option** — Show the consuming Work Item, elapsed budget and whether retry resumes or starts anew. Link to the occupying Run without silently cancelling it.

**Your decision** —

## RUN-06 Inspect implementation

**Today** — Implementation status checks for workspace changes. Change counts lead to a diff request. Acceptance is disabled while active, busy or without changes. Retry can resume implementation. Side context includes Run status, access, repository, branch and model. [Trace](evidence/conversations.md#implementationactionstsx)

**Possible problem** — No changes, unavailable diff and stale status can all leave acceptance unusable.

**Option** — Give distinct explanations and a refresh action. Show untracked, staged and unstaged scope alongside the exact files being accepted.

**Your decision** —

## RUN-07 Accept and review

**Today** — First acceptance opens Start review. If Review already exists the action proceeds directly using that context. Confirm the Review model and Accept and review. Cubit commits accepted implementation changes and begins checks and Review. Subsequent acceptance reuses the Review Conversation and target. [Trace](evidence/conversations.md#startreviewmodaltsx)

**Possible problem** — “Review” can sound like opening a read-only screen. It triggers local Git and agent activity.

**Option** — Preview commit scope, intended message, check commands and reviewer. On partial failure show whether the commit already exists and what retry repeats.

**Your decision** —

## RUN-08 Checks and verdict

**Today** — Review displays check progress from timeline events. Automated checks precede agent assessment against standards and requirements. Retry Review and post-review changes are separate options. Review can produce actionable findings. [Trace](../../src/renderer/src/components/conversations/stages/ReviewChecks.tsx)

**Possible problem** — A successful check, completed Turn and successful verdict are distinct conditions with similar completion signals.

**Option** — Separate check results, verdict and human decision. Link failed output and unresolved findings to the affected files and expose rerun scope.

**Related Inbox decision** — Surface failures and actionable findings in [Inbox](navigation.md#nav-08-inbox-and-account) with links to the affected check or Review.

**Your decision** —

## RUN-09 Return to implementation

**Today** — Generate an implementation change prompt from findings, edit it and send it back to the existing Implementation Conversation. Generating alone starts no changes. Empty text and busy state disable send. Reacceptance reruns checks and reassessment. [Trace](evidence/conversations.md#reviewchangesmodaltsx)

**Possible problem** — Users can leave the modal thinking changes are underway or miss where the agent resumed.

**Option** — Name the destination in the send button and switch to that Conversation after acknowledgement. Carry unresolved finding links through the next review.

**Your decision** —

## RUN-10 Finish

**Today** — Remote discovery determines the finish action. A completed latest Turn is required. With a GitHub remote, Open PR details finalizes Review and opens supporting PR content. Otherwise Accept and merge locally integrates the verified commit into the clean source branch. A remote lookup error is distinct from no remote. [Trace](evidence/conversations.md#reviewactionstsx)

**Possible problem** — “Open” can conceal finalization. A local merge and opening a PR have very different consequences.

**Option** — Use separate explicit summaries for local merge and remote preparation. Show the exact destination and recovery route for dirty checkout, changed head, missing binding and lookup failure.

**Your decision** —
