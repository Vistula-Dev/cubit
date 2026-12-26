# ClickUp and GitHub Issues from connection to delivery

[Flow map](README.md) · [clickup](evidence/clickup.md) · [github](evidence/github.md) · [taskSources](evidence/taskSources.md) · [shell](evidence/shell.md)

Trace [ClickUp requests](../../src/main/integrations/clickup/ClickUpClient.ts), [Issue requests](../../src/main/integrations/github/GitHubIssuesClient.ts), [shared reconciliation](../../src/main/integrations/taskSources/TaskSourceService.ts) and [publication](../../src/main/integrations/taskSources/TaskSourcePublication.ts). A Project can use both sources. A Work Item can have only one authoritative external task. Repository publishing is [separate](github.md).

## TASK-01 Account scope

**Today** — Settings → Integrations accepts a personal ClickUp token. Connect checks the account and encrypts the saved token locally. Disconnect is an account action. GitHub Issues uses the GitHub CLI identity. Project bindings reference account IDs. [Trace](evidence/clickup.md#clickupaccountsettingstsx)

**Possible problem** — Switching identity in one place can make multiple Projects appear disconnected. A token decryption error can resemble a revoked account.

**Option** — Before disconnect or replacement show affected Projects and pending edits. Offer re-entry for local credential errors and distinguish remote denial.

**Your decision** —

## TASK-02 Connect Lists

**Today** — Project settings → ClickUp → Add List accepts numeric IDs and supported HTTPS List links, split on whitespace or commas. Duplicate IDs collapse. A bad entry invalidates the batch and the parser limits it to 50 unique Lists. Load resolves remote List data and available statuses. [Trace](../../src/renderer/src/integrations/clickup/parseClickUpLists.ts)

**Possible problem** — A single Space or task link can block a long paste without identifying which entry needs correction.

**Option** — Show one row per parsed input with resolved name, account and error. Retain the valid subset for retry and confirm the final set.

**Your decision** —

## TASK-03 Remove a List

**Today** — The table shows name, ClickUp ID and imported count. Remove opens a confirmation with an error path. This changes the Project binding while account access and existing task history have separate lifetimes. [Trace](evidence/clickup.md#clickupprojectliststsx)

**Possible problem** — The count alone cannot show whether active work or unsent edits are affected.

**Option** — Open an affected-item list with choices to retain, reroute or cancel. Explain the next refresh result for each affected item.

**Your decision** —

## TASK-04 Connect Issue repositories

**Today** — Load repository remotes, choose Issue repositories and review affected linked Work Items before saving a disruptive change. Progress labels, Import Issue and Export Work Items are separate sections. Repository PR setup has its own binding. [Trace](evidence/github.md#githubissuesprojectsettingstsx)

**Possible problem** — A successfully configured PR repository does not guarantee an Issue import choice.

**Option** — Show two independent connection indicators on the board. Offer reuse of the detected repository with explicit confirmation of each capability.

**Your decision** —

## TASK-05 Map progress

**Today** — Each List or Issue repository maps Planning, Implementation, Review and Completed to available statuses or labels. Clearing a row means no automatic update. Save requires an account and changed values. Mappings authorize writes when matching development events occur. [Trace](evidence/taskSources.md#listsyncfieldstsx)

**Possible problem** — A remote business status can look like the Cubit lifecycle. A manual drag or stage transition may have external consequences users have forgotten.

**Option** — Preview the precise outbound update beside each event, show intentionally unmapped rows and record applied, skipped or failed writes in the timeline.

**Your decision** —

## TASK-06 PR comment fallback

**Today** — ClickUp’s PR comment fallback applies to all Lists in a Project and is included with mapping saves. It is off for native linking. Comments can notify watchers and assignees. [Trace](evidence/clickup.md#clickupprojectsettingstsx)

**Possible problem** — A control near one List can look List-specific. Native linking and posting a comment have different audiences.

**Option** — Move fallback to a Project-wide section with a sample comment, audience warning and separate Save. Show a receipt per PR.

**Your decision** —

## TASK-07 Import a ClickUp task

**Today** — Choose From ClickUp on the board or the Project import control. Enter task URL or ID, load a linking preview, review remote fields and acknowledge ownership before confirming. The client requests Markdown description and verifies returned task identity. [Trace](evidence/clickup.md#clickuptaskimporttsx)

**Possible problem** — Load can be mistaken for import. A pasted task may sit outside the expected Lists or already be linked.

**Option** — Name the steps Find, Review and Create linked Work Item. Show List, target Project and any existing local record with an Open action.

**Approved for global Search** — ClickUp tasks are discoverable in the optional external scope before import. [NAV-07m](navigation.md#nav-07m-external-search)

**Your decision** —

## TASK-08 Find an Issue

**Today** — Select a connected repository. Filter by state, Assigned to me and query or enter an Issue number or URL directly. Search pages have 30 results and a 1,000-result ceiling. Previous and Next respect bounds and loading. Imported rows are disabled. Direct lookup checks Issue identity. [Trace](evidence/github.md#issuebrowsertsx)

**Possible problem** — A hidden page ceiling or disabled duplicate can look like missing work. The same number exists in many repositories.

**Option** — Keep owner/repository visible in results, distinguish no matches from capped search and link imported rows to the Work Item.

**Approved for global Search** — GitHub Issues are discoverable in the optional external scope before import. [NAV-07m](navigation.md#nav-07m-external-search)

**Your decision** —

## TASK-09 Import versus link

**Today** — Board import creates a linked item. From a local Work Item, existing ClickUp ID or Issue browser targets that item. Preview requires acknowledgement that the source owns shared content and metadata. Cubit retains execution and accepted scope. [Trace](evidence/taskSources.md#publicationcontrolstsx)

**Possible problem** — Local prose may be displaced, and accepted scope can differ from the latest remote description.

**Option** — Show local and remote text side by side, highlight fields that will change and offer to copy the local version. State which execution input remains frozen.

**Your decision** —

## TASK-10 Board refresh

**Today** — Source-specific buttons request Project refresh. ClickUp discovery gathers selected Lists for the account across Projects, pages assigned tasks including closed ones, deduplicates task IDs and retains List membership. The service reconciles linked items and reads missed links individually. GitHub Issues refresh reads linked Issues. Discovery here does not create every assigned task. [Trace](../../src/main/integrations/taskSources/TaskSourceService.ts)

**Possible problem** — Users may expect an import-all operation or assume a button reads only this board. A partly successful scan can leave mixed freshness.

**Option** — Label Refresh linked tasks, disclose cross-Project discovery and report scanned, updated, inaccessible and deferred counts. Offer a separate assignment browser if desired.

**Your decision** —

## TASK-11 Freshness and limits

**Today** — Opening a source surface reads Cubit state. A single-item refresh is scoped separately from a board request. The UI flags sync age over five minutes on a minute clock. ClickUp uses a 20-second request timeout, a local 60-request minute budget and a reserve at ten remaining. Issues uses a 45-request minute budget. Rate limits can defer further reads. [Trace](evidence/taskSources.md#tasksourceworkitemtsx)

**Possible problem** — A minute clock can suggest automatic synchronization. Repeated refreshes may consume the remaining budget without improving freshness.

**Option** — Show last successful read per item and next eligible retry. Keep cached values visible with a stale marker and distinguish a partial board refresh from complete failure.

**Your decision** —

## TASK-12 Edit linked content

**Today** — Title and description use a remote draft. Metadata loads options separately. Status and assignees depend on available choices. ClickUp includes priority and due date. Issues includes labels. Hover exposes metadata detail. Open externally, refresh, upload and discard have distinct busy and dirty constraints. [Trace](evidence/taskSources.md#taskmetadatatsx)

**Possible problem** — This editor resembles blur-saving local fields. Users can leave expecting remote changes already happened.

**Option** — Mark the whole editor “Draft for ClickUp” or “Draft for GitHub”. Show changed fields and the destination next to Upload. Guard leaving with unsent edits.

**Your decision** —

**Related decision** — Default to Keep draft on close. Show unpublished edits on return and require explicit Upload. See [NAV-14](navigation.md#nav-14-leaving-a-draft).

## TASK-13 Conflicts and pending edits

**Today** — Updates use a baseline. Changed remote content can require discarding a draft to reload. Pending edits expose changed title, description, business status, priority, assignees, labels or date with retry and discard paths. The service can retain a draft if the remote saved different content. [Trace](evidence/taskSources.md#pendingchangestsx)

**Possible problem** — Discarding to resolve a conflict can lose valuable local reasoning. A retry may repeat an already applied subset.

**Option** — Present baseline, mine and latest per field. Re-read before retry, skip already applied changes and offer copy or export before discard.

**Related Inbox decision** — Route actionable synchronization conflicts to [Inbox](navigation.md#nav-08-inbox-and-account) and clear them when the source reports resolution.

**Related decision** — Share the pending local edit across Cubit views. Compare competing external changes before upload and preserve the draft on cancellation. See [NAV-12](navigation.md#nav-12-two-views-of-one-record).

**Your decision** —

## TASK-14 Assignment and routing

**Today** — A task can become unassigned, unavailable, outside connected Lists or ambiguous across Projects. Resolution offers destination Project and route, keep when eligible, refresh or local archive. Unavailable blocks Keep. Already archived blocks another archive. [Trace](../../src/renderer/src/integrations/clickup/ClickUpWorkItem.tsx)

**Possible problem** — “Moved” and “lost access” need different responses. Routing can change the repository context of ongoing work.

**Option** — Explain the observed condition, eligible destinations and impact on the current workspace. Require explicit reconciliation when a Run exists.

**Your decision** —

## TASK-15 Unlink

**Today** — Unlink has its own confirmation, busy state, Cancel and error display. It changes local linkage independently of remote task deletion and Work Item deletion. [Trace](evidence/taskSources.md#unlinktasktsx)

**Possible problem** — Users may expect the external task or its prior history to disappear.

**Option** — Preview retained local fields, stopped updates, pending edits and the remote URL. Give a clear post-action route to relink.

**Your decision** —

## TASK-16 Publish local work

**Today** — Choose local Work Items and destination from Project publication or start at a single item. ClickUp can take an optional same-List parent. Preview validates the selection and shows outgoing content. Confirm to create and link remote tasks. Source content limits differ at 100,000 characters for ClickUp and 65,000 for Issues. [Trace](evidence/taskSources.md#projectpublicationtsx)

**Possible problem** — A batch can succeed for some items before another fails. Truncation or formatting changes can alter scope.

**Option** — Show exact rendered payload and size per item, parent, destination and author. Keep per-row results with links and retry only unresolved rows.

**Your decision** —

## TASK-17 Unknown publication outcome

**Today** — When a create response is uncertain, reconciliation searches remote descriptions for a publication marker. ClickUp checks active and archived pages including closed tasks. Issues searches repository Issues. A verified remote ID can be supplied manually. [Trace](../../src/main/integrations/taskSources/TaskSourcePublication.ts)

**Possible problem** — A generic Retry risks duplicate public tasks. A removed marker can make a successful write look absent.

**Option** — Use “Find created task” as the primary action, compare candidates by ID and content, then explicitly confirm any new create.

**Your decision** —

## TASK-18 Idea batches and dependencies

**Today** — Idea delivery distinguishes unpublished and already published items. Publish eligible items, reconcile uncertain ones and inspect ClickUp blocker links. Dependency creation targets missing links and disables once all rows are linked. [Trace](evidence/clickup.md#ideaclickuptsx)

**Possible problem** — A published batch can still have incomplete dependencies. Users may begin work in the wrong order.

**Option** — Separate task creation from dependency completion in the receipt. Link missing endpoints and allow retrying only failed edges.

**Your decision** —

## TASK-19 Scope drift

**Today** — ClickUp proposals can attach changed scope to an Idea or create follow-up work depending on origin. Restore and dismiss are distinct. Pending edits restrict restoration. Idea-level proposals can also be dismissed. [Trace](evidence/clickup.md#clickupscopeactionstsx)

**Possible problem** — Restoring accepted wording can overwrite someone else’s remote edits. Dismiss may sound like rejection of the underlying requirement.

**Option** — Show the diff, direction of each write and resulting record before choosing. Record who resolved the proposal and against which version.

**Your decision** —

## TASK-20 Delivery evidence

**Today** — Expand ClickUp delivery, load a preview, optionally select a business status or keep the current value, then post or cancel. This is separate from stage mapping, dependency linking and PR fallback. [Trace](evidence/clickup.md#clickupdeliveryevidencetsx)

**Possible problem** — Multiple actions can communicate completion to the same people.

**Option** — Show a combined history of automatic and manual updates with destination, content and notification risk. Suppress duplicate evidence for the same delivery.

**Your decision** —
