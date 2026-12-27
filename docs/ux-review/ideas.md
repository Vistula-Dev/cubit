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

**Today** — Choose a discovery model and click **Refresh from discussion**. [Extraction](../../src/renderer/src/components/ideas/useIdeaDiscussion.ts) also runs automatically when completed Turns change and all discussions are idle. Active discussions hide suggestions. Refresh clears previous results before the request succeeds. Archived Ideas and pending requests restrict controls.

**Today’s actions** — Hover a source icon for a preview or click to open the message. **Keep finding** saves a proposal under Findings to review. Suggested findings have no direct dismissal action. **Track question** accepts the suggested blocker flag without an edit step. Discarding a question suppresses its exact wording. [Suggested answers](../../src/main/ideas/extractDiscussion.ts) must cite human messages and target existing unanswered questions. **Confirm answer** saves the answer. [Trace](evidence/ideas.md#ideadiscussionsuggestionstsx)

**Possible problem** — A plus icon can mean saving a proposal or accepting a question that blocks Specification review. A paraphrase can revive a dismissed question. A failed refresh can interrupt review and hide the last useful results.

**Option** — Show the consequence of each action next to its evidence. Keep review progress between extractions and let the user confirm changes individually or together.

**Your decision** — Approved. Let AI organize the discussion. Keep the human in control of which proposals become decisions, which questions block review and which answers resolve them.

### Review a suggestion

- **IDEA-05a · Extract** — Retain AI extraction of findings, proposed decisions, unresolved questions and possible answers from authorized discussions.
- **IDEA-05b · Distinguish** — Label an AI suggestion as unreviewed. **Save for later** keeps a finding for consideration. **Adopt** makes it an agreed decision. Show its current state wherever it appears.
- **IDEA-05c · Adopt** — Offer **Adopt** directly on a suggestion without requiring a separate save first.
- **IDEA-05d · Edit** — Let the user correct wording before adoption or tracking. Show the final text before confirmation.
- **IDEA-05e · Cite** — Display the relevant passage beside the interpretation with speaker, discussion and a link to the original message. Carry forward [research context and freshness](#idea-02-context) independently of approval.
- **IDEA-05f · Preserve** — Retain the original evidence, extracted wording and human revision together. Keep passage citations available after compaction.

### Remember review choices

- **IDEA-05g · Separate** — **Dismiss** hides an item from the current review. **Defer** keeps it for reconsideration. **Reject** explicitly excludes it from agreed scope.
- **IDEA-05h · Reconcile** — Remember each choice across refreshes and rewordings. Compare meaning and source evidence. Flag uncertain matches for review so distinct requirements stay separate.
- **IDEA-05i · Reconsider** — Resurface a rejection only with relevant new evidence. Show the earlier decision, date and what changed. Offer **Reconsider** and **Keep rejected**. Preserve the rejection until explicitly changed.

### Track questions and answers

- **IDEA-05j · Control** — Make **Blocks Specification review** editable before and after tracking. A suggestion alone cannot block review. Show the consequence before saving.
- **IDEA-05k · Explain** — Show why the AI proposes a blocker and what depends on the answer.
- **IDEA-05l · Group** — Separate blocking and optional questions with counts. Surface unanswered blockers prominently.
- **IDEA-05m · Discover** — Retain answer discovery for existing unanswered questions. Require evidence from the human’s own messages.
- **IDEA-05n · Confirm** — Offer **Confirm answer**, **Edit answer** and **Dismiss**. Only a confirmed answer resolves the question.
- **IDEA-05o · Compare** — Flag conflicting answers or decisions side by side with their sources and dates. Offer **Use latest**, **Keep previous** or **Write a replacement** for explicit resolution.

### Control extraction and review

- **IDEA-05p · Configure** — Default to extraction during suitable existing AI operations with manual extraction always available. Offer manual only, after configurable inactivity, after completed exchanges or before Specification generation. Avoid an additional request after every exchange by default, consistent with [IDEA-03](#idea-03-discuss).
- **IDEA-05q · Reuse** — Prefer **Extract new suggestions** for new or changed material. Keep earlier evidence available and offer **Reanalyze everything**. Reconcile results with existing review choices.
- **IDEA-05r · Separate** — Configure extraction independently of [automatic compaction](#idea-04-evidence-budget). Enabling one must never implicitly enable the other.
- **IDEA-05s · Confirm batches** — Interpret conversational agreement as proposed changes. Show each recommendation, the human reply, exceptions and counts by action. Allow individual edits and exclusions before explicit batch confirmation. Leave ambiguous items unresolved.
- **IDEA-05t · Navigate** — Keep quick actions and counts in the sidebar. **Review suggestions** opens a dedicated view with filters by kind, discussion and provider. Show the selected suggestion beside evidence, interpretations and related decisions.
- **IDEA-05u · Recover** — Retain the last successful results, edits and review position through active discussions, refresh failures, restarts and model changes. Mark stale results and offer **Retry**, **Change model** or **Continue reviewing**.
- **IDEA-05v · Report** — Show last successful extraction time, provider, model and number of messages still awaiting analysis. Identify which results belong to the previous model after a switch.
- **IDEA-05w · Protect** — Never silently adopt, reject or overwrite a human decision. Refresh, model changes and conflicting evidence cannot grant approval.

### Examples to verify

1. The user says “Exclude external tasks unless imported.” The model suggests “Exclude ClickUp tasks.” Edit to “Include imported ClickUp tasks,” adopt directly and verify all three versions remain linked.
2. Dismiss “Email the briefing?” and refresh with “Send a daily email digest?” Verify it stays dismissed. Separately reject email delivery, then add a new customer request. Show the new evidence without changing the rejection.
3. Track “Which tasks are eligible?” as optional despite the proposed lock. Verify review remains available if all other conditions are met. Make it blocking, then confirm a cited human answer.
4. For 12 recommendations, reply “Agree with all except 4, reject that one and defer 7.” Preview ten adoptions, one rejection and one deferral. Cancel and verify nothing changed.
5. Interrupt refresh with 20 previous suggestions and eight new messages. Restart, continue at the same item and retry with another model without losing edits or repeating settled suggestions.

## IDEA-06 Decide

**Today** — Save a finding from a message or use **Save a reply** after a completed assistant reply exists. Edit the proposed wording and retain source links. **Adopt decision** moves it from Findings to review to Decisions. **Leave unresolved** returns it to review. **Reject** moves it into the collapsed Rejected findings group. Expand it and choose **Change status** to reconsider. [Save dialog](evidence/ideas.md#ideadialogstsx) · [Status controls](../../src/renderer/src/components/ideas/IdeaSidebar.tsx)

**Today’s revision behavior** — [Saving the form](../../src/renderer/src/components/ideas/ideaForms.ts) includes all adopted decision IDs. [Saved revisions](../../src/main/ideas/ideaChanges.ts) snapshot the referenced decisions. The [stale check](../../src/main/ideas/specificationIsStale.ts) detects withdrawal of a referenced decision but misses a new adoption by itself.

**Possible problem** — A rejected item can look lost. A factual observation can be mistaken for an instruction. A saved revision can list a new decision even though its requirements never implement it.

**Option** — Preserve the evidence and history behind each choice. Show what changes in the Specification and linked work before applying downstream updates.

**Your decision** — Approved. Make decisions traceable from discussion through implementation. Keep routine choices reversible and require explicit approval for consequential changes.

### Capture and reconsider

- **IDEA-06a · Keep** — Retain proposed, adopted and rejected states. Support returning to review, restoring a rejected item and [direct adoption from suggestions](#idea-05-extract-suggestions).
- **IDEA-06b · Capture** — Select a passage, an entire human or AI message, multiple messages, an AI suggestion or an authorized research source. Offer **Save as finding**, **Adopt as decision**, **Create question** and **Discuss selection** where relevant. Preserve precise citations.
- **IDEA-06c · Add manually** — From a new Idea, add a decision, finding, constraint or rejected alternative without a provider or prior discussion. Mark human authorship. Allow optional reasons and evidence.
- **IDEA-06d · Distinguish** — Keep research findings as observations. Offer **View evidence**, **Create decision** and **Create question**. Label constraints and proposed, adopted or rejected directions distinctly.
- **IDEA-06e · Derive** — Link several decisions to one finding or several findings to one decision. Retain the original observations when the product direction changes.
- **IDEA-06f · Count** — Show counts for adopted, awaiting review, deferred and rejected items, including collapsed groups.
- **IDEA-06g · Undo** — Apply routine status changes immediately. Show the outcome and a short-lived **Undo** that restores the prior state. Keep a permanent route to reconsider. Preview significant downstream consequences before confirmation.
- **IDEA-06h · Explain** — Allow optional adoption and rejection reasons. Offer quick rejection reasons such as out of scope, technical limitations, cost, privacy or duplicate. Keep free text available and record who decided and when.
- **IDEA-06i · Defer** — Keep a deliberate postponement separate from undecided work and rejected scope. Exclude deferred items from current commitments.
- **IDEA-06j · Revisit** — Offer manual reconsideration, a date, a milestone or completion of a related Work Item. When due, invite review without automatically adopting the proposal.
- **IDEA-06k · Split** — Convert a deferred proposal into a separate linked Idea. Preserve its evidence, origin and relationship to the original scope.

### Change a decision and inspect its impact

- **IDEA-06l · Version** — **Edit decision** shows a wording diff, an optional reason and **Save new version**. Keep the decision identity and record author and date.
- **IDEA-06m · Compare** — Mark earlier versions superseded. Compare versions and open the exact wording and evidence relied on by each saved Specification or accepted Work Item.
- **IDEA-06n · Detect** — Compare the current adopted set and versions with each relevant Specification snapshot. Show linked additions, edits and withdrawals since that revision. Preserve historical snapshots.
- **IDEA-06o · Verify** — Check what requirements and acceptance criteria actually cover. Flag missing, partial or contradictory coverage and withdrawn scope still present in the text. An ID alone cannot establish coverage. Resolve material gaps before final approval. See [IDEA-04](#idea-04-evidence-budget).
- **IDEA-06p · Amend** — From **Review changes**, edit manually, request a targeted AI amendment for review, confirm an existing requirement covers the decision or explicitly exclude it from this revision with a reason.
- **IDEA-06q · Preview** — Before confirming a consequential change, list affected revisions, requirements and Work Items by state. Distinguish confirmed links from possible effects. Let the user inspect each and save the decision separately from downstream edits.
- **IDEA-06r · Protect** — Propose changes to unstarted work. Flag plans for revision, offer replanning at a safe point during implementation and highlight affected criteria during Review. Offer follow-up work for completed items. Preserve accepted inputs and require separate confirmation before modifying active instructions or publishing external updates. See [IDEA-14](#idea-14-change-accepted-scope).
- **IDEA-06s · Resolve** — Show potential conflicts side by side with IDs, dates, sources and an explanation. Offer **Keep both**, **Revise**, **Replace existing** or **Discuss**. Treat AI detection as advisory.

### Find and reuse decisions

- **IDEA-06t · Identify** — Expose stable IDs such as D-014 within each Idea. Keep them through edits, rejection, restoration and reordering.
- **IDEA-06u · Link** — Copy a decision link, cite it in a Conversation, search by ID and follow links in both directions between evidence, decisions, requirements and Work Items.
- **IDEA-06v · Inspect** — Provide a dedicated searchable Decisions view alongside suggestion review. Show status, category, coverage, author, version, reason, evidence, linked work and history in the detail panel.
- **IDEA-06w · Keep quick actions** — Retain sidebar counts and common review actions. Open the full view at the selected item.
- **IDEA-06x · Organize** — Filter by status, category and coverage. Select items to adopt, defer, reject or categorize together. Preview counts, conflicts, exceptions and impact before confirmation, including [conversational batches](#idea-03-discuss).
- **IDEA-06y · Remember** — Preserve rejected alternatives and reasons across restarts, provider switches, compaction and regeneration. Include relevant rejections in authorized shared context. Respect Decisions only, Independent assessment and explicit exclusions under [IDEA-03](#idea-03-discuss).
- **IDEA-06z · Relate** — Optionally link decisions using Depends on, Supersedes, Conflicts with, Related to or Derived from. Show affected dependents before withdrawal. Require confirmation for AI-suggested links.
- **IDEA-06aa · Protect human authority** — Only the user can adopt, reject, revise or resolve conflicts. A reminder, dependency warning, extraction or model change cannot silently alter a decision or its dependents.

### Examples to verify

1. Before starting a chat, record “Never send email.” Undo an accidental rejection. Defer weekly reports until the first release and later create a linked Idea. Verify the original scope stays intact.
2. Save “The provider lacks historical usage” as a finding. Derive local snapshots and a 30-day trend decision. Withdraw snapshots and check that Cubit flags the dependency while retaining both the observation and the trend decision.
3. Save revision 1 with automatic opening. Then adopt D-014, “Allow disabling automatic opening.” Verify the missing setting is flagged even if a later save includes D-014 in its ID list. Review a targeted amendment and compare the old revision.
4. Revise D-014 while a modal is in progress and launch detection is complete. Inspect the active plan and proposed follow-up. Save only the decision. Verify the running agent, completed work and external tasks remain unchanged.
5. Compare “Open offline” with “Fetch live usage before opening.” Resolve by allowing cached data and background refresh. Switch providers after compaction and verify shared context retains the rejection of cloud storage while independent assessment respects its exclusions.

## IDEA-07 Resolve questions

**Today** — Add a question with **Blocks specification review** unchecked by default, or track a suggestion with its proposed flag. Expand a question to research it, confirm a suggested answer from human messages or open **Edit answer** even for the first answer. Saving replaces the current answer. [Question controls](evidence/ideas.md#ideasidebartsx)

**Research today** — [Research this question](../../src/renderer/src/views/IdeaView.tsx) creates and selects a discussion titled from the first 200 characters, requests the current discussion’s target when available and immediately sends the full question with restricted permissions. The request supplies no originating question ID.

**Review today** — [Mark reviewed](../../src/renderer/src/components/ideas/IdeaSpecification.tsx) checks unanswered blockers and compares the entire question list against the saved revision. After the last blocker is answered, the user may still need to save again. Even adding an optional question changes that comparison.

**Possible problem** — Users can finish research, answer every blocker and still have to work out why Review is unavailable. Saving again can capture the answer while leaving the actual requirements unchanged.

**Option** — Bring research back to each question. Link every outstanding review condition to the action that resolves it.

**Your decision** — Approved. Let users resolve questions individually, in a guided session or through discussion. Keep human confirmation separate from research completion and show exactly which changes affect the Specification.

### Ask and answer

- **IDEA-07a · Keep** — Allow manual questions and [AI suggestions](#idea-05-extract-suggestions). Keep adding a question quick.
- **IDEA-07b · Explain** — Beside the blocking control, explain that discussion, drafting and saving remain available. An unresolved blocker prevents marking the Specification reviewed and therefore delays work requiring that review.
- **IDEA-07c · Change** — Allow editing the blocking flag before and after tracking. Show the effect on readiness before saving.
- **IDEA-07d · Classify** — Optional, editable types guide the primary action. Offer choices for product decisions, research for technical questions, investigation for feasibility, comparison for design preferences, evidence search for existing knowledge and free text for general questions.
- **IDEA-07e · Identify** — Give questions stable IDs such as Q-003 within each Idea. Use them in search, links, discussions and research history.
- **IDEA-07f · Write** — Show **Answer** inline for open questions and **Edit answer** for existing answers. Offer an expanded Markdown editor.
- **IDEA-07g · Preserve** — Keep unfinished answers across navigation and restarts. Ctrl+Enter saves and Escape leaves editing with the draft intact. Respect configured shortcuts. Never overwrite edits with late results.
- **IDEA-07h · Advance** — **Save & next** moves to the next unanswered question only after a successful save. On error, retain input and focus.
- **IDEA-07i · Choose** — Support yes/no, single choice, multiple selections, numbers, ranges and free text. Allow custom alternatives and written exceptions alongside selections.
- **IDEA-07j · Compare** — Label AI recommendations, explain trade-offs and show alternatives and evidence. A recommendation alone selects no human answer.

### Research and return

- **IDEA-07k · Configure** — Offer **Research** with provider, model, context, repository access, documentation, prior research and additional instructions. Respect permissions and capabilities. **Quick research** uses visible saved defaults.
- **IDEA-07l · Link** — Keep each attempt linked by question ID to the exact discussion, Turn and reply, with provider, time, status and evidence. **View response** and **Back to question** restore the relevant selection as agreed in [IDEA-03](#idea-03-discuss).
- **IDEA-07m · Summarize** — Show conclusions, limitations, sources and a link to the full response inside the question.
- **IDEA-07n · Draft** — **Use as draft answer** copies editable wording and evidence. Protect existing drafts before replacement. Keep **Write my own answer** available.
- **IDEA-07o · Confirm** — Only explicit human saving or confirmation resolves a question as answered. Research, extraction and draft insertion leave blockers active.
- **IDEA-07p · Investigate independently** — Offer second opinions across providers in fresh sessions without previous recommendations. Retain all original attempts.
- **IDEA-07q · Compare** — Compare selected responses, assumptions, sources and disagreements side by side. Request synthesis explicitly after previewing scope, model and potential usage. Retain originals and allow further investigation.
- **IDEA-07r · Queue** — Research selected questions in the background. Show queued, running, completed and failed attempts. Respect account availability, known allowance, permissions and concurrency limits. Support serial execution, pause, cancellation and returning later.
- **IDEA-07s · Notify** — Group batch completion in [Inbox](navigation.md#nav-08-inbox-and-account). Show totals and exceptions. **Review results** returns to the batch.
- **IDEA-07t · Reuse** — Search authorized decisions, answers, findings, requirements, discussions and Project documentation locally first where practical. Offer optional AI matching. Let users inspect, use or decline an existing answer before spending more provider allowance.
- **IDEA-07u · Deduplicate** — Offer **Merge**, **Link** or **Keep separate** for possible duplicates. Preserve both histories, evidence and research. Keep old references navigable and resolve conflicting answers or blocker flags explicitly.

### Maintain answers over time

- **IDEA-07v · Connect** — Save a clarification alone or explicitly create or link a decision, finding or constraint. Preview proposed wording before **Save answer and decision**.
- **IDEA-07w · Keep one source** — Reference the authoritative record instead of maintaining independently editable copies. Show linked changes and invite reassessment while preserving earlier revision snapshots.
- **IDEA-07x · Version** — Compare answer versions with dates and downstream effects. Reuse linked decision history and [IDEA-06 impact review](#idea-06-decide) where applicable.
- **IDEA-07y · Reopen** — Retain previous answers, attempts and links. Offer an optional reason and restoration of the previous blocking flag. Flag dependent decisions for review. A warning about outdated evidence alone leaves the answer intact.
- **IDEA-07z · Organize** — Distinguish open, answered, deferred, duplicate and no-longer-applicable questions. Derive researching and awaiting confirmation indicators from actual work and proposals.
- **IDEA-07aa · Defer safely** — Deferring cannot silently remove a blocker. Explicitly keep it blocking, exclude the related scope from this revision or make it optional for this revision. Record the rationale and preserve the original question.

### Check readiness and work through the queue

- **IDEA-07ab · Explain readiness** — Beside **Mark reviewed**, list saved and current revision status, outstanding blockers, changed answers, decision coverage and optional questions. Show all outstanding conditions together. Link each to its question, comparison or corrective action.
- **IDEA-07ac · Assess changes** — Separate administrative changes from material behavior changes. Adding an unrelated optional question alone should not force another save. Surface material changes even when the question was optional.
- **IDEA-07ad · Amend** — Compare saved and current answers alongside affected requirements. Offer manual edits or a targeted amendment for approval. Verify actual coverage before clearing the discrepancy.
- **IDEA-07ae · Discover gaps** — Offer **Find unanswered questions** on demand or optionally during review. Check edge cases, contradictions, errors, offline behavior, accessibility, permissions, persistence, performance, integrations and recovery. Explain why each matters and link affected decisions.
- **IDEA-07af · Protect** — Offer **Track as blocker**, **Track as optional** or **Dismiss**. Respect previous dismissals. AI cannot impose a blocker.
- **IDEA-07ag · Navigate** — Provide searchable Questions with status, type and provider filters, detail panel, evidence, linked decisions and affected requirements. Keep sidebar counts and shortcuts. Count each question once in totals even when activity and blocker indicators overlap.
- **IDEA-07ah · Integrate** — Share an Idea review workspace across Suggestions, Decisions and Questions with access to Specification readiness.
- **IDEA-07ai · Guide** — **Resolve outstanding questions** prioritizes blockers, prerequisite questions, completed research and remaining optional items. Show progress, evidence, alternatives, **Previous**, **Skip**, **Defer** and **Confirm & next**. Resume at the saved position. Skipping leaves the question open.
- **IDEA-07aj · Discuss** — Guide users conversationally through questions one at a time with examples and reasoning. Preview proposed answers, exceptions and remaining blockers. Require explicit individual or reviewed batch confirmation.

### Examples to verify

1. Save Daily Briefing revision 1 with Q-003 unanswered. Research retention, draft “90 days” and confirm. Verify the checklist links to the missing retention requirement. Review its amendment, then add an optional icon question without forcing another revision.
2. Run four investigations with two available slots. Pause the queue, cancel a queued attempt and leave the Idea. Return through one grouped notification. Compare independent replies and verify synthesis leaves the question open.
3. Link “Should imported tasks appear?” to an existing decision. Revise that decision and verify reassessment, original evidence and historical wording remain accessible without a conflicting copy.
4. Defer a blocking email question. Keep it blocking until explicitly excluding email from this revision. Reopen later and inspect the earlier rationale.
5. Leave guided review after 16 of 25 questions with an unfinished answer. Resume, skip one and confirm a conversational batch with an exception. Verify skipped and unconfirmed items remain open.

## IDEA-08 Generate or write

**Today** — First-draft entry requires a completed Turn and a discussion within the byte limit. Opening the active Specification view can [start generation automatically](../../src/renderer/src/components/ideas/useSpecificationGeneration.ts) once discussions are idle. New completed Turns can trigger replacement of an unedited, unsaved AI proposal. Manual edits block generation. The stage model selector and **Cancel generation** are available in the workspace.

**Editor today** — Edit the problem, intended behavior, requirements, constraints, non-goals and evidence. At least one requirement must remain. [The form](../../src/renderer/src/components/ideas/ideaForms.ts) splits criteria at line breaks. Requirements have internal IDs but display position numbers. [Preview](../../src/renderer/src/components/ideas/SpecificationDocument.tsx) groups source messages at the end. [Editor controls](evidence/ideas.md#ideaspecificationtsx)

**Possible problem** — Opening the editor can consume provider allowance before the user chooses a model. A replacement draft can hide useful earlier wording. An authoritative-looking requirement may lack support, and removing one can leave decisions or tickets without coverage.

**Option** — Make generation explicit. Let users write locally, inspect evidence and apply selected AI changes to a protected working draft.

**Your decision** — Approved. Support conversational, document, structured and hybrid workflows. Prioritize writing and refining the same draft with selective AI assistance. Keep proposal acceptance, saving a revision and formal review separate.

### Start a Specification

- **IDEA-08a · Open** — Opening the workspace never starts a provider request. Show creation choices or resume the existing draft.
- **IDEA-08b · Choose** — Offer **Generate with AI**, **Write manually**, **Start from decisions** and **Import existing document**.
- **IDEA-08c · Write offline** — Always allow manual drafting for editable Ideas, including without discussion, a provider, connectivity or quota, after failure and with extensive history.
- **IDEA-08d · Outline** — Locally assemble the objective, decisions, constraints, non-goals and unresolved questions with source links. Leave missing criteria editable and put ambiguous material under **Awaiting organization**.
- **IDEA-08e · Generate quickly** — Offer an explicit **Quick generate** action using visible saved defaults and the chosen source scope.
- **IDEA-08f · Select** — Show the effective provider and model before sending. Allow a per-request choice without changing defaults.

### Review generation inputs

- **IDEA-08g · Preview** — Show contributing discussions, eligible messages, decisions, findings, answered and open questions, rejected alternatives and the base revision. Explain what still blocks formal review.
- **IDEA-08h · Select sources** — **Review sources** exposes inclusions, exclusions and their effect. Preserve choices across chat switches. Excluding a discussion leaves adopted scope intact while respecting restrictions on the original evidence. See [IDEA-03](#idea-03-discuss).
- **IDEA-08i · Respect authority** — Use adopted decisions, confirmed answers, constraints and explicit human corrections within scope. Treat research as evidence. Keep rejected and deferred alternatives outside current commitments, unanswered questions open and unaccepted suggestions separate.
- **IDEA-08j · Resolve conflicts** — Show conflicting records side by side with their sources. Allow unaffected work to continue. Require human resolution of material contradictions before approval.

### Request and apply amendments

- **IDEA-08k · Scope** — Offer complete generation, incremental updates from recent discussions or decisions, and targeted changes for selected text or missing coverage.
- **IDEA-08l · Focus** — Generate one section or suggest acceptance criteria for one requirement. Let users select and edit individual criteria before applying them.
- **IDEA-08m · Protect edits** — Allow requests against the current unsaved draft. Capture the request’s starting version and keep the user’s work recoverable without forcing a save or discard.
- **IDEA-08n · Compare** — Present amendments as a separate diff showing additions, edits, removals and changed links against the starting version.
- **IDEA-08o · Apply** — Accept, reject or edit individual changes. Offer explicit bulk acceptance of non-conflicting changes, review of remaining items and discard of the proposal alone.
- **IDEA-08p · Reconcile** — Detect edits made during generation. For overlapping changes offer **Keep mine**, **Use proposal** or **Compare and merge**. Preserve both versions until resolved.
- **IDEA-08q · Retain** — Never silently replace a proposal, even if unedited. Retain the previous one until explicit replacement or discard.
- **IDEA-08r · Notify** — Count new messages, decisions and resolved questions. Offer **Review changes**, **Update proposal** and **Dismiss**. Optional automatic preparation is off by default and respects provider usage preferences.

### Edit one structured document

- **IDEA-08s · Navigate** — Provide independently collapsible outline and details panels around the editor. Selecting a requirement reveals its evidence, decisions, questions and linked work.
- **IDEA-08t · Switch views** — Offer **Document** for inline editing, **Structured** for fields and relationships, and **Markdown** for direct text editing.
- **IDEA-08u · Synchronize** — Use one authoritative structured Specification. Preserve formatting, unsaved edits, IDs, criteria, evidence and relationships across views.
- **IDEA-08v · Recover Markdown** — Keep incomplete or ambiguous input, explain conversion errors at their location and protect the last valid structure. Never silently drop metadata.
- **IDEA-08w · Separate criteria** — Give each acceptance criterion its own multiline editor. A line break within it stays part of that criterion.
- **IDEA-08x · Organize criteria** — Support drag and keyboard reordering, duplication, deletion with undo, bulk list paste and optional Given/When/Then formatting.
- **IDEA-08y · Verify** — Provide stable criterion IDs such as AC-012, evidence and requirement links. Distinguish an agent’s assessment from automated test results and human verification.
- **IDEA-08z · Identify** — Expose stable requirement IDs such as R-014. Keep IDs through edits, regeneration, reordering and removal of neighboring records.
- **IDEA-08aa · Manage** — Copy links, cite requirements in discussion, search by ID, move between sections, reorder and duplicate with fresh IDs.
- **IDEA-08ab · Restructure** — Support splitting, merging and superseding. Preview where criteria and references move and keep historical links navigable.
- **IDEA-08ac · Undo** — Remove routine unreferenced draft items immediately with **Undo**.
- **IDEA-08ad · Inspect impact** — Before consequential manual or AI removal, show affected decisions, criteria, tickets and Work Items. Offer removal from this draft, replacement, deferral or supersession. Preserve historical revisions and accepted inputs. See [IDEA-06](#idea-06-decide).

### Verify evidence and scope

- **IDEA-08ae · Trace** — Expand a requirement to see related decisions, questions, relevant passages and links to the original messages.
- **IDEA-08af · Attribute** — Distinguish human authorship, adoption, research support, AI proposals, missing evidence and conflicts. Show actual provenance without invented confidence scores.
- **IDEA-08ag · Separate proposals** — Keep AI additions outside agreed requirements until accepted. Flag conflicts with rejected scope and offer rejection, discussion or conflict review.
- **IDEA-08ah · Summarize** — After generation, link counts of supported requirements, additional proposals, conflicts and uncovered decisions to the affected records. Check actual behavior against decisions, beyond the presence of IDs.

### Follow progress and recover

- **IDEA-08ai · Report** — Show provider, model, elapsed time and observable stages such as evidence processing, drafting and coverage checks. Use measured counts when available and indeterminate progress otherwise.
- **IDEA-08aj · Continue in background** — Allow navigation and tab closure while generation continues. Return to the proposal via [Inbox](navigation.md#nav-08-inbox-and-account) with a summary of outstanding issues.
- **IDEA-08ak · Detect changes** — Flag source changes during generation. Identify affected inputs and compare against the latest state before applying results.
- **IDEA-08al · Resume** — Follow [IDEA-04](#idea-04-evidence-budget) for provider-native compaction and checkpoint recovery. Show completed and remaining work. Offer resume, authorized provider handoff, review of incomplete results or manual continuation. Keep partial results clearly unreviewed.
- **IDEA-08am · Stop safely** — Distinguish stopping with progress retained, discarding the proposal and returning to the earlier working draft. Keep original edits safe in every path.

### Templates and exchange

- **IDEA-08an · Customize** — Offer Minimal, Standard feature, UI/UX change, Technical architecture, Integration, Bug investigation and Custom templates. Tailor sections, guidance, questions and checks while retaining common requirements and criteria.
- **IDEA-08ao · Default** — Support Project-level template defaults with a per-Specification choice.
- **IDEA-08ap · Import** — Accept one or more Markdown files, pasted text, authorized Project documents and existing exports. Keep ordinary Markdown parsing local and AI interpretation optional.
- **IDEA-08aq · Map** — Preview sections, candidate requirements, unanswered questions, ambiguous mappings and unconfirmed decisions. Allow correction before importing as a draft.
- **IDEA-08ar · Export** — Offer Markdown, structured JSON, copy as Markdown and copying selected requirements. Select IDs, evidence, decisions, questions, criteria and revision metadata. Preview and exclude sensitive excerpts before sharing. Consider PDF later.
- **IDEA-08as · Publish** — Require explicit repository publication with a path and change preview. Identify the authoritative record and compare external edits before reconciliation.

### Discuss and validate

- **IDEA-08at · Discuss selection** — Open a contextual discussion for selected text or requirements. Explain evidence, explore removal, improve criteria or propose restructuring. Revise the proposal conversationally and review the diff before applying authorized changes.
- **IDEA-08au · Check quality** — Continuously validate required fields, criteria, IDs, references, blockers and missing links locally. Offer configurable or on-demand AI checks for ambiguity, overlap, contradictions, missing edge cases and unsupported assumptions.
- **IDEA-08av · Preserve authority** — Keep AI warnings advisory. Explain each issue and offer improvement, discussion or dismissal. Distinguish confirmed approval blockers from suggestions. Generation and applying edits never grant formal review.

### Examples to verify

1. Open a new Idea offline without a discussion. Write a shortcut requirement and preview it. Create a separate outline from decisions and verify neither action calls a provider.
2. Exclude the future-features chat, switch discussions and generate. Keep an adopted UTC constraint without sharing excluded passages. Flag proposed email delivery against its rejection.
3. Request criteria for R-014, edit the same requirement while waiting and receive a conflicting proposal. Merge one criterion, reject another and verify unrelated sections and the original edits survive.
4. Move a multiline Given/When/Then criterion through all three editor views. Introduce invalid Markdown, recover it and verify AC-012, its evidence and R-014 remain linked.
5. Ask AI to merge two requirements referenced by completed work. Inspect moved criteria, missing coverage and downstream impact. Discard the proposal and verify earlier revisions and Work Items remain unchanged.
6. Close the tab during generation, change a source and encounter quota exhaustion. Return through Inbox, inspect partial work and review sharing permissions before switching providers. Verify stale output cannot overwrite the draft.
7. Import two Markdown files with unconfirmed decisions. Correct the mapping, export selected requirements without sensitive evidence and cancel repository publication at the preview. Verify no file was written to the repository.

## IDEA-09 Save and compare

**Today** — Preview changes the display. **Save draft** validates and creates a numbered revision when content, questions or adopted decision snapshots differ. [Saving](../../src/main/ideas/ideaChanges.ts) rejects a stale base. [Reload](../../src/renderer/src/components/ideas/useSpecificationDraft.ts) can replace local edits.

**Comparison today** — [Compare saved revisions](evidence/ideas.md#specificationcomparisontsx) defaults to the two latest saved revisions. Both selectors allow any saved revision, including the same one twice. The comparison matches requirements by ID, highlights text changes and shows source links. It cannot show the edits a reload would discard.

**Possible problem** — Frequent saves clutter history. A wording correction between the latest two drafts can hide substantial changes since review. The newest draft can differ from what agents are implementing.

**Option** — Save ongoing work locally, deliberately record milestones and compare against the version relevant to the task. Preview loss before reloading or restoring.

**Your decision** — Approved. **Save** persists the working draft. **Create revision** records a historical snapshot. **Mark reviewed** applies to one specific revision. None of these actions changes accepted implementation inputs.

### Save work and create revisions

- **IDEA-09a · Preserve** — Retain immutable numbered Specification snapshots. Keep prior content accessible when later versions are edited, reviewed or restored.
- **IDEA-09b · Separate** — Distinguish crash recovery, the persistent working draft and deliberate historical revisions. Reconnect recovered work once under [NAV-14](navigation.md#nav-14-leaving-a-draft).
- **IDEA-09c · Autosave** — Save the working draft locally by default after a short idle period. Neither autosave nor recovery creates revisions, approves work, starts AI, generates tickets, changes Work Items or publishes externally.
- **IDEA-09d · Save now** — Offer immediate local saving through **Save** and configurable Ctrl+S or its platform equivalent. Switching between editing and preview leaves the save policy unchanged.
- **IDEA-09e · Allow incomplete work** — Preserve unfinished sentences, invalid Markdown, missing criteria and unresolved questions through restart or update. Apply revision validation at creation and review gates at approval.
- **IDEA-09f · Report** — Keep the base revision and Unsaved, Saving, Saved locally with time or Save failed visible. On failure retain edits, offer **Retry** and **Export draft**, and keep newer edits marked unsaved.
- **IDEA-09g · Record** — **Create revision** deliberately records the validated working draft once. Keep the new revision unreviewed.
- **IDEA-09h · Preview** — Before creation show changes since the base, including requirements, criteria, decisions and resolved questions. Offer **Review changes** and **Cancel** without losing the draft.
- **IDEA-09i · Describe** — Allow an optional revision title and description explaining why the change was made.
- **IDEA-09j · Summarize** — Generate local change counts and a fallback title. Request AI wording only through an explicit action.
- **IDEA-09k · Deduplicate** — Avoid duplicate revisions for an unchanged snapshot. Explain when there are no changes to record.

### Choose what to compare

- **IDEA-09l · Label** — Show the working draft and its base, latest numbered revision, last reviewed revision and accepted delivery scope separately. Make each directly accessible.
- **IDEA-09m · Trace execution** — Identify the accepted revision for each Work Item and Run, including mixed revision sets. Flag newer specifications without implying existing work used them.
- **IDEA-09n · Default** — Compare last reviewed with the working draft by default. Without a review, use the latest relevant saved baseline. Fall back to the previous distinct revision when appropriate.
- **IDEA-09o · Choose** — Offer reviewed versus latest, previous versus latest, accepted delivery scope versus working draft, saved versus working changes and custom historical pairs.
- **IDEA-09p · Orient** — Prevent self-comparison, explain when no baseline exists and label the direction explicitly when reversing sides. Distinguish identical content in two different revisions from selecting one revision twice.
- **IDEA-09q · Inspect current edits** — Include the live working draft, even before local saving completes. Show what would be lost and allow reverting one change or section.

### Read the differences

- **IDEA-09r · Summarize** — Pair textual differences with clickable structured counts for additions, changes, removals and movements.
- **IDEA-09s · Follow identity** — Identify moves without content changes. Show split, merge and supersession relationships using the stable IDs agreed in [IDEA-08](#idea-08-generate-or-write).
- **IDEA-09t · Compare records** — Compare criteria individually, exact [decision versions](#idea-06-decide), withdrawals, answer revisions, reopened questions, blocker flags and added or removed evidence.
- **IDEA-09u · Switch layout** — Offer side-by-side, unified and changes-only views. Align corresponding records and allow collapsing unchanged sections.
- **IDEA-09v · Navigate** — Provide synchronized scrolling, previous and next change commands and a current position such as “3 of 12.”
- **IDEA-09w · Filter** — Search differences, filter by change type and optionally ignore formatting-only edits without changing stored content.
- **IDEA-09x · Make accessible** — Pair color with symbols and textual change labels. Support keyboard navigation and meaningful screen reader descriptions.
- **IDEA-09y · Open independently** — Open comparisons in tabs, other groups or floating windows. Keep selected revisions, filters and scroll position local to each view.
- **IDEA-09z · Explain on request** — Keep normal comparisons local. Offer optional AI explanations and follow-up questions about user impact, technical consequences, risks, missing scope and likely follow-up work.
- **IDEA-09aa · Cite** — Link each AI assertion to its underlying changes. Make interpretation and uncertainty visible.

### Restore, reload and resolve conflicts

- **IDEA-09ab · Restore** — Open any revision read-only. **Restore as draft** brings historical content into the working draft based on the latest revision. Retain the origin and intervening history. Create the next revision only on request.
- **IDEA-09ac · Restore selectively** — Restore a requirement, criterion, passage, section, evidence reference, constraint or non-goal while preserving unrelated edits.
- **IDEA-09ad · Assess impact** — Preview affected records, lost edits, conflicts with current decisions and downstream work before applying restoration.
- **IDEA-09ae · Protect scope** — Never automatically restore old approvals, reverse current decisions, reopen questions, alter execution, delete work or update external tasks. Review those effects separately.
- **IDEA-09af · Synchronize** — Share one live working draft across views and windows under [NAV-12](navigation.md#nav-12-two-views-of-one-record). Reflect save results everywhere and record simultaneous requests for the same snapshot only once.
- **IDEA-09ag · Guard** — Detect stale saves and retain local edits. Require explicit confirmation before destructive reload or discard.
- **IDEA-09ah · Preview incoming work** — Show the common base, local changes and newer revision before reload. Offer **Compare**, **Merge changes** and clearly labeled **Discard my changes**.
- **IDEA-09ai · Merge** — Compare base, local and incoming versions. Propose combining independent edits. For overlaps offer **Keep mine**, **Use incoming** or **Edit manually**. Optional AI analysis cannot settle conflicting requirements.
- **IDEA-09aj · Recover** — Preserve a recoverable draft before potentially destructive operations. Respect the recovery window and explicit discard rules in NAV-14.
- **IDEA-09ak · Undo and redo** — Support structural edits, reordering, merges, removals and restoration alongside text edits. Undo a batch of AI amendments as one operation. Undo affects the working draft only.

### Browse history and explore alternatives

- **IDEA-09al · Browse** — Provide a searchable, filterable history panel. Open, open to the side, compare, restore, copy a link or export from each entry.
- **IDEA-09am · Attribute** — Show number, title, description, date, review state, change counts, source selection, parent revision and linked work. Record manual, AI, import or restoration origins and provider, model and method where applicable.
- **IDEA-09an · Reference** — Provide stable revision links and optional milestone labels such as “MVP scope.” Allow comparison by label. Labeling grants no approval.
- **IDEA-09ao · Explore** — Create lightweight named alternatives from a revision or working draft. Preserve their baseline and edit or generate each independently of the main draft.
- **IDEA-09ap · Incorporate** — Compare alternatives with each other or the main draft. Apply selected changes, archive or discard alternatives. Require explicit promotion, review and delivery acceptance before implementation.
- **IDEA-09aq · Preserve provenance** — Preserve exact historical versions of requirements, criteria, decisions, constraints, questions, answers and supporting passages through snapshots or reliable versioned references, subject to privacy, deletion and retention choices.
- **IDEA-09ar · Explain gaps** — Identify unavailable evidence and why it is missing when known. Never silently substitute newer material.

### Connect revisions to delivery

- **IDEA-09as · Compare scope** — Locally compare current requirements with accepted inputs, linked Work Items and Run status. Show missing work, changed scope and relevant commits or pull requests where available. Offer inspection or a proposed follow-up.
- **IDEA-09at · Verify on demand** — **Verify against implementation** explicitly requests investigation of the authorized repository, tests and implementation evidence against the selected revision.
- **IDEA-09au · Distinguish evidence** — Report Work Item completion, agent assessment, test results and human verification separately. Link results back to criteria, requirements and original decisions.
- **IDEA-09av · Scale review** — Offer expedited inspection of clearly editorial changes. Flag behavioral changes, altered criteria, removals and evidence changes for appropriate reassessment. AI classification remains advisory.
- **IDEA-09aw · Review independently** — Retain historical review status. Require explicit human review for each new revision, even when only spelling changed.
- **IDEA-09ax · Retrieve** — Reference exact revisions and requirements in Conversations and agent prompts. Resolve authorized references after compaction and keep the accepted Run baseline distinct from later drafts.

### Examples to verify

1. Save a partially written criterion repeatedly, restart and recover the same draft. Complete it and create revision 4. Verify repeated saves and an unchanged submission produce no extra revisions.
2. With revision 2 reviewed, revision 3 adding offline support and revision 4 correcting spelling, open Compare. Verify the default includes offline support. Switch to previous versus latest to isolate the correction.
3. Move R-004, split R-014 and change one criterion. Inspect each change without color. Restore only that criterion and undo the restoration without altering saved history.
4. Restore revision 3 over a draft based on revision 5. Inspect current decision conflicts. Create revision 6 with revision 3 recorded as its source. Verify revisions 4 and 5, approvals and active Runs are untouched.
5. Recover a stale window with a 90-day retention edit against a 30-day base and a newer 60-day revision. Compare all three, resolve manually and verify the earlier working copy remains recoverable.
6. Compare two alternative briefings. Take only the historical usage requirements from one and undo the batch. Confirm neither alternative changes delivery scope.
7. Ask why reset warnings are missing from a Run accepted against revision 4. Trace their introduction in revision 5. Verify the answer distinguishes a scope difference from an implementation failure.

## IDEA-10 Review specification

**Today** — **Review specification** opens the same workspace as **Open specification**. **Mark reviewed** records a timestamp on the latest saved revision. Unsaved changes, pending drafting, an archived Idea, open blockers, changed questions or an older view can prevent review. [The backend](../../src/main/ideas/ideaChanges.ts) also checks for withdrawn referenced decisions. [Controls](evidence/ideas.md#ideaspecificationtsx)

**Possible problem** — “Reviewed” can mean “I read this” or “start building.” A revision can still carry a review timestamp after its supporting answers change. A new adoption alone can escape the [current stale check](../../src/main/ideas/specificationIsStale.ts).

**Option** — Let users inspect the exact revision and its remaining issues, then explicitly approve it for ticket drafting. Keep all later actions separate.

**Your decision** — Approved. Approval names one immutable revision and authorizes drafting proposals from that scope. It never initiates generation, creates work, publishes or starts execution.

### Enter review

- **IDEA-10a · Open** — Use **Open Specification** for reading and **Review revision 4** for a focused review showing scope, changes and outstanding issues. Neither grants approval.
- **IDEA-10b · Identify** — Pin the Idea, revision, review status, creation date and latest reviewed baseline. Distinguish the working draft and the version already used for delivery.
- **IDEA-10c · Compare** — Default to the [IDEA-09 comparison](#idea-09-save-and-compare) against the last reviewed revision. On first review show the entire scope. Allow full document review at any time.
- **IDEA-10d · Protect** — When the working draft differs, offer **Compare**, **Create revision** or **Keep editing**. Never approve unsaved text or silently substitute an older snapshot.
- **IDEA-10e · Navigate** — Open a pending [Inbox](navigation.md#nav-08-inbox-and-account) request at the exact revision and first outstanding issue. If a newer revision exists, show the difference and require the current review target.
- **IDEA-10f · Resume** — Keep position, filters and unresolved review notes per revision. Leaving review neither grants approval nor discards draft work.

### Check the agreed scope

- **IDEA-10g · Explain** — Show a persistent [readiness checklist](#idea-07-resolve-questions) with counts, plain-language reasons and direct links for all blockers. Keep advisory warnings and optional questions separate.
- **IDEA-10h · Verify** — Check required fields, stable references, acceptance criteria, current decision versions, material answer changes and uncovered adopted scope. An ID alone does not establish coverage.
- **IDEA-10i · Resolve** — Open a linked question or decision beside the affected requirement. Return to the same review point after resolution. Offer a targeted amendment and show which items need rechecking.
- **IDEA-10j · Distinguish** — An optional icon question alone leaves the review available. A changed answer that affects offline behavior requires reassessment regardless of its original classification.
- **IDEA-10k · Account** — Require resolution of mandatory gaps or explicit, reasoned exclusion of the relevant scope. Keep excluded material visible to later ticket drafting. Never silently waive a blocker.
- **IDEA-10l · Advise** — Offer local checks without provider usage. Make AI analysis optional, cite the affected passage and allow dismissal of advice. AI cannot approve or impose new blockers.
- **IDEA-10m · Scale** — Offer changes-only review for editorial updates with a full comparison available. Highlight removals, modified behavior and affected work. Require explicit human approval even for spelling fixes.
- **IDEA-10n · Revise** — Provide **Return to editing** with optional notes anchored to stable requirement IDs. Preserve prior reviewed snapshots and carry unresolved notes forward visibly.

### Approve and hand off

- **IDEA-10o · Confirm** — Use **Approve revision 4 for ticket drafting** with a short summary of included requirements and exclusions. Explain exactly what becomes available. Do not require a second generic confirmation.
- **IDEA-10p · Recheck** — Validate the same revision and material dependencies at submission. Disable duplicate submissions. If another window advances the revision, retain notes and offer comparison instead of transferring approval.
- **IDEA-10q · Record** — Display approval time, reviewer when known and scope in history. Close the matching Inbox request only after success. On failure keep the review open with a retry path.
- **IDEA-10r · Separate** — Offer **Draft tickets**, **View approved revision** and **Return to Idea** after approval. No provider request occurs until requested. A Project is needed later for local creation.
- **IDEA-10s · Reassess** — Preserve historical approval while flagging outdated scope. Explain why new delivery actions need a fresh review. Keep previously accepted work bound to its original inputs.
- **IDEA-10t · Restrict** — Archived Ideas and historical revisions remain inspectable. Explain unavailable approval actions and link to Restore or the current revision as appropriate.

### Daily Briefing walkthrough

1. Open revision 4 from Inbox. Resolve Q-003 with “90 days.” R-014 still says “30 days.” Show both records, amend the requirement and create revision 5. Return to its comparison before approval.
2. Approve revision 5 with a non-blocking icon question open. Verify the approval appears in history, the Inbox entry resolves and no provider request, task or Run starts.
3. Review revision 5 in one window while another creates revision 6. Confirm the old button cannot approve revision 6. Preserve notes and highlight the new changes.
4. Correct a typo. Use expedited review and verify the original approval remains attached to its own revision.

## IDEA-11 Draft tickets

**Today** — Choose a model, generate or cancel. Successful [generation](../../src/main/ideas/IdeaDeliveryService.ts) appends a numbered breakdown draft. Previous and Next move through a carousel. Hover reveals a ticket ID. Edit, finish editing, save and discard are distinct. The list supports up to 100 tickets. [Controls](evidence/ideas.md#ideabreakdowntsx)

**Current mechanics** — **Split** appends a copy with a new ID and “(split)” in its title. **Remove** also removes incoming references to the deleted ticket. [Merge](../../src/renderer/src/components/ideas/breakdownForms.ts) keeps the target title, combines text and links, redirects dependencies and removes self-links.

**Possible problem** — A copy can look like divided work. Removing a prerequisite can make dependent work appear ready. Reviewing one ticket at a time obscures duplicate scope and misplaced criteria.

**Option** — Keep focused editing alongside a searchable outline. Preview how structural operations redistribute work, criteria and dependencies.

**Your decision** — Approved. Treat the breakdown as editable ticket proposals tied to a specific reviewed Specification. Let users draft locally, request AI assistance selectively and inspect every structural change before acceptance.

### Start and organize

- **IDEA-11a · Enter** — Show the source revision, breakdown number and status. Explain that proposed tickets stay inside the Idea until [local creation](#idea-13-approve-and-materialize).
- **IDEA-11b · Choose** — Offer **Write tickets**, **Start from requirements** and **Generate with AI**. Manual drafting works offline. A local outline retains requirement IDs and marks unassigned details for review.
- **IDEA-11c · Configure** — Before AI generation show the provider, model, reviewed inputs, exclusions, prior breakdown and anticipated usage when known. Allow instructions about grouping and independently testable outcomes.
- **IDEA-11d · Scope** — Generate the full breakdown, selected requirements or missing coverage. Preserve unrelated manual edits. Ask for a reviewable proposal when replacing existing content.
- **IDEA-11e · Monitor** — Report stages, cancellation and errors. Keep the last editable version. If source inputs change, identify differences and reject stale application. Do not retry an uncertain write blindly.
- **IDEA-11f · Outline** — List stable proposal IDs such as T-001, titles, unsaved edits, coverage issues and incoming blockers. Show what each ticket blocks. Search and filter without losing selection.
- **IDEA-11g · Navigate** — Keep Previous and Next with position and total. Support keyboard navigation, direct links and opening related tickets beside the selected one. Expose IDs without requiring hover.
- **IDEA-11h · Reorder** — Support keyboard and drag reordering. Preserve identities, links and constraints. Explain that visual order alone cannot make blocked code ready.

### Edit ticket scope

- **IDEA-11i · Describe** — Keep title, objective, exclusions, acceptance criteria, linked requirements and decisions together. Show source excerpts and open the exact reviewed record without losing edits.
- **IDEA-11j · Trace** — Use stable, multiline criteria and trace each to the relevant Specification criterion where applicable. Distinguish shared requirements from duplicated work.
- **IDEA-11k · Refine** — Offer **Discuss ticket**, **Improve criteria** and **Suggest smaller tickets**. Preview changes and evidence, then let users apply individual suggestions.
- **IDEA-11l · Persist** — Keep an incomplete local draft, with visible saving and failure states. **Finish editing** changes the view. **Create breakdown revision** validates and snapshots the proposal. Approval remains separate.
- **IDEA-11m · Protect** — Compare before discard, preserve recoverable edits across navigation and detect stale saves. Apply [working draft and comparison rules](#idea-09-save-and-compare) consistently.
- **IDEA-11n · Limit** — Show current count and the 100-ticket ceiling before adding, splitting or generating. Explain the limit and offer regrouping or explicitly staged scope. Never silently omit excess requirements.

### Split, merge and remove

- **IDEA-11o · Duplicate** — Name the current copy behavior **Duplicate**. Give the copy a new ID, show inherited links and flag overlapping scope until reviewed.
- **IDEA-11p · Split** — Let the user name the resulting tickets and assign objectives, exclusions, criteria, requirements and decisions to each. Flag unassigned or duplicated criteria before applying.
- **IDEA-11q · Route** — For a split, show which prerequisites each result needs, which dependents should wait for each result and whether the results depend on one another. Preserve lineage.
- **IDEA-11r · Merge** — Select the destination by ID and title. Preview retained identity, combined content, redundant criteria, conflicting exclusions and redirected links. Allow editing the merged result first.
- **IDEA-11s · Validate** — Remove duplicate edges and internal self-links introduced by merging. Show any remaining cycle with a repair action. Recompute [coverage](#idea-12-coverage) for the actual result.
- **IDEA-11t · Remove** — Before removing a referenced ticket, show affected dependents and uncovered criteria. Offer reassignment, replacement, deferral or an explicit unresolved gap. Explain the last-ticket restriction.
- **IDEA-11u · Undo** — Treat split, merge, deletion, reordering and grouped AI changes as reversible operations. Restore ticket IDs, ordering, criteria, dependencies and focus together.
- **IDEA-11v · Lock** — After local creation, present the accepted breakdown read-only with links to Work Items. Route future changes through [impact review](#idea-14-change-accepted-scope).

### Daily Briefing walkthrough

1. Open revision 5 and draft T-001 “Collect usage,” T-002 “Show trends” and T-003 “Open briefing.” Inspect the three proposals offline. No Work Item exists.
2. Split T-001 into collection and local storage. Assign rate-limit handling to collection and retention to storage. Verify T-002 waits for storage. Undo and confirm all original links and criteria return.
3. Merge two display tickets with conflicting offline exclusions. Resolve the wording, redirect one dependent and inspect coverage before applying.
4. Remove storage. Warn that trends have lost a prerequisite and retention is uncovered. Undo instead of making trends appear executable.
5. Start selective generation with 99 tickets. If the result would exceed 100, preserve the current draft and expose all remaining scope for regrouping.

## IDEA-12 Coverage

**Today** — Edit requirement and decision references, exclusions, criteria, code blockers and coverage dispositions. **Refresh coverage preview** reads current form values. [Validation](../../src/shared/ideas/ideaDelivery.ts) detects invalid references, cycles and conflicting coverage. Review and creation reject gaps or missing coverage but permit explicit deferrals with reasons. [Controls](evidence/ideas.md#breakdownfieldstsx)

**Possible problem** — A ticket referencing “provider usage” can omit the offline criterion. The preview can lag behind edits. A list of direct blockers can conceal a longer chain or cycle.

**Option** — Recompute coverage and dependencies from the current proposal. Make every missing behavior and invalid relationship navigable.

**Your decision** — Approved. Show what is planned, what is deliberately postponed and what remains unresolved. Separate proposed coverage from delivery and actual verification.

### Inspect coverage

- **IDEA-12a · Trace** — Navigate from [adopted decisions](#idea-06-decide) through requirements and criteria to tickets and back. Flag missing decision-to-requirement links separately from missing ticket coverage.
- **IDEA-12b · Summarize** — Count fully covered, partially covered, uncovered and explicitly deferred requirements separately. Show the total and the denominator. Never present deferral as delivered functionality.
- **IDEA-12c · Inspect** — Expand R-014 to list each criterion, assigned ticket, exclusions and evidence. Show unmatched criteria and let users open the responsible editor with the relevant field focused.
- **IDEA-12d · Share** — Allow a requirement to span multiple tickets. Count it once. Describe each ticket’s contribution and flag potential duplication without assuming shared scope is wrong.
- **IDEA-12e · Distinguish** — A reference establishes a link. Require meaningful criterion assignments or explicit resolution of gaps. Check that exclusions do not contradict stated coverage.
- **IDEA-12f · Update** — Recompute locally after editing fields, adding, removing, splitting, merging, undoing or changing dependencies. Show **Updating** or **Out of date** while pending. Retain manual refresh for recovery.
- **IDEA-12g · Synchronize** — Base approval on the exact saved breakdown and reviewed Specification. Recheck at approval and creation. Never treat an earlier green preview as proof of readiness.
- **IDEA-12h · Repair** — Offer **Link existing ticket**, **Draft missing ticket**, **Edit criteria**, **Record gap** and **Defer** at the affected requirement. Return to the same filtered list afterward.

### Distinguish gaps and deferrals

- **IDEA-12i · Record** — A gap is unresolved work. Preserve its reason in the draft and block approval until addressed. Allow saving incomplete local work.
- **IDEA-12j · Defer** — Require explicit scope, reason and human confirmation. Optionally link a future Idea, date or milestone. Show who deferred it and where to reconsider it.
- **IDEA-12k · Protect** — Resolve conflicting covered and deferred states. For partial deferral identify the exact remaining criteria or split the requirement through a reviewed amendment. Never hide an unresolved part by deferring the whole.
- **IDEA-12l · Reassess** — If a deferral changes an agreed commitment, return to Specification review. Preserve unrelated work and visibly reconcile changes before approving the breakdown.
- **IDEA-12m · Advise** — Use local validation for structure. Offer optional AI checks for missing edge cases and contradictory scope with cited reasons. Suggestions cannot grant coverage or force deferral.

### Understand execution order

- **IDEA-12n · Define** — Explain **Requires code from** as a prerequisite that must be delivered before dependent execution. Keep informational relationships and preferred ordering separate.
- **IDEA-12o · Visualize** — Offer a dependency list and optional graph with direct prerequisites, transitive chains and downstream dependents. Provide equivalent keyboard navigation and text descriptions.
- **IDEA-12p · Explain** — Show why a ticket is waiting, what can run independently and which conditions remain unknown. Distinguish valid planned order from live execution readiness.
- **IDEA-12q · Prevent** — Prevent self-dependencies and duplicate edges. For cycles show the full path, linked endpoints and the exact edge under edit. Offer removal or reassignment without silently dropping constraints.
- **IDEA-12r · Preview** — When replacing or removing a blocker, show every newly unblocked or delayed ticket. Confirm consequential changes and recompute the order.
- **IDEA-12s · Validate** — Group issues by missing scope, invalid references, invalid prerequisites and advisory warnings. **Next issue** opens the precise ticket or coverage field. Preserve position after repair.
- **IDEA-12t · Handoff** — Before review show the included scope, deferral list and prerequisite order. Carry accepted dependencies into local Work Items. Track implementation checks separately from this planning view.

### Daily Briefing walkthrough

1. R-014 requires remaining allowance, reset time and offline fallback. T-001 covers the first two. Show two of three criteria and one partially covered requirement. Link fallback to T-002 and verify the missing criterion clears.
2. With six requirements, cover five and record PDF export as a gap. Approval stays blocked. Explicitly defer export with a reason if permitted by scope. Show five covered and one deferred.
3. Collection must precede storage, which must precede trends. Making collection wait for trends creates a cycle. Show all three links and return to the last edited edge.
4. Remove storage while coverage is open in another view. The earlier preview cannot approve the changed proposal. Undo and verify restored links without an AI request.

## IDEA-13 Approve and materialize

**Today** — Save the breakdown, mark it reviewed and attach a Project for local creation. [The service](../../src/main/ideas/IdeaDeliveryService.ts) prepares linked Work Items and records the batch mapping in one local state update. The accepted breakdown is locked. [The UI](evidence/ideas.md#ideabreakdowntsx) offers **Reconcile local batch**, but the current create handler returns immediately when a batch already exists. It does not inspect or repair missing items.

**Possible problem** — Users may expect an approval to start agents, a local batch to publish externally or a successful retry to repair missing work. The current label can provide false reassurance.

**Option** — Separate approvals from creation and publication. Show the destination, exact changes and durable result. Compare expected links with actual local records before proposing repairs.

**Your decision** — Approved. Explicitly approve one breakdown, then create its local Work Items once. Treat external publication and execution as independent choices.

### Confirm what will happen

- **IDEA-13a · Name** — Show **Approve breakdown 2**, **Create 5 local Work Items** and **Publish externally** as distinct actions with the exact source Specification and Project. Explain which steps are optional.
- **IDEA-13b · Review** — Present included tickets, dependencies, exclusions, outstanding issues and approved deferrals. Link every unresolved blocker to [coverage](#idea-12-coverage). Approval records who approved when known, time and revision.
- **IDEA-13c · Separate** — Approving the breakdown leaves all tickets as proposals. Enable local creation only after review. Allow returning later without repeating approval when the inputs are unchanged.
- **IDEA-13d · Attach** — Allow drafting and review before Project attachment. Before creation, show **Attach Project** or **Create Project**, preserve the reviewed proposal and revalidate the destination on return.
- **IDEA-13e · Preview** — Show Project name and location, IDs, title, criteria, exclusions, prerequisite order and counts for new, already present, blocked and ambiguous items. Distinguish invalid creation inputs from valid tickets that will wait for prerequisite code.
- **IDEA-13f · Inspect** — Expand a ticket to inspect the accepted problem, behavior, constraints, non-goals, linked requirements, decisions, execution methods and blocker mapping. Explain the effect of inherited settings.
- **IDEA-13g · Validate** — Check the current reviewed revisions, access, available Project, reference validity and input size before writing. If a ticket carries too much context, link to splitting or narrowing it without silently dropping evidence.
- **IDEA-13h · Confirm** — Use one explicit count-and-destination action after preview. A zero-change preview offers **View existing work**. Avoid repeated confirmations for the same intent.

### Create once and report results

- **IDEA-13i · Bind** — Use stable breakdown and ticket identities for creation. Recheck the reviewed inputs and destination at commit. A changed destination invalidates the preview.
- **IDEA-13j · Create** — Persist the local batch and its ticket-to-item mapping together. Preserve criteria, exclusions, accepted input versions, execution methods and prerequisite links. Do not start planning or implementation.
- **IDEA-13k · Retry** — Disable repeat submits while pending. Concurrent windows, retries and reopening after an uncertain result must resolve to the original batch where it exists. Never deduplicate by title alone.
- **IDEA-13l · Report** — Show exact counts and linked Work Items in dependency order. Offer **Open Project board**, **View created work** and **Return to Idea**. Explain waiting items and keep their prerequisites navigable.
- **IDEA-13m · Lock** — Keep the accepted breakdown readable and immutable. Link each proposal to its Work Item and back to the reviewed inputs. Route later edits through [IDEA-14](#idea-14-change-accepted-scope).
- **IDEA-13n · Recover** — On failure show whether nothing was committed, the result is unknown or a saved mapping exists. Inspect stored state before retrying. Never infer partial creation from a timeout alone.

### Reconcile and publish

- **IDEA-13o · Inspect** — **Check local batch** compares expected tickets with mapped records. Report intact, missing, moved, inaccessible and conflicting links. A complete batch returns a verified count without writing.
- **IDEA-13p · Repair** — Offer explicit repair only for confirmed missing work or broken links. Show proposed relinks and creations separately. Preserve valid items, IDs, user edits, Runs and blocked relationships.
- **IDEA-13q · Respect** — Distinguish intentional removal from accidental loss. Do not recreate deleted work, replace edited content or attach a similarly titled task without an explicit resolution.
- **IDEA-13r · Verify** — After repair, recheck both directions of each link and dependency. Keep unresolved cases visible. Retrying repair must not duplicate restored work.
- **IDEA-13s · Publish** — Offer [external publication](tasks.md) only as a separate opt-in. Preview authorized destination, outgoing content, existing links and exclusions. Track provider failures independently of local creation.
- **IDEA-13t · Protect** — Never roll back valid local work because publishing failed. Reconcile remote links before retrying uncertain requests. Preserve successful publications and retry only unresolved ones.

### Daily Briefing walkthrough

1. Approve breakdown 2 with five tickets and no Project. Attach Cubit, verify the destination and create five local Work Items. Two wait on prerequisite code. No agent starts and no external issue is created.
2. Lose the response after local commit. Retry from a second window. Open the same five IDs and verify their dependencies. A check reports five intact and zero new.
3. One mapped task is inaccessible and another was intentionally deleted. Show both situations separately. Restore access before claiming loss. Only recreate a deleted item after explicit authorization.
4. Publish three selected tasks to ClickUp. Two succeed and one times out. Preserve all five local items and verify whether the third exists remotely before offering another publication.

## IDEA-14 Change accepted scope

**Today** — **Accepted work** links each Work Item to its accepted revision. [The comparison](../../src/shared/ideas/specificationImpact.ts) checks shared Specification fields and requirements and decisions already included in that input. A wholly new requirement can have no corresponding item. [The UI](evidence/ideas.md#ideadeliverytsx) offers adoption or a follow-up when it detects changes.

**Current mechanics** — [Adoption](../../src/main/ideas/IdeaDeliveryService.ts) replaces input and invalidates earlier plans for unstarted work. A workspace or any implementation Run counts as started. Follow-ups renew the original ticket against the reviewed Specification. Removed referenced records require a new breakdown. The service guards against repeating a follow-up for the same item and revision.

**Possible problem** — An item correctly delivered under revision 5 can look defective under revision 6. Reusing the whole original ticket can repeat completed work. Changes to shared wording can flag many items while a new requirement can escape every individual comparison.

**Option** — Compare the exact accepted inputs against current reviewed scope, account separately for new requirements and preview the smallest safe change for each affected item.

**Your decision** — Approved. A new revision never silently retargets accepted work. Preserve its history, show what changed and let the user choose the response.

### Understand the impact

- **IDEA-14a · Anchor** — Show the accepted Specification, breakdown, ticket, requirement and decision versions beside the current reviewed revision. Open either snapshot through [IDEA-09](#idea-09-save-and-compare).
- **IDEA-14b · Separate** — Allow previewing a working draft’s impact. Clearly mark it provisional. Applying changes requires current reviewed inputs, a valid Project and an active Idea.
- **IDEA-14c · Compare** — Show exact before and after text, criteria, exclusions, evidence changes and shared constraints. Explain which difference triggered the warning.
- **IDEA-14d · Classify** — Distinguish unchanged behavior, editorial changes, changed scope, removed references, new scope without work and uncertain impact. Avoid describing older delivered work as failed solely because requirements evolved.
- **IDEA-14e · Account** — Compare the entire new revision against accepted coverage, including additions missing from every previous ticket. Offer a new breakdown for uncovered scope rather than attaching it arbitrarily.
- **IDEA-14f · Context** — When the objective, repository or shared constraints change, identify potentially affected work under [IDEA-02](#idea-02-context). Explain which records need human assessment. Preserve the earlier context.
- **IDEA-14g · Trace** — Show affected dependencies and downstream plans, Runs, review findings, checks and published tasks. Link to evidence. Keep inferred effects separate from established references.
- **IDEA-14h · Decide** — Offer **Keep accepted scope**, **Adopt reviewed changes**, **Draft follow-up** or **Review new breakdown** as applicable. Explain unavailable actions and record deliberate exceptions with a reason.

### Choose a safe response

- **IDEA-14i · Unstarted** — Preview the exact replacement and changed methods. Identify the plan and estimates that must be reconsidered. Confirm **Adopt and replan** before invalidating prior planning. Preserve historical records separately from the active plan.
- **IDEA-14j · Busy** — While a planning conversation or estimate is active, name it and link back. Allow waiting or returning later. Recheck accepted input and activity before applying any queued intent.
- **IDEA-14k · Started** — Display why a workspace or previous Run protects the original input, even when the board column suggests otherwise. Preserve branch, workspace, accepted instructions and Run history.
- **IDEA-14l · Active** — Notify the user of a material change. Offer inspection and explicit coordination at a safe stopping point. Never inject revised instructions into live execution.
- **IDEA-14m · Review** — Continue evaluating the existing Run against its accepted criteria. Show newer requested behavior separately and offer a linked follow-up without silently changing the verdict.
- **IDEA-14n · Delivered** — For completed work propose only the remaining behavior. Keep the original result, commit links, verification and completion history. Never reopen or revert delivery automatically.
- **IDEA-14o · Removed** — When a referenced requirement or decision disappears, explain the broken mapping. Route to a fresh reviewed breakdown or an explicit replacement. Never silently remove, cancel or relabel work.
- **IDEA-14p · Dependencies** — Check whether follow-ups require earlier code or other new work. Preview dependency changes, detect cycles and retain references to the original batch.

### Apply and verify

- **IDEA-14q · Preview** — Draft a follow-up with the original Work Item, old and new revisions, exact delta, exclusions and testable criteria. Highlight inherited text that would repeat finished work. Let users edit before creation.
- **IDEA-14r · Deduplicate** — Show existing follow-ups and link to ongoing attempts. Repeated creation for the same underlying change must return the existing work. Reassess newer revisions against outstanding follow-ups too.
- **IDEA-14s · Batch** — Group impacted items by safe action. Select individually, preview plan invalidations and follow-ups, leave ambiguous items unresolved and show per-item outcomes after confirmation.
- **IDEA-14t · Recheck** — If the accepted input, current revision, Project or execution state changes during inspection, preserve the proposed response and require a refreshed comparison. Never switch from adoption to follow-up silently.
- **IDEA-14u · Publish** — Preview external changes independently under [external tasks](tasks.md). Updating local scope cannot silently edit a remote issue or trigger an agent.
- **IDEA-14v · Record** — Log source versions, chosen response, rationale and resulting links in the timeline. Trace the chain back to [the decision](#idea-06-decide). Surface outstanding review requests through Inbox and resolve them only when their action is accounted for.

### Daily Briefing walkthrough

1. Revision 5 requires 30 days of usage history. Revision 6 requires 90. For a planned item with no workspace or Run, inspect the plan invalidation and explicitly adopt. Return it to planning without losing the old rationale.
2. Repeat with an active workspace. Preserve the 30-day Run and draft a follow-up for retention, cleanup and tests. Retry and verify a single linked follow-up.
3. Add a new timezone preference unrelated to any accepted ticket. Show it as new scope even if every existing item still matches. Draft a new ticket rather than rewriting the completed launch detector.
4. Remove a referenced email requirement. Route to breakdown review and keep the original historical links. A remote task remains unchanged until separately authorized.
5. Start implementation in a second window during adoption preview. Refuse the stale action, explain what changed and offer a follow-up for explicit review.

## IDEA-15 Archive and return

**Today** — **Archive** and **Reopen** live in the header. [The service](../../src/main/ideas/IdeaService.ts) checks that Idea discussions are idle. [Archiving](../../src/main/ideas/ideaChanges.ts) changes the Idea’s archived flag. Editing, new discussions and delivery actions are restricted. Archived Ideas remain accessible in the [Ideas library](evidence/shell.md#ideasviewtsx).

**Possible problem** — Removing the parent Idea from the active list may look like stopping execution or closing published tasks. Returning months later can hide which draft, revision and work were active.

**Option** — Preview exactly what continues, protect drafts, keep archived records readable and restore context deliberately.

**Your decision** — Approved. Archive organizes the library and makes the Idea read-only. Work Items, Runs, published tasks and historical evidence retain their own lifecycles.

### Before archiving

- **IDEA-15a · Distinguish** — Explain **Close view**, **Archive discussion** and **Archive Idea** separately. Closing a tab only removes a view. [Discussion archive](#idea-03-discuss) preserves Idea visibility and source inclusion. Idea archive affects the parent’s availability for editing.
- **IDEA-15b · Preview** — Show the Idea name, Project, last edited date, latest working draft, reviewed revision and linked work counts. Link directly to outstanding work and active Runs.
- **IDEA-15c · Explain** — Say what remains available, what becomes read-only and what continues independently. Include external tasks, open pull requests and pending approvals when known. Distinguish unavailable status from zero outstanding work.
- **IDEA-15d · Protect** — Persist incomplete drafts locally under [NAV-14](navigation.md#nav-14-leaving-a-draft). If preservation fails, keep the Idea active and offer retry, export or cancel. Never create a revision to archive.
- **IDEA-15e · Busy** — Identify any running Idea discussion, research, generation or pending write. Offer **View activity**, **Wait** or an explicit stop where supported. Recheck after settlement. Never infer permission to stop from Archive.
- **IDEA-15f · Separate** — Do not block archive solely because a downstream Work Item is active. Expose its own lifecycle actions through the linked item. Never cancel a Run, delete a branch or close a remote task as a side effect.
- **IDEA-15g · Confirm** — For significant outstanding work show **Archive Idea and keep work running** with the affected count and **Cancel**. For idle Ideas allow a quick archive with **Undo**.
- **IDEA-15h · Synchronize** — Recheck activity when applying. Reflect archived status across windows, protect in-flight drafts and stop stale views writing through. Keep the current view readable with an archived banner.

### Find and inspect

- **IDEA-15i · Find** — Use the [Archived filter](#idea-01-capture) in the library. Support title, Project and archived-date search or filtering. Show archive time and open-work counts. Offer **Restore** on the row and in the header.
- **IDEA-15j · Navigate** — Keep deep links from decisions, Work Items, Inbox and history usable. Open the archived Idea at the requested record without automatically restoring it.
- **IDEA-15k · Inspect** — Allow reading discussions, comparing revisions, inspecting sources, copying links and exporting permitted material. Explain disabled edits, provider requests and delivery changes with a direct route to Restore.
- **IDEA-15l · Preserve** — Retain decisions, questions, research, alternatives, revisions, batch mappings and source IDs. Respect deletion and sharing restrictions. Missing evidence stays explicitly unavailable.
- **IDEA-15m · Notify** — Keep actionable downstream failures and review requests reachable in [Inbox](navigation.md#nav-08-inbox-and-account). Archiving cannot resolve a blocker or grant approval. Group ordinary updates according to notification preferences.
- **IDEA-15n · Record** — Log archive and restore times. Keep normal library counts distinct from delivery status. A completed project and an archived Idea are independent facts.

### Restore and resume

- **IDEA-15o · Restore** — Use one **Restore Idea** action from the library or header. Return the same Idea and links to active use. Repeated Restore or Undo cannot create duplicates.
- **IDEA-15p · Resume** — Restore the last discussion, selected revision, panel and position where available. Recover pending local edits exactly once. Respect a specific deep-link destination when restoring from that view.
- **IDEA-15q · Fallback** — If the previous discussion, source or Project is unavailable, explain what changed and offer an accessible overview, historical snapshot or reconnection path. Do not silently attach another repository or account.
- **IDEA-15r · Summarize** — Show what changed since archive, including completed or failed work, newly available results, missing dependencies and unresolved [scope changes](#idea-14-change-accepted-scope). Link to the exact affected records.
- **IDEA-15s · Revalidate** — Recheck Project availability, permissions, model availability and stale inputs before new actions. Keep offline drafting and historical inspection available.
- **IDEA-15t · Protect** — Restoring never automatically starts research, retries interrupted generation, restores withdrawn approvals, publishes, creates Work Items or resumes execution. Offer explicit actions after inspection.

### Daily Briefing walkthrough

1. Archive while an Idea research chat is running. Open the busy chat, wait for completion and retry. A separate Work Item is implementing trends. Confirm it continues and the Idea becomes read-only.
2. Follow a failed Run notification back to the archived Idea. Inspect the exact accepted revision, then return to the Run. Neither opening the link nor archiving resolves the failure.
3. Restore after a week. Recover the unfinished draft and last discussion. Show two completed items and one failed check. Verify no provider request or duplicate batch occurs.
4. Archive from another window while local saving fails. Retain the editable draft and explain the failure. Retry, undo the archive and confirm the same Idea identity across both windows.
5. Restore with an unavailable repository. Keep source history readable where permitted and require explicit reconnection before repository-dependent actions.
