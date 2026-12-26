# From a rough Idea to accepted work

[Flow map](README.md) · [ideas](evidence/ideas.md) · [clickup](evidence/clickup.md) · [conversations](evidence/conversations.md)

Start in [Ideas](../../src/renderer/src/views/IdeasView.tsx), continue in [discovery](../../src/renderer/src/views/IdeaView.tsx), then [break down the Specification](../../src/renderer/src/components/ideas/IdeaBreakdown.tsx). Test with a personal Idea and a Project Idea separately.

## IDEA-01 Capture

**Today** — File → New Idea and Go → Ideas both open the Ideas surface. The sidebar also offers New Idea, recent or grouped lists and expandable groups. Enter a required objective (up to 100,000 characters), optionally provide a title (up to 200 characters) and choose a Project. Omitted titles derive from the description. Editing later requires a title. Existing Ideas open from their rows. Archived Ideas have a separate chooser. [Trace](evidence/ideas.md#ideaformtsx)

**Possible problem** — The creation command and navigation command land in the same place. A returning user may expect a blank focused form.

**Option** — Focus the title on New Idea and preserve browsing position for Go. If a draft exists offer Resume or Start another.

**Approved for global Search** — Global Search includes personal and Project Ideas, their objectives and Specification text. [NAV-07b](navigation.md#nav-07b-local-scope) and [NAV-07c](navigation.md#nav-07c-searchable-content)

**Your decision** —

## IDEA-02 Context

**Today** — Overview exposes objective editing and Project attachment or change. Choosing an existing Project requires available Projects. Create project from Idea requires a completed Turn, no active discussion or pending discovery and an unarchived Idea. It requests suggested defaults, picks a random swatch and starts in new-repository mode. Dismissing retains edits per Idea. After creation, attachment is a second request. If it fails, resubmitting reuses the created ID. [Trace](evidence/ideas.md#ideaprojectcreatortsx)

**Possible problem** — Attaching work to a repository can look like a filing decision while it changes what research can inspect.

**Option** — Show the repository and resulting access before switching. Identify earlier findings obtained under a different context. After partial success replace Create with Retry attachment and link the existing Project.

**Your decision** —

## IDEA-03 Discuss

**Today** — Select an existing discussion from the title menu or start another. Idea discussion is advisory. Use the overview and supporting sections to move between discussion, decisions and specification. Research can start from an individual question. [Trace](evidence/shell.md#ideaviewtsx)

**Possible problem** — The selected discussion looks like the entire evidence base. Starting a new one may be mistaken for clearing history.

**Option** — Name the active discussion and show how many discussions contribute to generation. Return from research to the originating question with the relevant reply selected.

**Your decision** —

## IDEA-04 Evidence budget

**Today** — Discussion size is accumulated in bytes. The warning starts at 80,000 bytes and the limit is 100,000. A first specification needs discussion and an oversized discussion blocks generation. Existing revisions remain accessible. [Trace](../../src/shared/ideas/ideaDiscussionSize.ts)

**Possible problem** — Long research can block the very step it was meant to enable. Opening another discussion does not guarantee a smaller total.

**Option** — Expose remaining capacity before sending and allow selecting or summarizing sources with a preview of excluded evidence. Keep originals accessible.

**Your decision** —

## IDEA-05 Extract suggestions

**Today** — Pick a discovery model and Refresh from discussion. Inspect suggested findings and questions. Keep a finding or discard a suggestion. Adjust a suggested review blocker before tracking the question. Source controls return to evidence. Pending and archived states limit writes. [Trace](evidence/ideas.md#ideadiscussionsuggestionstsx)

**Possible problem** — A generated suggestion, a retained finding and an adopted decision can read as equivalent.

**Option** — Label the three states with verbs and show the source excerpt alongside each. Preserve dispositions when refreshing the same discussion.

**Your decision** —

## IDEA-06 Decide

**Today** — Save finding from a message or add through the decisions area. Adopt, return to unresolved or reject. Decisions, findings to review and rejected findings are grouped separately. Status menus allow reconsideration. [Trace](evidence/ideas.md#ideadialogstsx)

**Possible problem** — A rejected item disappearing from the main group can look permanently lost.

**Option** — Show counts and a short undo action. Link revisions that relied on a decision when its status changes.

**Your decision** —

## IDEA-07 Resolve questions

**Today** — Add question includes a Blocks specification review switch. Enter a human answer, edit an answer in a dialog or research the question. Changed questions can require a fresh saved draft before review. [Trace](evidence/ideas.md#ideasidebartsx)

**Possible problem** — Answering one blocker may leave Review disabled with the reason elsewhere.

**Option** — Place a linked checklist beside Review showing unanswered blockers and changed inputs. Research should propose an answer for explicit confirmation.

**Your decision** —

## IDEA-08 Generate or write

**Today** — Open the specification editor, choose the stage model and generate when eligible. Pending work offers cancellation. Dirty edits prevent generation. Edit problem, intended behavior, constraints, non-goals and repeatable requirements with one acceptance criterion per line. [Trace](evidence/ideas.md#ideaspecificationtsx)

**Possible problem** — A generated document can appear authoritative before anyone checks it. Removing a requirement may affect later references.

**Option** — Mark generated content as draft, show source messages and preview removed references before applying changes.

**Your decision** —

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

## IDEA-15 Archive and return

**Today** — Archive and Reopen live in the Idea header. Archived state disables editing and many generation and delivery actions. Archived Ideas can be revisited from the Ideas list. [Trace](evidence/shell.md#ideasviewtsx)

**Possible problem** — Archiving the parent can be read as cancelling its downstream work.

**Option** — List outstanding linked work at archive time and state what continues. Restore the last discussion and revision on reopen.

**Your decision** —
