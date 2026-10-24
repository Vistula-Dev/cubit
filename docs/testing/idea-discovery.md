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
pnpm exec jest --runInBand tests/ideas.jest.ts
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm exec playwright test --grep "Idea discovery|Idea specification|Idea Project removal|Idea sidebar"
```

`tests/ideas.jest.ts` exercises public commands and persistence: repository-free creation/restoration, main-derived directories, forced read-only policy, declined external input, directory-bound session replacement with source context, evidence validation, explicit decision adoption, archive retention, derived-item association locks, immutable reviewed revisions, stale edits/reviews, blocking questions, and generated draft validation (source references, requirement identities, chronological corrections, stale input rejection, and no implicit saving or approval).

The Electron journey uses real preload/IPC and UI controls. It creates an Idea personally, discusses it, attaches a temporary Git-backed Project, creates a focused Conversation, proposes/adopts a source-linked finding, answers a blocking question, reviews the current revision, creates a subsequent draft, archives/reopens, verifies saved specifications remain readable while archived, and restarts Electron to verify the retained tab and historical review. It also attempts stale review through the public API. The generation journey drafts directly from chat without manually saving findings, edits and discards a draft, preserves requirement identities on regeneration, and checks pending close/transfer guards.

Additional Electron regressions verify that requirement-only and evidence-only changes activate the unsaved-change guard and disable review; floating-window transfer is blocked until the specification is saved/discarded; another view's revision preserves local edits and rejects stale saving; and rejected Project deletion never discards child Runs.

## Recorded verification — 24 October 2026

- `pnpm typecheck`, `pnpm lint`, explicit Prettier, and production build passed.
- `pnpm test`: 123 Node tests passed, one skipped; 94 Jest tests passed.
- All five Idea Electron journeys passed, including draft safety, archived specification access, no-cascade deletion, and sidebar ownership across inner splits, and discussion-to-draft generation without saved findings. The existing split/join, Conversation keyboard/composer, contextual sidebar, and floating-window journeys also passed after the layout redesign.
- The complete Electron suite run passed 75 of its then-76 tests. The GitHub automatic-publication preference test timed out on a modal overlay intercepting its reopen click; the isolated rerun passed. The final two additional Idea regressions and the existing Project editor test were checked separately after review fixes.
- Standards and specification reviews have no remaining blocking findings. Real-provider behavior was not exercised; runtime checks use the fake provider.

## Manual journey

1. Open **Ideas** from the navigation bar. Enter a title and objective, leave Project empty, and create the Idea. Discussion should fill the center; the existing right sidebar should show **Idea** and **Decisions** tabs. There should be no persistent title/objective editor, research-topic field, or empty worktree/branch selectors. Project Ideas use the same creation form with an existing Project selected.
2. Select a Model Target and send a message. The composer labels discovery **Read-only**, without a permission picker or Planning badge. Ask for a file write or publication: the runtime must remain read-only and reject requests for extra authority. No Work Item or Run should appear.
3. Create an existing Git-backed Project through the normal Project controls. Return to the Idea and choose **Attach Project** in its right sidebar to open the Project-context dialog. Selecting the already-attached Project must disable attachment. After changing Project, the next Turn should use that repository and retain personal discussion. Attaching while an Idea Turn is active must fail with a request to stop it first.
4. Optionally use **Research chats → Start research chat** to discuss an alternative separately. Saving findings is optional for specification generation. Click **Save finding** beneath a completed agent reply; its source should already be selected. Enter a concise finding and save. The right sidebar should select **Decisions**, showing the finding for explicit adoption or rejection. A contradictory finding should remain unresolved. Click a saved source to select its Conversation and inspect the exact source message. **Add finding manually** remains available for choosing other messages.
5. Under the sidebar's **Idea → Open questions**, choose **Add question** and mark it as blocking. Choose **Draft specification** to open the full editor in the center. With completed discussion, the app should automatically draft the problem, intended behavior, requirements, acceptance criteria, constraints, non-goals, and evidence from the main and research chats using the current chat’s Model Target. Check and edit the generated text, then save revision 1. No revision or review should be saved by generation alone. Review must be disabled while the blocking question is unanswered.
6. Expand the question in the right sidebar and answer it as a human. Save a new specification revision to capture the answer, then review that exact revision. Expand **Compare saved revisions** to inspect earlier/later revisions. Decisions and requirements should link back to their evidence.
7. Edit the specification and save. **Discard edits** must restore the saved text, requirement list, and evidence selections. **Draft from discussion** regenerates only after pending edits are saved or discarded. It becomes a new draft; the previous reviewed revision retains its content and review timestamp. Existing requirement identities stay stable. Review is disabled while the editor contains unsaved changes.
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

## Public contract for follow-on work

`window.api.ideas.request` accepts validated commands defined in `src/shared/ideas.ts`; `onChanged` provides current Idea projections across windows. `state` includes archived Ideas and all specification revisions. An Idea's ordered `conversationIds` owns its Conversations; the first is main discovery. Idea Conversations keep `projectId: null`; their effective repository comes from the owning Idea in main. Project attachment always clears provider sessions while retaining durable history.

`draft` requires the exact `baseRevisionId` (or null initially); `review` requires the exact current `revisionId`. Both are checked inside the serialized persistence mutation. Reviewed content, decision snapshots, and question snapshots remain historical. Work Items may identify frozen inputs through `sourceSpecification: { ideaId, revisionId }`; association changes are rejected while such derived Work Items exist. This task does not generate those Work Items.
