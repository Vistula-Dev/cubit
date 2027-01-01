# Idea discovery testing guide

Task: [Build the Idea discovery workspace](https://app.clickup.com/t/2694726/869fmb3nf).

## Setup

Use the installed dependencies (`pnpm`). No new package is required.

Application persistence changes from schema **3.0 to 4.0**. Existing 3.0 documents are rejected and preserved; there is no migration or automatic reset. Use a separate data directory for this branch:

```powershell
pnpm build
pnpm exec electron out/main/index.js --user-data-dir="$env:TEMP\cubit-idea-manual"
```

Configure an available Codex Model Target through Settings to exercise live discussion. Automated tests use a fake provider and temporary directories and do not require a real model or publish anything.

## Automated checks

```powershell
pnpm exec jest --runInBand tests/main/ideas/ideas.jest.ts
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm exec playwright test --grep "Idea results follow|Ideas live|Idea discussion|Idea discovery|Idea specification|Idea Project removal|Idea sidebar"
pnpm exec playwright test --grep "an unedited Idea proposal"
pnpm exec playwright test --grep "specification saves require changes|Idea specification protects structural"
```

`tests/main/ideas/ideas.jest.ts` exercises public commands and persistence: repository-free creation/restoration, main-derived directories, forced read-only policy, declined external input, directory-bound session replacement with source context, evidence validation, explicit decision adoption, archive retention, derived-item association locks, immutable reviewed revisions, stale edits/reviews, blocking questions, and generated draft validation (source references, requirement identities, chronological corrections, stale input rejection, and no implicit saving or approval).

The Electron journey uses real preload/IPC and UI controls. It creates an Idea personally, discusses it, attaches a temporary Git-backed Project, creates a focused Conversation, proposes/adopts a source-linked finding, answers a blocking question, reviews the current revision, creates a subsequent draft, archives/reopens, verifies saved specifications remain readable while archived, and restarts Electron to verify the retained tab and historical review. It also attempts stale review through the public API. The generation journey drafts directly from chat without manually saving findings, edits and discards a draft, preserves requirement identities on regeneration, and checks pending close/transfer guards.

Additional Electron regressions verify that requirement-only and evidence-only changes activate the unsaved-change guard and disable review; floating-window transfer is blocked until the specification is saved/discarded; another view's revision preserves local edits and rejects stale saving; and rejected Project deletion never discards child Runs.

To verify discussion updates, discuss possible primary colors, open the generated proposal, return to chat, and say "I choose indigo." After the reply completes, reopen the specification: an untouched unsaved proposal must refresh to include that choice without saving a finding. Make a manual edit, send another choice in chat, and reopen: the edit must remain, with a notice that newer discussion is available. Discarding those edits lets the proposal refresh. Saved revisions remain unchanged.

## Recorded verification — 24 October 2026

- `pnpm typecheck`, `pnpm lint`, explicit Prettier, and production build passed.
- `pnpm test`: 126 Node tests passed, one skipped; 97 Jest tests passed.
- All seven Idea Electron journeys passed, including draft safety, archived specification access, no-cascade deletion, and sidebar ownership across inner splits, and discussion-to-draft generation without saved findings, and automatic discussion capture without retyping. The existing split/join, Conversation keyboard/composer, contextual sidebar, and floating-window journeys also passed after the layout redesign.
- The complete Electron suite run passed 75 of its then-76 tests. The GitHub automatic-publication preference test timed out on a modal overlay intercepting its reopen click; the isolated rerun passed. The final two additional Idea regressions and the existing Project editor test were checked separately after review fixes.
- Standards and specification reviews have no remaining blocking findings. Real-provider behavior was not exercised; runtime checks use the fake provider.

## Discussion refresh regression — 25 October 2026

The stale-proposal regression reproduced the old color-comparison document after a new human indigo choice. The fix refreshes untouched unsaved proposals, including proposals based on saved revisions, while preserving manual edits and historical revisions. Failed refreshes retain the previous proposal and keep review disabled.

Verification: explicit Prettier, targeted ESLint, typechecking, production build, the full unit suite (126 Node tests passed, one skipped; 97 Jest tests passed), and the specification refresh, document/review, and draft-preservation Electron journeys passed. Live-model drafting quality was not checked.

## Manual journey

Unchanged saves: after saving or reviewing a revision, **Save draft** must be disabled. Edit a field to enable it, then restore the original value to disable it again. Adding/removing requirements and changing evidence must also update the save and review guards. Changing a question answer or included decision counts as a new snapshot even when prose is unchanged. The main process rejects identical saves without creating a revision or changing the previous review.

1. Open **Ideas** from the navigation bar. Describe the objective once, optionally enter a title (otherwise it is derived from the objective), leave Project empty, and create the Idea. Discussion should fill the center; the existing right sidebar should show **Idea** and **Decisions** tabs. There should be no persistent title/objective editor, research-topic field, or empty worktree/branch selectors. Project Ideas use the same creation form with an existing Project selected.
2. Select a Model Target and send a message. The composer labels discovery **Read-only**, without a permission picker or Planning badge. Ask for a file write or publication: the runtime must remain read-only and reject requests for extra authority. No Work Item or Run should appear.
3. Create an existing Git-backed Project through the normal Project controls. Return to the Idea and choose **Attach Project** in its right sidebar to open the Project-context dialog. Selecting the already-attached Project must disable attachment. After changing Project, the next Turn should use that repository and retain personal discussion. Attaching while an Idea Turn is active must fail with a request to stop it first.
4. After a completed reply, the sidebar automatically extracts findings, unresolved questions, and answers already supplied by the human. In **Decisions**, choose **Keep finding**, then **Adopt decision** only if agreed. Under **Idea**, choose **Track question** or expand a tracked question and **Confirm answer** when offered. No typed summary/question/answer is required for content already in chat. Suggestions alone must not mutate saved data. **Refresh from discussion** retries extraction. Optionally use **Research chats → Start research chat** to discuss an alternative separately; there is no required topic-name form. Its title comes from the first message. Saving findings is optional for specification generation. Click **Save finding** beneath a completed agent reply; its source should already be selected. The reply text must already be filled; optionally edit it, then save. The right sidebar should select **Decisions**, showing the finding for explicit adoption or rejection. A contradictory finding should remain unresolved. Click a saved source to select its Conversation and inspect the exact source message. **Save a reply** remains available for keeping a captured reply.
5. Under the sidebar's **Idea → Open questions**, choose **Add question** and mark it as blocking. Use the compact **Draft specification** action above the chat composer, or open it from the sidebar. It opens a readable document in the center with a **Proposal · unsaved** badge. Fields are hidden until the **Structured** view is selected. With completed discussion, the app should automatically draft the problem, intended behavior, requirements, acceptance criteria, constraints, non-goals, and evidence from the main and research chats using the current chat’s Model Target. Read the generated text, optionally switch to **Structured** and back to **Document**, then **Save draft** to create revision 1. No revision or review should be saved by generation alone. Review must be disabled while the blocking question is unanswered.
6. Answer the question in chat; when extraction offers that answer, expand the question and choose **Confirm answer**. A genuinely new answer may alternatively be entered under **Write or edit an answer**. Save a new specification revision to capture the answer, then review that exact revision. Expand **Compare saved revisions** to inspect earlier/later revisions. Decisions and requirements should link back to their evidence.
7. Choose **Structured**, make an optional correction, then **Document** or **Save draft**. Switching views never validates or saves. Clear a required field and save: the message must name every missing field, each entry must focus its field, and no revision may be created. **Specification actions → Discard edits** must restore the saved text, requirement list, and evidence selections. **Specification actions → Draft from discussion** regenerates only after pending edits are saved or discarded. It becomes a new draft; the previous reviewed revision retains its content and review timestamp. Existing requirement identities stay stable. Review is disabled while the editor contains unsaved changes.
8. Open a second view of the Idea and save another revision there while the first view has unsaved edits. The first view must retain its draft and report the changed saved revision. A stale save must fail. Use **Discard draft and reload current revision** only when ready to discard those edits.
9. Use **Idea actions → Archive Idea**. The default Ideas list hides it. Enable **Show archived Ideas**, open it, then use **Idea actions → Reopen Idea**. Discussion, findings, questions, and revisions must remain intact. Restart the app and verify the Idea tab and focused discussion restore.
10. Attempt to delete its referenced Project. Deletion must fail with an actionable retention message. Existing direct Project and Work Item Conversations should still work normally.

Ticket/skill generation, multi-Project ownership, cloud collaboration, and destructive Idea deletion belong outside this task. Specification review never starts implementation or publication.

## Chat-first layout regression checks

- While **Drafting from discussion…** is visible, closing or joining the editor must invoke the unsaved-change guard; floating transfer must be blocked. Other chats must keep running. Generation failure should show an actionable error without changing the saved specification.
- Add an older proposal in a research chat, then a later correction in the main chat. Regeneration should receive timestamped evidence in chronological order, including that latest correction.
- **Back to discussion** restores the chat without discarding the specification editor's pending changes. Returning to the editor must preserve them.
- Leave an unsaved answer expanded in the Idea sidebar, navigate to another workspace tab, then return. Its input and disclosure must remain intact. Non-Idea tabs must receive their own sidebar context.
- Split an Idea with **Split Editor in Group**. Focus each editor and open its specification from the sidebar: the action must affect that editor only. Join the inner editor and verify the surviving editor still has its Idea sidebar.
- **Idea overview** restores the Idea sidebar if its supporting tab or the entire right panel was closed.
- A completed reply's **Save finding** action should preselect exactly that reply as evidence, then select the Decisions sidebar after saving.
- Inspect `output/playwright/idea-chat-first.png`, generated by the complete Idea Electron journey, for the default discussion-first layout. Resize the sidebar and verify existing overflow controls still work.

## Discussion handoffs without rewriting

- Create an Idea using only its objective. Its title must be derived automatically.
- Complete a discussion and keep a suggested finding, track a suggested question, then answer it in chat and confirm the extracted answer. Do not fill the finding/question/answer forms. Confirming must reject agent-authored evidence and must not overwrite an already saved human answer.
- Choose **Research this question** on a tracked question. A research chat must open and send the existing question using the current Model Target. Its context must include prior main/research discussion, adopted decisions, and tracked questions. Return to the main chat; research history should be supplied automatically.
- Open **Edit Idea → Use discussion summary**. Title and objective should fill from the extracted summary before explicit saving. Optional edits remain possible.
- Clicking **Save finding** beneath a reply captures its full text and exact source. A blank summary is never required. Manual question/answer editing remains an optional way to contribute new information.
- Extraction is a bounded read-only model call after completed Idea Turns. Its suggestions are temporary until confirmed; generation or extraction never approves decisions or reviews specifications.
- Findings and specifications retain durable evidence. Question/answer suggestion source links are shown before confirmation; the existing question record stores the question/answer text, not durable question/answer citations.

## Discussion context

- Propose something in the main discussion, then choose **Independent assessment** in the menu of discussions. The agent must not know the proposal, its findings, questions, or decisions.
- Beside the name of every discussion, **Change context** switches between **Shared Idea context**, **Decisions only**, and **Independent assessment**, and selects the attached Project and, for **Decisions only**, the tracked questions.
- In a discussion with messages, a narrower context asks before it starts a new provider session. Earlier messages reach that session only if selected. A wider context changes without a question.

## Left sidebar navigation

- **Ideas** is a labelled section below Projects and above the footer controls. Its heading opens the full Ideas list; **+ / New Idea** opens the creation form there.
- **Recent Ideas** sorts by the latest Idea edit or activity in any of its chats. Each row shows its Project or **Personal**.
- **Ideas by project** shows **Personal** first for Ideas with no attached Project, then nonempty Project groups alphabetically. Ideas within each group remain ordered by recent activity. Group collapse and selected mode survive reload.
- Attaching a Personal Idea to a Project moves the same Idea into that group. It must appear exactly once. Archived Ideas remain available in the full Ideas list with **Show archived Ideas**, rather than cluttering navigation.
- Verify active selection, Enter/double-click permanent opening, temporary click navigation, and dragging Idea rows into the editor. At the left sidebar’s minimum width, both view controls and **New Idea** must remain inside the sidebar.
- `tests/renderer/sidebarIdeaGroups.test.ts` covers activity ordering, grouping, archive filtering, orphan visibility, and attachment movement. The Electron navigation journey also checks bottom placement, live chat recency, persisted mode/collapse, and minimum-width controls. Inspect `output/playwright/idea-left-navigation.png` for Personal/Project grouping.

## Planning-style artifact presentation

This presentation follows Igor’s conversational Planning/Implementation UI in `ImplementationPlans.tsx`, `ImplementationActions.tsx`, and `ConversationActionGroup.tsx` (commits `6a4004c`, `ee48c99`, and `d942787`). The existing action-group component and Markdown renderer are reused.

- Chat remains the default. Its compact result bar offers **Draft specification**, then **Open specification / Review specification** for a saved draft.
- The specification opens as a readable document with a Proposal, Draft revision, or Reviewed revision badge. Optional corrections live in the **Structured** view; **Document** returns to the document while preserving pending and unfinished edits. Source messages and revision comparison are disclosed on demand.
- Saving creates a draft and returns to the document. **Mark reviewed** approves only the saved revision currently shown. If another view saves a newer revision, review must stay disabled until the user loads that revision; even a previously clean reader must not approve unseen content.
- Sidebar suggestions explicitly distinguish suggested findings/questions from retained records. The sidebar summarizes saved specification state and supporting context rather than showing the entire editor.
- The new Electron document journey verifies default hidden fields, preview/save/review, status refresh after approval, and unseen-revision protection. The existing generation, dirty/stale draft, archive/restart, and inner-split journeys passed alongside the native Planning journey. Inspect `output/playwright/idea-chat-plan-pattern.png`, `idea-specification-document.png`, and `planning-proposal.png`.

## Public contract for follow-on work

`window.api.ideas.request` accepts validated commands defined in `src/shared/ideas/ideas.ts`; `onChanged` provides current Idea projections across windows. `state` includes archived Ideas and all specification revisions. An Idea's ordered `conversationIds` owns its Conversations; the first is main discovery. Idea Conversations keep `projectId: null`; their effective repository comes from the owning Idea in main. Project attachment always clears provider sessions while retaining durable history.

`draft` requires the exact `baseRevisionId` (or null initially); `review` requires the exact current `revisionId`. Both are checked inside the serialized persistence mutation. Reviewed content, decision snapshots, and question snapshots remain historical. Work Items may identify frozen inputs through `sourceSpecification: { ideaId, revisionId }`; association changes are rejected while such derived Work Items exist. This task does not generate those Work Items.
