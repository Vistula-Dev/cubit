# ClickUp Work Item publication implementation plan

**Goal:** implement [task 869fmb3qn](https://app.clickup.com/t/869fmb3qn) on `codex/clickup-work-item-publication`, based on `94adaf7`.

**Spec:** `docs/specs/skills-discovery/issues/04-clickup-work-item-integration.md` and `docs/specs/skills-discovery/03-clickup-publication-and-sync.md`. Personal-use authentication approved in `clickup-authentication-contract.md`.

**Approach:** extend the existing integration, queue, credential encryption, and application persistence. Keep publication intent on its Work Item and confirmed remote metadata/pending commands on its association. No second remote identity map or new dependency. Existing List selection supplies explicit publication destinations. Preserve existing GitHub behavior. Remove polling and remote-to-local scope replacement to meet this ticket's explicit-refresh and accepted-input requirements.

## Implementation checkpoints

- [x] Connection: validate authenticated identity, returned List identity/statuses/permissions, and reviewed destination changes; retain redaction and disconnect lifecycle. Test through `ClickUpService.request` with fake HTTP and real persistence.
- [x] Publication: preview bounded rendered Work Item content and destination/parent; validate reviewed inputs; persist per-item operation identity before creation; serialize overlapping requests; reconcile uncertain marker matches without blind retries; retain partial success. Add focused command tests and typecheck.
- [x] Link/import: preview remote values, explicitly accept metadata authority, reject duplicate/wrong account/destination links; import without an Idea; support unlink while preserving local work and historical publication outcomes. Add focused tests.
- [x] Refresh/edits: preserve local scope/execution, retain remote description proposals, persist approved offline commands with baseline comparisons, read before write and after write, expose pending/conflict/error/freshness states and explicit retry/discard controls. Test malicious content, moves, deletion, disconnect, and races.
- [x] UI/journey: connect existing Work Items and Project import controls to public operations; preview all outbound/linking data, show partial outcomes/manual resolution and scope proposals. Exercise the Electron journey against fake transport.
- [x] Verification and review: Prettier every changed file, lint, typecheck, focused checks and complete suite; run the requested two-axis code review and fix findings. Final delivery is a commit and PR from this branch to `dev`.

## Review focus

- Crashes after remote creation but before saving its ID must not produce a second task.
- A teammate's unrelated field edit must survive a selective outbound update.
- List movement and wrong identities must preserve associations without authorizing writes to a new destination.
- Remote Done/cancelled and malicious description text must never change execution inputs, lifecycle, or workspace.
- Connection failures must retain the last confirmed metadata and approved offline commands across restarts.

## Progress

Baseline: `pnpm exec jest --runInBand tests/main/clickup.jest.ts` — 25/25 pass. Working tree was clean before creating the authentication document. No remote task mutations performed.

Final checks on 28 October 2026:

- `pnpm test`: 142 Node tests passed, one existing test skipped; all 19 Jest suites / 173 tests passed. No failures.
- `pnpm exec jest --runInBand tests/main/clickup.jest.ts tests/main/integrations/clickup/clickupPublication.test.ts`: 37 passed, including the two review regressions.
- `node --test tests/main/integrations/taskSources/publicationDescription.test.ts`: passed (also included in the complete suite).
- `pnpm lint`, `pnpm typecheck`, `pnpm format:check`, and `pnpm build`: passed.
- `pnpm exec playwright test e2e/electron.spec.ts --grep ClickUp`: all three journeys passed, including the real-service/fake-HTTP publication/import/offline-conflict journey and rich-description conversion.
- Changed React component lengths checked against the 50-line limit. Generated journey screenshot inspected.

Standards review found text-state redraws and duplicated metadata conversion; both were corrected and the reviewer confirmed resolution. Spec review found unscoped mapped writes and edit approvals not bound to a remote association. Both were reproduced with failing public-command tests, fixed, and independently rechecked. No outstanding review findings remain.

No live-provider smoke test was run. Personal-use/testing authentication is the approved audience. ClickUp offers no atomic read/compare/write precondition, so a remaining race inside that provider window cannot be prevented; detected conflicts/post-write differences are surfaced. Scope adoption and specification/delivery dependencies remain task 5's responsibility.
