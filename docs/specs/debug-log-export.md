# Diagnostic reports and Work Item debug export

Status: approved by the user on 2026-11-06.

Source: [Add debug log export](https://app.clickup.com/t/869fmd3xe).

## Intent and agreed requirements

Support bug reporting and remote debugging through automatic local evidence capture.
Manual export of one Work Item is a secondary entry point.

- Capture crashes, unexpected shutdowns, unexpected app errors, and failed Runs.
  Exclude cancellations and input validation errors.
- Keep reports local. Offer export on the next launch; the user controls sharing.
- Include app/version/error details and the running and last viewed Work Items,
  deduplicated when they are the same. Without a relevant Work Item, capture an
  application-level report.
- Include Work Item name, description, timeline, linked Conversations, plans,
  saved Git changes, and review evidence. Preserve Conversation/Run relationships.
- Include current Git changes when available. Missing workspaces or failed
  collection leave explicit missing-evidence markers without losing saved evidence.
- Include attachment names/types only, without binary contents.
- Automatically redact recognizable credentials, email addresses, and local user
  paths throughout reports. This is best effort, not a guarantee of removing all
  sensitive free-form text or code.
- Allow capture during active Runs. Mark in-progress snapshots: saved activity may
  lag the agent and Git changes may move during collection.
- Retain the latest 10 automatic reports; group repeated identical errors.

## Approaches

Manual export alone cannot serve the main crash-reporting need. Automatic upload
would remove a sharing step, but the user chose local capture and explicit export.
The selected approach combines local automatic reports, next-launch discovery,
and manual Work Item export through one evidence/redaction pipeline.

## Proposed interface

Manual export uses a tooltip-labeled Phosphor icon in existing Work Item actions.
Show a brief best-effort redaction notice, then a native Save dialog for JSON.
Disable the action while preparing that export. Cancelling leaves data unchanged.

Builder proposal: add a Diagnostics section to Settings listing retained reports
with time, failure summary, repeat count, and Save/Delete actions. A next-launch
notice for new reports opens this section; dismissal keeps the reports. Do not
interrupt active work with a dialog for every automatic report. Advise reviewing
reports before sharing. Match existing Mantine controls and theme colors.

## Capture and recovery

The main process owns report capture, redaction, storage, retention, and export.
The renderer reports its last viewed Work Item and unexpected renderer errors
through validated commands, so context survives a renderer crash.

Capture Electron renderer-crash reason/exit code when available. Use a session
marker to detect unclean exit on next launch, capturing previous saved evidence
before startup recovery modifies interrupted Runs/Conversations. Normal shutdown
must not produce a report; deduplicate a captured crash and its next-launch marker.

Capture main-process errors best effort while preserving safe shutdown behavior.
Hard kills, power loss, and native crashes may only yield an unexpected-shutdown
report next launch. Do not claim an exact cause or stack trace when unavailable.

Capture must not fail the original operation, recurse on reporting errors, wait
for active Runs to finish, or delay shutdown indefinitely. Bound evidence collection
and explicitly mark omitted/truncated sections. A diagnostics failure remains
visible without triggering another diagnostic report.

## Format, privacy, and retention

Use human-readable, versioned JSON with identity, trigger, capture time, app/platform
versions, error details, repeat information, snapshot state, Work Item evidence,
and collection/redaction limitations. Preserve relationships by IDs.

Do not collect environment variables, provider credentials, unrelated Work Items,
or unrelated project files. Apply shared redaction to structured secret fields and
all collected text, including stacks, commands, diffs, titles, descriptions, and
attachment metadata. Mask recognizable credentials, emails, and user paths
consistently. Persist only redacted reports and export the sanitized representation.
Do not alter authoritative Work Item or Conversation records.

Builder proposal: group repeats within one application session by error category,
normalized error identity, and relevant Work Item IDs. Retain the first evidence
snapshot, increment count, update last-seen time, and retain the 10 most recently
seen groups. Distinct errors/affected Work Items stay distinguishable. Manual
exports do not consume automatic-report retention slots.

## Scope and builder decisions

Use existing Electron/persistence/evidence facilities and installed dependencies.
No new packages without permission. No automatic delivery, attachment binaries,
native memory dumps, import support, compatibility layer, or general logging
platform in this change.

The builder may settle file organization, schema field names, filenames, collection
timeouts/size limits, and exact redaction patterns. Truncation must be explicit.
The proposed Settings UI and grouping details require approval with this spec;
they are not earlier user decisions.

## Verification

- Manual export includes the selected Work Item evidence and current Git snapshot.
- Automatic triggers capture relevant context; startup retains pre-recovery evidence.
- Clean shutdown, cancellation, validation, and reporting failures do not create
  spurious reports or reporting loops.
- Partial collection and missing workspaces produce useful, explicitly partial reports.
- Credential/email/user-path fixtures are absent from stored and exported reports,
  including nested free-form evidence and diffs.
- Repeat grouping, retention, Save/Delete, and next-launch notice work without
  network transmission.
- Run focused affected tests, type/lint checks, UI checks as appropriate, and
  explicit Prettier on every changed file.

After approval, create the feature branch from updated dev and open a PR targeting
dev after implementation and verification. Do not merge as part of this request.
