# Diagnostic Reports Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Capture useful, redacted local bug reports and export Work Item evidence.

**Architecture:** A main-process DiagnosticService collects persisted evidence and bounded Git snapshots, sanitizes it, and retains 10 reports in an atomic store. Validated IPC connects manual export, Settings Diagnostics, renderer context/errors, and next-launch discovery. Session markers preserve unexpected-exit context before recovery.

**Tech Stack:** Existing Electron, TypeScript, React, Mantine, Zod, Node filesystem/Git.

**Spec:** docs/specs/debug-log-export.md (approved).

## Global Constraints

- No new packages; no automatic delivery or attachment binaries.
- Main process owns reports; only redacted diagnostic data is persisted/exported.
- Latest 10 automatic report groups, grouped within a session; manual exports separate.
- Explicit Prettier on every changed file. Tests only for affected behavior.

## Review Focus

- Nested commands/diffs and structured fields must not leak recognizable credentials.
- Missing Git/workspaces must preserve saved evidence with explicit limitations.
- Recovery and clean quit must not create duplicate/spurious crash reports.
- Repeated streaming saves of a failed Run must create only one occurrence.
- Reporting failures must not recurse or hide their own failure from the user.

### Task 1: Redaction and evidence collection

**Files:** src/shared/diagnostics.ts; src/main/diagnostics/redact.ts; src/main/diagnostics/collectEvidence.ts; tests/diagnostics.test.ts.

**Interfaces:** redactDiagnostic(value: unknown): unknown; collectEvidence(state, ids, directory): Promise<unknown>. Shared schemas define DiagnosticRequest, DiagnosticReply, DiagnosticReport, DiagnosticAPI.

- [x] Write/run failing redaction tests covering nested fields, text credentials, emails, Windows/POSIX paths, and size truncation.
- [x] Implement bounded recursive redaction without mutating source evidence.
- [x] Test/implement evidence selection and bounded Git collection, including missing workspace, active snapshots, and unrelated-item exclusion.

### Task 2: Local capture, retention, and recovery

**Files:** src/main/diagnostics/DiagnosticService.ts; tests/DiagnosticService.test.ts.

**Interfaces:** initialize(), watch(), capture(trigger, error, ids?), setContext(id), snapshot(), acknowledge(), remove(id), exportWorkItem(id), report(id), closeClean(), captureFatal(error). Constructor accepts persistence, directory resolver, version information, and userData path.

- [x] Write/run failing tests for retention of 10, repeated-error grouping, pre-recovery unexpected exit, clean quit, failed Run transitions, and sanitized disk contents.
- [x] Implement serialized atomic storage and independent session marker; fatal capture uses last saved evidence synchronously without changing exception semantics.
- [x] Subscribe after startup recovery; compare failed Run IDs/statuses so ordinary saves and cancellation do not create reports.
- [x] Verify partial evidence/reporting failures remain explicit and cannot trigger recursion.

### Task 3: Electron lifecycle and validated export

**Files:** src/main/diagnostics/registerDiagnostics.ts; src/main/index.ts; src/preload/index.ts; src/preload/index.d.ts.

**Interfaces:** registerDiagnostics(service, trusted) returns validated request handling; save uses native warning + Save dialog and exports only sanitized JSON.

- [x] Add contract tests for invalid request IDs, oversized errors, and strict payloads.
- [x] Wire startup before provider recovery, renderer crashes before cleanup, unexpected main errors, clean shutdown, and failure-safe UI feedback.
- [x] Expose typed request API with schema validation in both processes.

### Task 4: User interface and renderer context

**Files:** src/renderer/src/components/DiagnosticsContent.tsx; DiagnosticExport.tsx; DiagnosticNotice.tsx; SettingsContent.tsx; src/renderer/src/views/WorkItemView.tsx; src/renderer/src/main.tsx.

**Interfaces:** shared DiagnosticAPI.request; context updates identify the focused Work Item, global error/rejection listeners capture unexpected renderer failures.

- [x] Implement report list, time/summary/repeat count, Save/Delete actions, redaction notice, and explicit errors.
- [x] Add Work Item export icon with preparing state; update viewed context on focus.
- [x] Add next-launch notice opening Settings Diagnostics without interrupting each automatic report.
- [x] Verify types/lint, affected tests, and UI behavior; format every changed file.

### Task 5: Review and PR

- [x] Review the whole change against the approved spec with a fresh reviewer; fix actionable findings.
- [x] Run affected tests and project type/lint/format checks; record results.
- [ ] Commit, push feature branch, and open PR targeting dev with scope and validation.

## Progress

Plan interfaces checked: service consumes Task 1 collection/redaction; IPC/UI consume shared schemas. Work in the requested feature branch in the existing checkout; no worktree migration or dependency installation needed. User approved implementation and PR creation with the spec.

Tasks 1–4 complete. Review findings fixed with regressions: crash-marker durability and reset after renderer recovery; emergency fatal-report isolation from in-flight saves; event-time Work Item attribution; escaped/multiline/serialized credentials and usernames containing spaces. No important review findings remain open.

Verified: 17 focused Node tests (diagnostics, DiagnosticService, resetPersistentState), 4 Electron tests (manual/automatic reports and existing Settings/provider flows), pnpm build (includes both type checks), pnpm lint, pnpm format:check, and git diff --check. Diagnostics screenshot inspected at output/playwright/diagnostics.png (generated, not committed).
