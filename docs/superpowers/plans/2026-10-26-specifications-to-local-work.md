# Specifications to local work

**Goal:** Implement [Turn specifications into executable local work](https://app.clickup.com/t/2694726/869fmb3px), using the approved task-3 specification in `docs/specs/skills-discovery/issues/03-specifications-to-local-delivery.md` and its reference specifications.

**Base:** `cb6d6bd` on `codex/prescribed-skill-workflow`. Implementation branch: `codex/specifications-to-local-work`.

**Architecture:** Extend Idea commands and serialized persistence for reviewed breakdowns and atomic batches. Work Items retain immutable accepted inputs; existing Conversation methods and workspace preparation enforce execution and dependency rules. Existing Mantine views expose generation, editing, review, creation, and impact/adoption.

**Constraints:** No new dependencies, tracker subtasks, automatic acceptance, scheduling, agent commits, or publication. Preserve direct Work Items and the single execution slot. Explicitly format all changed files.

## Checkpoints

- [x] Generate specification and ticket drafts through captured native methods; preserve previous artifacts on invalid output, cancellation, or stale input.
- [x] Validate editable requirement-linked proposals, deferrals, and blocker graphs through public Idea commands.
- [x] Review exact revisions and create one atomic, repeat-safe Work Item batch without rebinding discovery or starting execution.
- [x] Carry bounded historical inputs and methods through Planning and Implementation, including fresh sessions.
- [x] Verify prerequisite delivery and Git ancestry on every implementation entry, without fetching or modifying branches.
- [x] Project changed-spec impact; explicitly adopt unstarted inputs, preserve active attempts, and create follow-up work for started/delivered scope changes.
- [ ] Exercise the Electron journey; format, lint, typecheck, focused tests, full suite; review against this fixed base, commit, push, and open a PR.

## Test seams

The approved specification selects main-process public commands/projections/events with real persistence and fake runtime, temporary real Git histories, and Electron user flows. Test one behavioral slice before implementing it, run focused checks at each checkpoint, and the full suite at the end.

## Review focus

Stale approvals and concurrent batch retries; invalid output preserving prior drafts; generation cancelled during a runtime turn; fresh-session method/context retention; code blockers with stale or missing target evidence; specification edits during active work; ordinary/manual Work Items retaining their existing behavior.

## Verification and decisions

- Public-command tests cover exact spec/breakdown revisions, invalid graphs/coverage, concurrent creation, persisted batch replay, stale generation, immutable started scope, adoption, and repeat-safe follow-ups.
- Fake-runtime tests cover cancellation, independent discussion extraction, native methods and repository-local package relocation, session loss, and explicit method restart with preserved historical inputs.
- Temporary Git histories and a fake GitHub client cover live target evidence, required merge ancestry, missing/wrong-target/offline evidence, and existing workspace bases.
- Electron journey passed: discuss, generate/save/review specification, generate/edit/split/remove/review breakdown, attach Project, create/reconcile one batch, navigate to source, adopt reviewed changes, restart/reopen. Screenshot inspected at `output/playwright/specification-local-delivery.png` (ignored).
- `pnpm lint`, `pnpm typecheck`, and `pnpm build` passed. Focused Jest and Node test files passed. Full suite runs at final pre-push verification through the repository's `pnpm check` hook.
- Implementation choice: changed scope in started/delivered work creates a separate follow-up Work Item/attempt. The original workspace, Run, and accepted inputs remain intact. Unstarted adoption resets Planning while retaining history.
- Implementation choice: automatic discovery extraction can run independently of explicit artifact generation; duplicate specification/ticket generation is rejected and cancellation stops the Idea's generators.
- PR target is `dev`: prerequisite PR #56 was already merged there. No dependency or tracker task was added.
- Standards review found one duplicate stored source link; new batches now derive that projection from the accepted input. Spec review found no requirement gaps. The source link remains available for existing standalone associations.
- Immediate cancellation before runtime startup now has a RED→GREEN public-command regression test; the prior durable proposal remains unchanged. The final full-suite pre-push hook remains the publication gate.
