# From a rough Idea to accepted work

[Flow map](README.md) · [ideas](evidence/ideas.md) · [clickup](evidence/clickup.md) · [conversations](evidence/conversations.md)

Start in [Ideas](../../src/renderer/src/views/IdeasView.tsx), continue in [discovery](../../src/renderer/src/views/IdeaView.tsx), then [break down the Specification](../../src/renderer/src/components/ideas/IdeaBreakdown.tsx). Test with a personal Idea and a Project Idea separately.

## IDEA-01 Capture

**Today** — File → New Idea and Go → Ideas both open the Ideas surface. The sidebar also offers New Idea, recent or grouped lists and expandable groups. Enter a required objective (up to 100,000 characters), optionally provide a title (up to 200 characters) and choose a Project. Omitted titles derive from the description. Editing later requires a title. Existing Ideas open from their rows. Archived Ideas have a separate chooser. [Trace](evidence/ideas.md#ideaformtsx)

**Current save behavior** — A missing title uses the objective with whitespace collapsed. Above 80 characters, Cubit takes the first 77 and adds an ellipsis. Saving creates the Idea and its initial discussion, then opens the Idea. The form resets on success. A general error appears below the list. [Creation](../../src/main/ideas/IdeaService.ts) · [Library](../../src/renderer/src/views/IdeasView.tsx)

**Possible problem** — Someone capturing a thought during a Payments review can land halfway down an existing list. Saving then takes them away from Payments. A long opening sentence makes a poor sidebar title, and a failed save can show its error below dozens of unrelated Ideas.

**Option** — Separate quick capture from browsing. Let people save a thought immediately, expand it into a longer draft or choose when to begin exploring it.

**Approved for global Search** — Global Search includes personal and Project Ideas, their objectives and Specification text. [NAV-07b](navigation.md#nav-07b-local-scope) and [NAV-07c](navigation.md#nav-07c-searchable-content)

**Your decision** — Approve the 30 decisions below. A saved Idea can remain a thought indefinitely without a repository, provider, Specification or implementation commitment. IDEA-01o and IDEA-01ad are optional extensions.

### Starting a capture

- **IDEA-01a · Separate** — File → New Idea, the sidebar + and [Command Palette](navigation.md#nav-16-shortcut-conflicts) → New Idea start a fresh capture. Go → Ideas and All Ideas return to the library at its previous position. Opening a saved Idea goes directly to its workspace.
- **IDEA-01b · Add** — Show a compact dialog over the current workspace with description, Project, Add a title, Attach, Save Idea and Save & discuss. Keep the originating view available for return.
- **IDEA-01c · Expand** — **Open in editor** transfers the same draft, attachments, Project, selection and caret to a permanent tab. Support splits, [floating windows](navigation.md#nav-13-floating-windows) and [Zen Mode](navigation.md#nav-15-panels-and-focus). Views of one draft share edits under [NAV-12](navigation.md#nav-12-two-views-of-one-record).
- **IDEA-01d · Focus** — Place the caret in the required description first. Accept a thought without a title. Keep the 100,000-character objective limit and preserve incomplete input.
- **IDEA-01e · Clarify** — Ask “What’s your idea?” with the hint “Describe a problem, feature, question or anything you’d like to explore.” Use this text as the initial objective.

### Naming an Idea

- **IDEA-01f · Keep** — Reveal an optional title field through **Add a title**. Allow up to 200 characters. Never silently replace a manually chosen title.
- **IDEA-01g · Improve** — Without a title, immediately use a meaningful heading or short first sentence. Normalize whitespace and truncate as a fallback. This must work offline.
- **IDEA-01h · Configure** — Settings → Ideas → Title generation offers local description only, suggestions during the first AI discussion (default), or immediate generation after capture (explicit opt-in to a provider request). Offer **Suggest title** on demand. Let users accept or edit suggestions. Keep the local title if generation fails.
- **IDEA-01i · Align** — When editing, clearing the title offers **Use objective** and **Suggest title**. Saving without a manual title derives one locally. Retain whether the title was manual, locally derived or AI-generated.

### Personal and Project context

- **IDEA-01j · Keep** — Allow Personal capture even when there are no Projects. Explain that users can attach or create a Project later.
- **IDEA-01k · Clarify** — Show “Personal — no Project attached” or the chosen Project. Search by Project name and show repository paths to distinguish similar names. Explain that attachment can change what future research can inspect. See [IDEA-02](#idea-02-context).
- **IDEA-01l · Default** — Global entry points default to Personal. Project menus, boards and Project group + buttons preselect that Project. Show the choice before saving and allow changes. Offer an optional preference to default global capture to the active Project when available.

### Choosing what happens after saving

- **IDEA-01m · Add** — **Save Idea** creates the record, updates sidebar and library, closes capture and restores the previous view and focus. Show “Idea saved” with **Open**. No discussion Turn or research starts. Only the explicit title-generation opt-in can request AI during ordinary capture.
- **IDEA-01n · Clarify** — **Save & discuss** opens the saved Idea in a permanent tab, shows its objective and first discussion, and focuses the composer. Wait for Send before submitting a message.
- **IDEA-01o · Optional** — **Save & start discovery** explicitly requests agent exploration. Show the provider, Project access and included references before launching. Follow normal permission checks. If launch fails, keep the saved Idea and retry discovery independently.
- **IDEA-01p · Add** — **Save & create another** keeps the capture interface open. Preserve Project and capture preferences, clear the previous text, title and files only after success, confirm the save and focus the fresh description.

### Drafts and failures

- **IDEA-01q · Protect** — Automatically retain incomplete drafts locally. Apply [NAV-14](navigation.md#nav-14-leaving-a-draft) to dismissal and crash recovery. Draft persistence must never create an Idea, Conversation, provider request, Specification or Work Item.
- **IDEA-01r · Add** — Support multiple independent drafts. Show a count and **View drafts** without interrupting fresh capture. List drafts separately with a snippet, Project and last edit. Offer Resume, Start another and explicit Discard.
- **IDEA-01s · Recover** — Put validation beside the affected field and focus it. For an unavailable Project offer **Choose another Project** or **Save as Personal**. For storage failures keep all inputs and show Retry beside the action.
- **IDEA-01t · Prevent duplicates** — Disable repeated submission and show progress while saving. If the result is uncertain, check whether creation succeeded before retrying. Reuse an existing record if opening its discussion failed after storage.

### Reference material and sources

- **IDEA-01u · Add** — Accept pasted images, dropped files, file selection and reference URLs. Show previews, removal, format and size limits, preparation progress and retry. Keep local attachment copies through recovery and across discussions and Specification work. Show which references will go to a provider before sending. Attaching alone grants no permission to transmit.
- **IDEA-01v · Add** — Offer **Create Idea from selection** and creation from Conversation messages, Work Items, Specifications, review findings, GitHub Issues and ClickUp tasks. Prefill an editable description and relevant Project. Let the user review before saving. Leave the source and its scope unchanged.
- **IDEA-01w · Preserve** — Retain a navigable source reference, such as “Authentication · Codex · Turn 12”. Keep the captured description readable if the source later becomes unavailable.

### Browsing and returning

- **IDEA-01x · Improve** — Give All Ideas a dedicated searchable library with New Idea, title, Project, activity and relevant next steps. Filter by Project, Personal, Drafts, stage or attention required. Sort by creation, last activity or title. Preserve filters and scroll. Offer split and floating-window actions.
- **IDEA-01y · Explain** — Derive lifecycle indicators from existing records. Distinguish an unfinished Draft from a saved Captured Idea. Show discussion, discovery, Specification, awaiting review, breakdown, delivery or archive state where supported. Include relevant counts or revisions. Refine labels as later Idea decisions settle.
- **IDEA-01z · Change** — Replace the separate archive chooser with an **Archived** filter. Open and restore archived Ideas from the library. See [IDEA-15](#idea-15-archive-and-return).
- **IDEA-01aa · Keep** — Retain Recent and grouped sidebar modes, discussion activity in recency, counts and remembered collapsed groups. Follow [NAV-09](navigation.md#nav-09-view-selection) for preview, permanent open, tab closure and drag behavior. Expose relevant actions on right-click.
- **IDEA-01ab · Add** — Put a scoped + beside each Project and Personal group. Label its destination on hover and keyboard focus. Keep the global + available.
- **IDEA-01ac · Add** — Show drafts separately. Use restrained indicators for agent activity, unanswered questions and pending Specification reviews. Keep their meaning and resolution consistent with [Inbox](navigation.md#nav-08-inbox-and-account).

### Optional desktop integration

- **IDEA-01ad · Defer** — Consider a configurable system-wide quick capture shortcut, disabled by default and separate from in-app bindings. Check OS conflicts, require explicit paste, then return focus to the previous application after saving or dismissing.

### Examples to verify

1. While reviewing Payments, save “Compare provider usage” from the global + with no title or Project. Expect a Personal Idea with a local title, focus back in Payments and no provider call under default settings.
2. Start from Cubit’s group +, paste a screenshot and expand into an editor. Start another draft, restart and resume the first. Verify both drafts remain separate and the screenshot stays local.
3. Choose Save & create another twice. Keep the Project and clear each Idea’s attachments. Choose Save & discuss for the third. The composer should be ready with no message sent.
4. Disconnect the selected Project directory. Verify recovery options beside the selector. Simulate a lost save response and retry. Expect one Idea and one initial discussion.
5. Capture a review finding from Turn 12. Edit the description, save and follow its source link. Verify the original Work Item scope is unchanged.
6. Filter the library, open an Idea and return. Check the same list position. Archive the Idea, find it under Archived and restore it.

## IDEA-02 Context

**Today** — Overview exposes objective editing and Project attachment or change. Choosing an existing Project requires available Projects. Create project from Idea requires a completed Turn, no active discussion or pending discovery and an unarchived Idea. It requests suggested defaults, picks a random swatch and starts in new-repository mode. Dismissing retains edits per Idea. After creation, attachment is a second request. If it fails, resubmitting reuses the created ID. [Trace](evidence/ideas.md#ideaprojectcreatortsx)

**Current safeguards** — The [attachment dialog](../../src/renderer/src/components/ideas/IdeaDialogs.tsx) explains read-only access and history retention but lists only Project names. [Changing context](../../src/main/conversations/ConversationService.ts) waits for idle discussions and clears their provider sessions. [Derived Work Items](../../src/main/ideas/ideaChanges.ts) prevent reassociation. There is no ordinary Detach action. The creation draft and retry ID live in memory for the session.

**Possible problem** — Two Projects called Cubit can point to different checkouts. A conclusion about one checkout can look current after switching. If creation succeeds but attachment fails, submitting the creation form again looks like it might create a duplicate.

**Option** — Separate Project ownership from research access. Preview repository changes, preserve evidence with its source and let users retry only the failed step.

**Your decision** — Approve the 40 decisions below with the phased and optional items marked. [IDEA-01](#idea-01-capture) governs initial capture. An Idea can stay Personal, use selected repositories for research and acquire one primary Project when a delivery destination is needed.

### Ownership and read-only access

- **IDEA-02a · Keep** — Personal Ideas work without a repository. Allow discussion and discovery from supplied material even when no Projects exist.
- **IDEA-02b · Keep** — Label Idea discussions and research **Read-only**. Attaching a repository never authorizes implementation, code edits or a Run.
- **IDEA-02c · Keep** — **Attach existing Project** opens an explicit chooser. Disable submission until a different valid Project is selected. Explain unavailable actions for archived Ideas or an empty Project list. Validate the directory before applying.
- **IDEA-02d · Improve** — Search by Project name and distinguish matches with color and resolved repository path. Show the selected path even after the dropdown closes.
- **IDEA-02e · Preview** — Before confirming, show the Idea, Project, repository root, remote if present, branch or revision and read-only access. Explain what future discussions can inspect and what history remains. Cancel leaves context unchanged.
- **IDEA-02f · Keep** — Allow at most one primary Project. It determines sidebar grouping, Project association and the default delivery destination.
- **IDEA-02g · Phase in** — Allow additional explicitly selected read-only reference repositories. List them separately with individual removal controls. They supply evidence without acquiring ownership, write access or delivery targets.
- **IDEA-02h · Extend** — Allow Personal Ideas to use these references without choosing a primary Project. Keep the Idea under Personal.

### Research baseline and history

- **IDEA-02i · Show** — Identify the actual branch and resolved commit used for research. For a live checkout, flag uncommitted changes and show their count when known. Distinguish a snapshot from live local files.
- **IDEA-02j · Phase in** — Suggest the configured source branch when available. Offer Current checkout (including local edits), Selected branch and Specific commit. Show the resolved revision and flag later branch movement before relying on older findings.
- **IDEA-02k · Isolate** — Inspect another branch or commit using an isolated read-only snapshot. Never switch the user's checkout or disturb local changes. If unavailable, explain and let the user choose another baseline.
- **IDEA-02l · Preserve** — Keep discussions, objective, title, attachments, decisions, findings, questions and Specification revisions. Reinitialize provider sessions for the new context. Keep sharing controls on retained material.
- **IDEA-02m · Record** — Insert a dated timeline event for attachment, switching, detachment, reference changes and explicit baseline changes. Show before and after, access, revision and **Review previous findings**. Preserve earlier messages verbatim.
- **IDEA-02n · Attribute** — Record each technical finding’s source discussion, relevant repositories, revision and local-change state where known. Identify findings made before attachment. Make the evidence accessible from the finding.
- **IDEA-02o · Flag** — Distinguish Current, Previous context, Potentially outdated, Contradicted and Revalidated. Keep these separate from human acceptance. A branch change alone cannot establish a contradiction.
- **IDEA-02p · Protect** — Preserve human decisions. If offline mode was required and the new repository assumes a network connection, flag the engineering implication without dropping the requirement.

### Reassessment and Project changes

- **IDEA-02q · Offer** — Show affected counts and **Later** or **Reassess feasibility** after a context change. Before starting, show provider, model, research scope and possible usage. Support progress and cancellation. Never start reassessment merely because a Project changed.
- **IDEA-02r · Review** — Retain a report of confirmed, questionable and contradicted findings, possible answers, Specification implications and draft ticket changes. Link evidence and require explicit acceptance of revisions. Keep prior decisions intact on dismissal or cancellation.
- **IDEA-02s · Preview** — **Change Project** compares current and proposed Projects, paths, baselines and affected findings. Show **Keep previous Project as a reference** when supported. Confirm with **Change Project**. On failure retain the original association.
- **IDEA-02t · Add** — **Detach Project** previews the return to Personal and any remaining references. Explain that removing access cannot erase facts already included in messages or documents. Confirm before detaching.
- **IDEA-02u · Enforce** — Lock change and detach once derived Work Items exist, including promoted or completed work. Preserve all original branches, approvals, delivery links and execution history.
- **IDEA-02v · Explain** — Show the locked Project, affected Work Item count, **View Work Items** and **Duplicate Idea** before users attempt a blocked transition. Explain why each restricted action is disabled.
- **IDEA-02w · Add** — Duplicate into an independent Idea with editable name and destination. Default to copying objective, human decisions, selected findings and latest Specification as a draft. History and attachments are opt-in. Preserve origin and evidence attribution, flag context-specific findings and require fresh review. Never copy Work Items, Runs, approvals or permissions.

### Creating a Project from an Idea

- **IDEA-02x · Keep** — Offer **Create new Project** inside the Idea. Show the originating Idea and explain that success attaches it. For an already associated Idea, apply the same switch preview and locks.
- **IDEA-02y · Reuse** — Use the [Project creation form](projects.md#prj-01-entry-and-exit) with editable identity, color, repository mode, location and folder name. Default to new repository mode and label submission **Create & attach**.
- **IDEA-02z · Add** — Open immediately with local defaults from the title and objective. Manual creation needs no completed Turn, model, subscription or AI request. Respect archived and active-work safeguards.
- **IDEA-02aa · Change** — Make **Suggest details using AI** explicit. Identify the provider and model, explain missing discussion evidence or provider availability, and allow cancellation or regeneration. Keep manual creation usable if suggestions fail.
- **IDEA-02ab · Protect** — Compare current and suggested values. Offer Keep current, Use suggestion, Use all suggestions and Restore original values. Preserve edits made during generation. Never apply late suggestions to a different draft.
- **IDEA-02ac · Persist** — Retain a separate [Project draft per Idea](navigation.md#nav-14-leaving-a-draft) through dismissal, tab closure and restart. Restore identity, color, mode, paths and custom folder name. Show last edit and flag changed source material. Offer Keep draft, Refresh suggestions or Discard Project draft. Discard preserves the Idea.
- **IDEA-02ad · Return** — On success, stay in the originating Idea with its new Project selected. Confirm creation and attachment, with **Open Project** and **Open folder**. Preserve the ordinary Project entry behavior elsewhere.

### Partial success and active work

- **IDEA-02ae · Separate** — Report Project creation, repository creation when applicable, and attachment independently. Identify the failed step and whether anything already exists.
- **IDEA-02af · Recover** — Once created, replace creation controls with the Project name, path, error reason, **Open Project**, **Finish later** and **Retry attachment**. Retry uses the existing ID. Prevent concurrent submissions and duplicate creation.
- **IDEA-02ag · Persist** — Save the pending association across restarts. On return verify the original Idea, destination and existing association before retrying. Explain missing or changed records. Dismissing a reminder never deletes the Project.
- **IDEA-02ah · Notify** — Add one actionable [Inbox](navigation.md#nav-08-inbox-and-account) entry for an incomplete attachment. Link to recovery and resolve automatically after confirmed success.
- **IDEA-02ai · Protect** — Block context changes during active discussions or research. Explain which operation is using the context and link to it. Wait for completion or let the user explicitly stop it. Recheck before applying.
- **IDEA-02aj · Optional** — Consider **Change after completion**. Show the pending destination and allow cancellation. Revalidate eligibility when idle and require fresh confirmation if the Idea, Project or execution conditions changed.

### Objective and overview

- **IDEA-02ak · Record** — Keep dated objective versions and offer **View changes** before and after saving. Show affected findings, decisions and reviewed revisions.
- **IDEA-02al · Offer** — Flag material that may depend on earlier wording. Offer reassessment for substantial changes. Minor edits incur no automatic provider request.
- **IDEA-02am · Protect** — Preserve reviewed revisions and existing Work Items. Identify the objective and context behind each revision. Route changes to accepted scope through [IDEA-14](#idea-14-change-accepted-scope).
- **IDEA-02an · Redesign** — In the [contextual sidebar](navigation.md#nav-15-panels-and-focus), show objective and history, primary Project, repository details, references, review warnings and attachments. Personal mode starts with Attach existing Project and Create new Project. Reveal Git details only when relevant.

### Examples to verify

1. Attach the correct one of two identically named Projects by path. Research dev while a feature checkout has local edits. Verify its branch and files remain untouched and the finding identifies the inspected commit.
2. Switch from Project A to B. Preserve the offline-mode decision, flag A’s findings and cancel reassessment. No approved revision changes. Detach and verify prior messages remain readable.
3. Create BillForge manually before the first Turn. Simulate attachment failure, restart and retry from Inbox. Expect one Project, one repository, a resolved Inbox item and the original Idea in focus.
4. Request suggestions and edit the name before the response arrives. Reject the suggested name, close and restart. Verify the edited name survives without another provider request.
5. Attempt to change Projects during research, then after delivery. Expect a link to the active discussion first and the derived Work Items later. Duplicate into another Project and verify the Specification requires fresh review.
6. Expand a daily summary objective into live monitoring. Compare versions and inspect the impact report. Confirm that existing tickets and the reviewed Specification retain their original scope.

## IDEA-03 Discuss

**Today** — Select an existing discussion from the title menu or start another. Idea discussion is advisory. Use the overview and supporting sections to move between discussion, decisions and specification. Research can start from an individual question. [Trace](evidence/shell.md#ideaviewtsx)

**Current context behavior** — [Discussion instructions](../../src/main/conversations/prompts/ideaConversationPrompt.ts) include the objective, adopted decisions, tracked questions and recent completed messages from related chats. The agreements and history blocks each retain up to 100,000 characters. Resumed provider sessions supply their own prior Turns. [Specification generation](../../src/main/ideas/generateSpecification.ts) draws on [completed Turns across discussions](../../src/main/ideas/generateIdeaContent.ts) in chronological order, subject to a separate byte limit.

**Current research behavior** — Start research chat opens a new discussion without sending. Research this question creates a discussion titled from the question, inherits the selected target when available, switches there and immediately sends the question with restricted permissions. The creation request carries no dedicated question ID. [Research flow](../../src/renderer/src/views/IdeaView.tsx)

**Possible problem** — A fresh chat can inherit the previous agent’s recommendation. Someone reading one chat may assume only that chat informs a Specification. After research finishes, the user may have to find the original question again.

**Option** — Identify the active chat, show what the next request can use and expose Specification sources separately. Connect questions and research replies in both directions.

**Your decision** — Approve the 44 decisions below. Keep AI synthesis optional and concurrent execution as a separate future enhancement. The Idea retains the shared record. Discussions can explore alternatives without changing what the human approved.

### Finding and starting discussions

- **IDEA-03a · Keep** — Retain Main discussion and multiple additional Conversations per Idea. Starting another preserves earlier chats, findings, decisions and questions.
- **IDEA-03b · Keep** — Label discussions and research **Advisory · Read-only**. Never start implementation or modify repositories through research. Archived Ideas remain readable with **Reopen Idea** to continue.
- **IDEA-03c · Identify** — Keep the Idea title visible above the active discussion name. Mark the current chat in the selector and keep the Main discussion role recognizable after renaming.
- **IDEA-03d · Name** — Accept an optional title. Otherwise derive one from the first message or originating question. Offer AI suggestions under the [capture naming rules](#idea-01-capture).
- **IDEA-03e · Rename** — Allow manual renaming from the discussion menu. Preserve links, source citations and manually chosen names.
- **IDEA-03f · Keep** — **New discussion** immediately opens a blank composer without a mandatory setup form or provider request. Explain which Idea it belongs to and what context it inherits.
- **IDEA-03g · Improve** — Search discussions by title, show pinned and recent entries, and provide access to archived chats, New discussion and Independent assessment.
- **IDEA-03h · Show** — Display harness, model where useful, message count and last activity. Distinguish running research, results awaiting review and unsent drafts. Expose context mode without crowding the list.

### What the next agent receives

- **IDEA-03i · Default** — **Shared Idea context** includes the objective, permitted discussion history, adopted decisions, questions and selected sources within available limits.
- **IDEA-03j · Add** — **Decisions only** starts with the objective and approved decisions. Allow optional tracked questions. Exclude prior chat transcripts and discarded alternatives.
- **IDEA-03k · Isolate** — **Independent assessment** starts a fresh provider session with the objective and explicitly selected sources. Exclude previous discussions, proposals and product decisions. Always enforce read-only permissions and access restrictions.
- **IDEA-03l · Customize** — **Custom context** lets users select discussions, decisions, questions, Specification revisions, repositories and attachments independently. Respect [IDEA-02](#idea-02-context) access and baseline choices in every mode.
- **IDEA-03m · Inspect** — Before sending, show the available context, exclusions and truncation. Offer **Inspect context** and **Change context**. Collapse the summary after the first message. Start a fresh provider session if inherited state would defeat a narrower scope.
- **IDEA-03n · Choose** — Allow a separate harness and model per discussion. Suggest the current target where appropriate and allow changes before the first send.
- **IDEA-03o · Explain** — Surface unavailable providers, missing access and known usage limits before submission. Show reported reset times, **View usage** and **Select another provider**. Never silently reroute a request.

### Switching and comparing

- **IDEA-03p · Preserve** — Give each discussion its own unsent text, attachments, skills, provider, model and reasoning preferences. Share one draft between views of the same chat under [NAV-12](navigation.md#nav-12-two-views-of-one-record) and [NAV-14](navigation.md#nav-14-leaving-a-draft).
- **IDEA-03q · Restore** — Return to each view’s prior scroll position, expanded activity, highlighted source and composer caret.
- **IDEA-03r · Compare** — Offer **Open to the Right** and **Open Below**. Let two discussions remain visible with independent positions and the same Idea-wide Decisions panel.
- **IDEA-03s · Extend** — Offer **Open in New Window** using [NAV-13](navigation.md#nav-13-floating-windows). Closing a view leaves the discussion and ongoing research intact.

### Research from a tracked question

- **IDEA-03t · Keep** — Expand a question and start research directly. Open its dedicated discussion and show the originating question and current review-blocking status.
- **IDEA-03u · Clarify** — **Research with [provider]** sends immediately using visible defaults. Its dropdown offers other providers, configuration and prompt editing. Require configuration first for missing access, material context changes or new repository access.
- **IDEA-03v · Configure** — Preview the question, objective, investigation steps and requested answer, evidence, uncertainties and follow-up questions. Allow editing instructions, model, context and repository scope before sending.
- **IDEA-03w · Link** — Associate each attempt with a stable question ID and the wording researched. Preserve links through renames and flag research against materially older wording.
- **IDEA-03x · Return** — **Back to question** restores the originating view, opens the supporting panel and scrolls to, expands and highlights the question.
- **IDEA-03y · Navigate** — From a question, **View response** opens the exact discussion, Turn and highlighted reply. Keep the return path available.
- **IDEA-03z · Draft** — **Use as draft answer** copies the proposal into an editable human answer with evidence links. Protect existing edits before replacing them.
- **IDEA-03aa · Confirm** — Research completion leaves the question unresolved. Only explicit human confirmation saves the answer and clears an applicable review blocker.

### Comparing research attempts

- **IDEA-03ab · Retain** — **Research again** creates another linked attempt. Keep prior results, provider, time, status and source links accessible.
- **IDEA-03ac · Isolate** — **Request independent second opinion** uses independent mode with a fresh session. Exclude earlier recommendations from the supplied prompt and inherited history.
- **IDEA-03ad · Compare** — Show selected results side by side with their supporting evidence, assumptions and unresolved issues. Offer **Write my answer**.
- **IDEA-03ae · Optional** — **Synthesize research** explicitly requests an AI comparison of agreements, differences and gaps. Preview sources, model and potential usage. Never adopt the synthesis automatically.

### Specification sources and human decisions

- **IDEA-03af · Summarize** — At generation, show actual counts of contributing discussions, eligible messages, findings, adopted decisions, unresolved questions and any existing revision.
- **IDEA-03ag · Review** — **Review sources** lists contributing chats, exclusions and older-context warnings. Allow explicit discussion selection with a preview of its effect. Detailed capacity behavior remains under [IDEA-04](#idea-04-evidence-budget).
- **IDEA-03ah · Separate** — Switching the visible chat or changing its next-request context never silently changes Specification sources. Explain when an independent chat’s completed results will contribute to generation.
- **IDEA-03ai · Extend** — On message hover or keyboard focus offer Record decision, Save finding, Track question, Create related Idea, Copy and Link to message. Review agent proposals before recording a human decision.
- **IDEA-03aj · Extend** — Offer the same applicable actions for selected text, including Copy as Markdown. Retain the selected passage and a link to the original message.
- **IDEA-03ak · Review** — Offer extraction on demand, during an existing operation or by preference. Avoid extra provider calls after every message by default. Show proposed decisions with the human response and proposal as evidence. Allow edits, exceptions, deferral, dismissal and explicit batch adoption. Never infer approval from a question or ambiguous agreement.

### Managing and recovering discussions

- **IDEA-03al · Organize** — Pin discussions and archive them separately from the Idea. Preserve source links and generation inclusion on archive. Keep a clear way to resume or start a usable discussion.
- **IDEA-03am · Protect** — Before permanent deletion, list dependent decisions, findings, answers and cited revisions. Block deletion while required evidence dependencies remain. Offer **View references** and **Archive instead**.
- **IDEA-03an · Branch** — **Branch discussion from here** and **Ask another agent from here** retain a link to the source message. Start with history through that point and explicitly selected shared decisions. Exclude later original messages unless requested.
- **IDEA-03ao · Recover** — Distinguish chat creation from request submission. After a send failure, retain the question and existing chat. Offer Change provider, Retry and Back to question. Verify uncertain Turn status before resending.
- **IDEA-03ap · Queue** — Let users prepare multiple investigations and see queued, running, failed and completed attempts. Respect execution slots and provider limits. Show elapsed time and completion notifications where enabled.
- **IDEA-03aq · Future** — Consider configurable concurrent research, provider-specific limits and pausing exhausted targets. Keep the queue usable with serial execution. Do not bypass existing execution coordination.
- **IDEA-03ar · Integrate** — Keep Discussion, Specification and Research accessible from the Idea workspace. Show active provider, mode and access beside the discussion. Keep objective, repository, questions, decisions and source summary accessible in the [contextual sidebar](navigation.md#nav-15-panels-and-focus). Restore the selected discussion on return from the Specification.

### Examples to verify

1. In Cubit’s Daily Briefing Idea, propose SQLite in Main discussion. Request an independent storage assessment from another harness. Inspect the outgoing context and verify the earlier recommendation is absent.
2. Leave a different unsent prompt in each chat. Compare them side by side, copy one into a floating window and edit there. Only views of that discussion should share the edit.
3. Research a blocking question about provider usage history. Rename the chat and follow the question link both ways. Use the response as a draft. The blocker remains until a human confirms an answer.
4. Open the UX discussion while four chats contribute to generation. Switch to another chat and confirm the source list stays unchanged. Explicitly exclude one discussion and verify the preview updates.
5. Branch at Turn 3 after exploring polling through Turn 20. The alternative agent should see no later polling messages. Archive the original and verify its cited evidence remains reachable.
6. Simulate a provider failure after the research chat opens. Retry once and verify one chat and one submitted Turn. With only one execution slot, a second investigation stays queued.
7. Reply “Agree except item 3, defer item 5.” Review extracted decisions, verify the exceptions and confirm that nothing is adopted before explicit review.

## IDEA-04 Evidence budget

**Today** — Discussion size is accumulated in bytes. The warning starts at 80,000 bytes and the limit is 100,000. A first specification needs discussion and an oversized discussion blocks generation. Existing revisions remain accessible. [Trace](../../src/shared/ideas/ideaDiscussionSize.ts)

**Current boundaries** — [The byte counter](../../src/shared/ideas/ideaDiscussionSize.ts) sums UTF-8 message content from completed Turns across the Idea. Exactly 100,000 bytes still passes this check. [Generation](../../src/main/ideas/generateSpecification.ts) rejects larger histories before [staged extraction](../../src/main/ideas/specificationEvidence.ts) can help. Separately, [Idea prompts](../../src/main/conversations/prompts/ideaConversationPrompt.ts) slice two serialized context blocks and [lost-session recovery](../../src/main/conversations/RuntimeConversation.ts) keeps the last 100,000 JavaScript string units of rendered history. These are different limits.

**Possible problem** — Research can make the first draft inaccessible. A fresh chat or native compaction may free working context while the saved Idea still exceeds the byte gate. Truncating history can lose an early correction even when the latest prompt fits.

**Option** — Preserve the original records and apply capacity limits to individual requests. Delegate compaction to the active harness first. Revisit original evidence as needed and verify coverage before review.

**Your decision** — Approved. **Automatic compaction is on by default** across agent workflows. A model’s capacity determines how Cubit processes an Idea. It must never set a lifetime limit on the Idea’s accumulated history.

**Delivery boundary** — [Backend initiative #142](https://github.com/Vistula-Dev/cubit/issues/142) assumes automatic mode. Defer settings screens, controls, warnings, source previews and renderer gate changes to the later UX batch. Backend support alone will not unlock the existing disabled Draft specification button.

### Capacity and automatic behavior

- **IDEA-04a · Remove** — Replace the 100 KB lifetime cutoff with bounded processing for both initial drafting and regeneration. Keep original history accessible. Creating another discussion or deleting research must never be required to shrink the Idea.
- **IDEA-04b · Calculate** — Use the active session’s reported compaction threshold, configured model window and request limits. Reserve space for instructions, tools, attachments, output and reasoning. Prefer reported tokens. Label estimates or unknowns. Reevaluate the fixed 96 KB request ceiling against actual constraints.
- **IDEA-04c · Scale** — Support the same Idea on smaller or larger models through different processing strategies. A single oversized attachment or first prompt needs bounded input before submission. Compaction of earlier history cannot shrink it.
- **IDEA-04d · Delegate** — Prefer the selected harness’s native management, including provider-native behavior it coordinates. Use Cubit processing only when necessary. Keep authorized evidence retrievable after compaction.
- **IDEA-04e · Default** — Automatically continue ordinary work through supported compaction without repeated confirmation. Preserve the unsent draft and queue a send once when safe. Allow cancellation. Never replay a possibly accepted request or write.
- **IDEA-04f · Configure later** — Settings → Agents → Context & Compaction provides a global automatic toggle, enabled by default. Manual mode pauses Cubit-initiated compaction. State explicitly if the provider continues managing its own context.
- **IDEA-04g · Override later** — Per provider, offer Inherit, Always enabled and Manual only where supported. Prefer provider thresholds. Scope overrides to Cubit sessions and leave global CLI configuration untouched.
- **IDEA-04h · Control later** — Offer **Compact now** in the context indicator and Command Palette where supported. Accept preservation instructions when supported. Explain unavailable controls and offer continuation.
- **IDEA-04i · Discover** — Track native automatic and manual compaction, disable controls, usage reporting, lifecycle events, background preparation and instruction support per runtime, version, account, model and session. Unknown capabilities must remain distinguishable from unsupported ones.

### When capacity runs low

- **IDEA-04j · Warn later** — In manual mode show progressive warnings against usable capacity, including the pending request. Allow sending while safe. At a known insufficient capacity, pause that send and explain the options. Avoid false precision for estimated limits.
- **IDEA-04k · Preserve** — Keep drafts, attachments and cursor state through failures, cancellation and context exhaustion. Keep history, copying, editing and evidence inspection available.
- **IDEA-04l · Continue** — Offer **Compact now** or **Continue in new chat**. A linked continuation carries the objective, authoritative decisions, open questions, progress, selected context and unsent prompt. Preview any additional paid handoff in manual mode. Allow a local handoff from stored records.
- **IDEA-04m · Isolate** — **Start empty chat** creates a fresh independent provider session under the same Idea. Follow [IDEA-03](#idea-03-discuss) for deliberate source selection.
- **IDEA-04n · Report later** — Show preparing, compacting, paused, failed and completed states where observable. Offer details and before/after usage only when measured. Keep original messages available.
- **IDEA-04o · Optional** — Respect native background preparation. Additional speculative Cubit requests require opt-in. Discard stale preparation after relevant session, history or scope changes.
- **IDEA-04p · Optional** — Default idle behavior to the provider’s policy. Offer idle overrides only if supported. Check active work and possible usage before additional preparation.
- **IDEA-04q · Coordinate** — Serialize compaction for each session. Deduplicate manual, automatic and provider events. Distinguish context exhaustion from quota, authentication and output failures. Bound retries and respect Stop.

### Durable evidence and Specification generation

- **IDEA-04r · Preserve** — Compaction never removes original messages, attachments, citations or revisions from Cubit. Keep links to original passages and support rebuilding derived summaries.
- **IDEA-04s · Persist** — Maintain reusable evidence with human decisions, corrections, rejections, answers, open questions, findings and provenance. Process new and affected material incrementally. Invalidate outdated summaries when relevant inputs change.
- **IDEA-04t · Retrieve** — Supply a scoped read-only manifest and original sources through files or tools. Respect source exclusions, repository permissions and attachment sharing. Keep generation progress outside the Project checkout.
- **IDEA-04u · Prefer** — For large Ideas on capable harnesses, let the agent retrieve evidence progressively, compact natively and resume from recorded coverage. Split oversized results by section and check cross-section consistency.
- **IDEA-04v · Keep** — Use one direct request when the complete input and output allowance fit.
- **IDEA-04w · Fall back** — Retain staged extraction for other providers. Preserve citations across chunks. In the future Evidence view, preview automatic, full, summarized, selected or excluded sources. Show omissions, allow corrections and rebuild from originals. Excluding a chat never revokes approved scope.
- **IDEA-04x · Recheck** — Changing provider or model recalculates capacity and validates sharing permissions. Offer a scoped handoff, manual selection, independent chat or staying with the original provider. Never assume native session memory transfers between harnesses.
- **IDEA-04y · Resume** — Continue the same generation after compaction. For extensive operations show estimated stages, requests, reuse and known quota separately. In manual mode offer automation for this Run only, supported pause points or staged processing.
- **IDEA-04z · Checkpoint** — Persist completed work and source versions. Resume after cancellation, restart or quota exhaustion without repeating successful work. Reconcile uncertain outcomes and reject stale results.
- **IDEA-04aa · Verify** — Link adopted decisions to stable requirements and evidence. Flag partial, missing, contradictory or unverifiable coverage. Support targeted regeneration and require explicit resolution of mandatory gaps before approval. Citations alone cannot prove completeness.
- **IDEA-04ab · Keep accessible** — Always allow manual drafting for editable Ideas, even without a discussion, provider or remaining quota. Offer a local outline from adopted decisions. Keep existing revisions accessible and preserve standard review gates.
- **IDEA-04ac · Distinguish** — Separate active conversation context, total Idea evidence and provider usage. Show which figures are reported, estimated or unavailable. A context reset does not restore subscription allowance.
- **IDEA-04ad · Protect** — Never silently truncate authoritative records, apply a summary as a human decision or broaden access. If safe continuation is impossible, preserve progress and explain what must be resolved.

### Examples to verify

1. Grow a Daily Briefing Idea from 99,999 to 100,001 UTF-8 bytes across two discussions. Retain the early decision limiting the feature to Cubit-managed work. Generate and verify its requirement even after multiple compactions.
2. Submit during native compaction, then cancel the queued send. Check that the prompt survives and no duplicate Turn starts. Repeat with manual mode and a full session.
3. Move to a smaller model. Inspect the permitted handoff. Confirm excluded references stay excluded and no provider session state crosses accounts.
4. Interrupt a large generation after three batches. Resume after restart, change one source and confirm only affected work is repeated. Verify missing decisions remain visible for review.
5. With providers offline, create a local outline, edit it and save a draft. No AI request or review approval occurs.

See [workflow recovery examples](execution.md#automatic-compaction-across-workflows) and [provider settings](settings.md#set-06-model-defaults).

## IDEA-05 Extract suggestions

**Today** — Pick a discovery model and Refresh from discussion. Inspect suggested findings and questions. Keep a finding or discard a suggestion. Adjust a suggested review blocker before tracking the question. Source controls return to evidence. Pending and archived states limit writes. [Trace](evidence/ideas.md#ideadiscussionsuggestionstsx)

**Possible problem** — A generated suggestion, a retained finding and an adopted decision can read as equivalent.

**Option** — Label the three states with verbs and show the source excerpt alongside each. Preserve dispositions when refreshing the same discussion.

**Your decision** —

**Related context decision** — Retain the research context behind each finding and distinguish evidence freshness from acceptance. See [IDEA-02](#idea-02-context).

**Discussion decision** — Retain message and passage citations when extracting suggestions. See [IDEA-03](#idea-03-discuss).

## IDEA-06 Decide

**Today** — Save finding from a message or add through the decisions area. Adopt, return to unresolved or reject. Decisions, findings to review and rejected findings are grouped separately. Status menus allow reconsideration. [Trace](evidence/ideas.md#ideadialogstsx)

**Possible problem** — A rejected item disappearing from the main group can look permanently lost.

**Option** — Show counts and a short undo action. Link revisions that relied on a decision when its status changes.

**Your decision** —

**Discussion decision** — Review proposed decisions and exceptions before adoption, including batch approvals. See [IDEA-03](#idea-03-discuss).

## IDEA-07 Resolve questions

**Today** — Add question includes a Blocks specification review switch. Enter a human answer, edit an answer in a dialog or research the question. Changed questions can require a fresh saved draft before review. [Trace](evidence/ideas.md#ideasidebartsx)

**Possible problem** — Answering one blocker may leave Review disabled with the reason elsewhere.

**Option** — Place a linked checklist beside Review showing unanswered blockers and changed inputs. Research should propose an answer for explicit confirmation.

**Your decision** —

**Discussion decision** — Link each research attempt to the question and exact reply. Only human confirmation resolves a blocker. See [IDEA-03](#idea-03-discuss).

## IDEA-08 Generate or write

**Today** — Open the specification editor, choose the stage model and generate when eligible. Pending work offers cancellation. Dirty edits prevent generation. Edit problem, intended behavior, constraints, non-goals and repeatable requirements with one acceptance criterion per line. [Trace](evidence/ideas.md#ideaspecificationtsx)

**Possible problem** — A generated document can appear authoritative before anyone checks it. Removing a requirement may affect later references.

**Option** — Mark generated content as draft, show source messages and preview removed references before applying changes.

**Your decision** —

**Discussion decision** — Offer Review sources before generation. Changing the visible discussion preserves explicit source choices. See [IDEA-03](#idea-03-discuss).

**Related compaction decision** — [IDEA-04](#idea-04-evidence-budget) removes the aggregate discussion gate. Preserve edits and revision history through generation, check coverage before approval and keep manual drafting available offline.

## IDEA-09 Save and compare

**Today** — Edit mode, save draft and reload are separate controls. Saving produces numbered revisions subject to validation. Earlier and later selectors compare revisions. The document includes source messages. Reload can replace local edits. [Trace](evidence/ideas.md#specificationcomparisontsx)

**Possible problem** — Finishing editing can feel like saving. Comparing arbitrary revisions can obscure which is currently reviewed.

**Option** — Keep the revision number and dirty state beside the editor. Default comparison to last reviewed versus current. Confirm destructive reload with a diff.

**Related decision** — Several views of the same draft contribute to a single saved revision. Historical comparisons stay independent. See [NAV-12](navigation.md#nav-12-two-views-of-one-record).

**Your decision** —

**Related decision** — Automatically recovering unfinished Specification edits must never create a numbered revision. See [NAV-14](navigation.md#nav-14-leaving-a-draft).

## IDEA-10 Review specification

**Today** — Review acts on a particular revision. Unresolved blockers, changed questions, pending requests and archival constrain progression. A reviewed Specification makes breakdown generation possible. [Trace](evidence/ideas.md#ideaspecificationtsx)

**Possible problem** — Review may be interpreted as permission to start execution.

**Option** — Show “Approve revision for ticket drafting” with the exact revision and next step. Keep generation separate.

**Related Inbox decision** — Link pending Specification decisions from [Inbox](navigation.md#nav-08-inbox-and-account) to the precise revision and its blockers.

**Your decision** —

## IDEA-11 Draft tickets

**Today** — Choose a breakdown model, generate or cancel. Edit the ticket carousel with previous and next, add up to 100, split, merge into a selected ticket or remove when another remains. Hover for ticket ID. Finish editing, save and discard are distinct. [Trace](evidence/ideas.md#ideabreakdowntsx)

**Possible problem** — A long carousel hides the consequences of splitting and merging across dependencies.

**Option** — Add a selectable outline with stable IDs, dirtiness and incoming blockers. Preview merges and restore prior structure on undo.

**Your decision** —

## IDEA-12 Coverage

**Today** — Each ticket has title, objective, exclusions, criteria, requirement and decision references and required code blockers. Set requirement coverage disposition and give a deferral or gap reason. Refresh coverage preview while editing. Validation errors block approval. [Trace](evidence/ideas.md#breakdownfieldstsx)

**Possible problem** — An outdated preview or indirect blocker can be mistaken for a valid execution order.

**Option** — Recompute after structural edits, flag stale previews and link each uncovered requirement or dependency cycle to its editor.

**Your decision** —

## IDEA-13 Approve and materialize

**Today** — Save the breakdown, mark it reviewed, then create the local Work Item batch with a Project attached. Existing batches offer reconciliation. Batched breakdown editing is locked. ClickUp publication is a further choice in [external tasks](tasks.md). [Trace](evidence/ideas.md#ideabreakdowntsx)

**Possible problem** — Review, creation, reconciliation and publication sound like repeated confirmations. Retrying after partial success risks uncertainty about duplicates.

**Option** — Preview counts for already present, new and blocked items. Show created links in dependency order and let reconciliation resume only missing work.

**Your decision** —

## IDEA-14 Change accepted scope

**Today** — Accepted work opens linked Work Items. If a later revision changes scope, actions require a reviewed revision. Unstarted work can adopt new input. Started work takes a follow-up path. The earlier accepted execution input remains traceable. [Trace](evidence/ideas.md#ideadeliverytsx)

**Possible problem** — A newer Specification can make an older but correctly implemented item look wrong.

**Option** — Show the exact accepted versus current delta and why adoption or follow-up applies. Preview new work and preserve the original decision history.

**Your decision** —

**Related context decision** — Preserve reviewed revisions when the objective or repository changes. Reassessment proposes changes for review. See [IDEA-02](#idea-02-context).

## IDEA-15 Archive and return

**Today** — Archive and Reopen live in the Idea header. Archived state disables editing and many generation and delivery actions. Archived Ideas can be revisited from the Ideas list. [Trace](evidence/shell.md#ideasviewtsx)

**Possible problem** — Archiving the parent can be read as cancelling its downstream work.

**Option** — List outstanding linked work at archive time and state what continues. Restore the last discussion and revision on reopen.

**Your decision** —

**Related capture decision** — [IDEA-01](#idea-01-capture) puts archived Ideas and Restore in the library. Downstream effects remain open for review.
