# Cubit UX review handoff for an LLM

Read this as a work order. **Use subagents to review and annotate the requested Markdown file.** You are the lead editor. Run the review, reconcile findings, write the annotations into the target file and verify the result in this turn. A plan or a chat-only report leaves the task unfinished.

## Choose the assignment

Use the file, section range and approval instructions in the user's latest request. A named file means the whole file unless the user narrows it. Accept another UX guide or Markdown path outside this directory. When the user supplies a separate reference guide, read it as context and edit the designated target only. Keep this handoff unchanged.

If asked simply to continue Cubit's review, take the first chapter in [README order](README.md#chapters) with unanswered main decisions and review all remaining sections in that chapter. At commit `4a63bc6` this was [execution.md](execution.md), CHAT-01 through CHAT-11 and RUN-01 through RUN-10. Recheck the live files each time. If the requested file cannot be identified uniquely, ask for the path.

Example assignments the user can give with this file:

- “Use this handoff on `docs/ux-review/tasks.md`. Review the whole file with subagents and annotate proposed changes for my review.”
- “Use this handoff on `docs/ux-review/execution.md`, RUN-01 through RUN-10. I authorize you to accept and annotate your recommendations for this range.”
- “Review `docs/new-workflow.md` against the approved Cubit UX decisions. Annotate that file only and leave my decisions blank.”

## Delegate before reviewing

1. Read the applicable repository instructions, check the branch and working tree, and inventory every in-scope heading and stable ID. Preserve existing edits and user-written decisions. Cubit's review branch is `docs/ux-flow-review`. Use the correct checkout without resetting, switching away from unrelated work or overwriting local changes.
2. **Actually launch at least two subagents in parallel** using the host's native delegation tools. Assign every target ID to a named reviewer. For large chapters split contiguous groups by flow. For a single section use two independent perspectives on the same section. If capacity is limited, run assignments in waves. If delegation is unavailable, state that explicitly and label any solo review accurately.
3. Give each subagent the target path, IDs, repo location, source revision, relevant prior decisions and the user's exact approval scope. Require read-only investigation and proposed Markdown returned to you. Keep one writer for shared files. Subagents must not edit, publish, message others, file tickets or recursively delegate.
4. Use the briefs below. With two agents, assign the first two briefs and perform the third yourself. With additional capacity, assign a separate consistency reviewer or additional flow reviewers. Track uncovered IDs, wait for every result and reassign incomplete ranges.
5. Check disputed claims against the implementation yourself. Merge the strongest supported findings, remove duplicates, resolve terminology and edit the requested file. Preserve uncertainty where evidence is incomplete. Never settle a product disagreement by counting agent votes.

### Brief A — Current behavior and evidence

Trace each assigned interaction from entry point through renderer, state, preload or IPC, main process, persistence and external effects as applicable. Read the handler and the receiving operation. Record prerequisites, exact labels, click, hover, keyboard, focus, disabled controls, loading, success, failure, cancellation, retry and return path. Check what survives navigation, multiple windows and restart. Identify which source or test supports each material claim. Distinguish observed runtime behavior, source inference and unverified assumptions. Return concrete Markdown for **Today**, trace links and discrepancies.

### Brief B — User experience and alternatives

Walk the same flow as a first-time user and an experienced user. Identify what works well enough to keep, what technically works but misleads, and what actually fails. Explain the user's expectation, actual result and consequence. Recommend specific labels, defaults, transitions, undo, recovery and accessibility behavior. Include concrete examples, trade-offs, alternatives where meaningful and testable scenarios. Return proposed annotations with stable IDs. Do not speak for the user.

### Brief C — Consistency and downstream effects

Compare proposals with earlier decisions, shared controls and related workflows. Check permissions, data ownership, parsing, caching, network requests, provider usage, remote writes and duplicate prevention where relevant. Identify backend prerequisites independently from visible behavior. Flag contradictions, unsupported claims, overlooked working interactions and missing IDs. Return precise cross-references, unresolved questions and fixes.

## Follow the user's review style

- Use [Ideas](ideas.md#idea-09-save-and-compare) for depth and [the walkthrough](interactions.md) for action-level coverage. Follow links by destination and heading because walkthrough IDs can differ from chapter IDs. The [source map](evidence/files.md) and [evidence limits](README.md#evidence-and-limits) are starting points. Verify current code before making claims. If a different guide lacks code access, label the documented behavior and what still needs verification.
- Cover the full journey, including ordinary working interactions, hidden options and edge cases. For integrations explain when Cubit fetches data, which account or model it uses, what is cached, what triggers refresh, how stale or missing values appear and what happens after partial failure. Avoid live writes or paid requests just to investigate.
- Write short editable sections with concrete examples. Carry one familiar scenario, such as Daily Briefing, through the flow. Show exact before and after states, what the user sees next and what stays unchanged. Explain first in plain language, then give individually addressable proposals and verification steps. Match complexity rather than padding to a fixed number of recommendations.
- Preserve the target's heading structure, links, IDs, language and human annotations. For a differently structured guide, add local subsections beside the relevant behavior. Give unnumbered sections a consistent unused prefix. Never renumber existing entries or duplicate anchor IDs.
- Explain dependencies that may require application logic changes. Keep this task to documentation unless the user separately requests implementation, issue creation, commits or publication.

## Write in place

Use the existing format where present. Adapt this example for each flow. Replace every placeholder before finishing.

```markdown
## AREA-01 Descriptive flow title

**Today** — Starting state → action → visible outcome → saved or external effect. [Trace](relative-source-path)

**Possible problem** — Explain the concrete mismatch or risk. If the interaction works well, explain why it should be kept.

**Option** — Describe the proposed user experience and consequential trade-offs.

**Your decision** —

### Recommendations for review

- **AREA-01a · Keep** — State the working behavior to preserve.
- **AREA-01b · Change** — State the exact action, feedback, failure handling and recovery.

### Examples to verify

1. Start with a realistic record, perform the action and check both the screen and saved state.
2. Interrupt the operation or repeat it from another window. Verify recovery and absence of duplicate effects.
```

**Approval rules**

- An instruction to review and annotate authorizes writing recommendations. Leave **Your decision** blank for unanswered items unless the user explicitly accepts the recommendations or delegates acceptance for that scope. Prior blanket approval for Ideas applies to Ideas only.
- Where approval is explicit, fill in **Your decision** with a concise outcome, use approved subpoints and record all exceptions. Preserve the difference between approved future behavior and what ships today. When only some recommendations are accepted, name their IDs and leave the rest visibly open.
- If the user asks for an explanation only, explain in chat and wait for approval before editing. If they ask to review and annotate a whole chapter, complete the chapter without pausing for every section.
- Cross-link earlier decisions rather than copying them over unrelated open questions. Update corresponding walkthrough notes when included in scope. Never mark a new main decision answered merely because another chapter constrains it.

## Carry forward relevant decisions

Check the original wording before applying these reminders.

- [FLOW-05](journeys.md#flow-05-deliver-locally-or-through-github) sets local merge or GitHub delivery per Project. Adding a remote does not change it.
- [ITEM-04](projects.md#item-04-board-movement) allows assisted and imported card moves and reordering. Preserve user override of evidence-based import suggestions. Check which downstream effects are still open.
- [Navigation](navigation.md) governs Inbox resolution, shared drafts, safe recovery, panel focus and VS Code-style shortcut conventions under NAV-08 and NAV-12 through NAV-16.
- [IDEA-03](ideas.md#idea-03-discuss) governs context and research. [IDEA-04](ideas.md#idea-04-evidence-budget) defaults to automatic provider-native compaction. Backend work is tracked in [#142](https://github.com/Vistula-Dev/cubit/issues/142). Verify implementation status separately before claiming it shipped or creating duplicate tickets.
- [IDEA-09 through IDEA-15](ideas.md#idea-09-save-and-compare) distinguish saving a local draft, creating a revision, approving scope, creating local work, external publication and execution. Preserve accepted Run inputs. Archiving an Idea leaves downstream work alive.

## Verify and report

1. Match the final file to the original assignment list. Account for every ID, verify unique subpoints, relative links and anchors, and check that all original human text and out-of-scope decisions survive.
2. Run `pnpm exec prettier --write` explicitly on every changed Markdown file in Cubit. Inspect `git diff --check`, the diff and `git status --short`. Inspect any new untracked file directly as well. Run only checks relevant to the changes.
3. Report the edited paths, section ranges, main decisions answered, proposals still awaiting review, significant findings and evidence limits. State which subagent assignments completed and what you verified yourself. Distinguish local edits from committed or pushed work.
4. For Cubit progress, count nonblank **Your decision** entries in the nine chapters listed in the README. Count each section once. Keep walkthrough **Your notes** separate. Exclude examples, handoffs, evidence files and lettered subpoints. At `4a63bc6` the snapshot was 60/155 main decisions and 40/185 walkthrough notes. Recount after edits and identify the next open section.
