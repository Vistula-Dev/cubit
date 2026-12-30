# GitHub Issues task source

GitHub Issues uses the shared GitHub CLI account, without storing another token. Sign in under Settings → Integrations, then open a Project's settings and load its GitHub repository remotes. Select and save the repositories that should supply Issues. Read access is sufficient for browsing and importing; publication and edits require the corresponding GitHub permissions.

A Project can use both ClickUp and GitHub Issues alongside local Work Items. Each Work Item has at most one authoritative External Task. Issue repositories are independent of the Project's PR repository: an `upstream` remote can supply Issues while branch publication uses another remote. This does not add fork-to-upstream PR publication.

## Browse, import, link, and publish

Use Browse and import Issues in Project settings, or open the dropdown beside New Work Item on the board and choose From GitHub. Import options appear only for connected task sources available to the Project and current account. The browser supports repository selection, paginated search, open/closed filtering, and an Assigned to me filter. Issues already linked to any Work Item, including archived ones and those in other Projects, are marked Imported and cannot be selected until they are unlinked. A number or Issue URL from the selected repository is an alternative. Every import requires a preview and explicit acceptance of external metadata authority; it creates one draft and starts no agent. Linking from a local Work Item uses the same browser and preserves accepted local scope. Issues need not be assigned to the current account.

Publication reuses the reviewed ClickUp workflow, including publishing multiple local Work Items, persistent operation intents, and reconciliation after an uncertain create. Cubit never blindly retries an uncertain publication or deletes remote Issues to compensate for partial batch failures. Reconcile publication searches for the Work Item marker, including closed Issues; a verified canonical task identity can resolve an uncertain operation manually. GitHub identities use `<repository-id>_<issue-number>` internally, preventing collisions between repositories and trackers.

Linked Work Items support explicit uploads of title, body, open/closed state, assignees, and labels. Priority, due dates, parent/sub-Issue publication, and GitHub Projects are outside this integration. Shared metadata remains authoritative in GitHub; accepted scope and execution remain in Cubit. Changed remote bodies become pending scope proposals. Closing an Issue never accepts or completes local development work.

## Refresh and progress labels

Cubit sends the configured progress label right after a linked Work Item changes stage. A failed update stays in the timeline and waits for Try again. Manual refresh remains available. There is no automatic import, startup polling, periodic background sync, or closed-app service. Failed reads preserve known values and never imply deletion. Assignment changes require a Keep working or archive decision; execution revalidates account and Issue identity, at most once every 30 seconds for follow-up Turns on the same Work Item. Repository transfers and disconnected destinations cannot silently retarget work. Unlink preserves local work and association history.

Optional per-repository mappings select existing labels for Planning, Implementation, Review, and Completed. Saving mappings authorizes writes on Work Item stage changes and during manual refreshes. Unmapped stages and unrelated local edits do not send anything. A mapped update removes other currently configured progress labels and preserves unrelated labels. It does not close or reopen the Issue. Concurrent label changes retain a conflicting command rather than overwriting the remote labels. Failed edits retain durable pending commands for review, retry, or discard. Removing a repository preserves linked Work Items and history.

New PR description previews include an editable `Closes <full Issue URL>`. Existing PR bodies are untouched. GitHub's closing behavior depends on its merge and target-branch rules; Cubit does not directly close the Issue when its Work Item completes. See [GitHub's closing-keyword documentation](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue).

## Verification and limits

- Focused service coverage: `node --test tests/main/integrations/github/githubIssues.test.ts tests/main/integrations/clickup/clickup.test.ts tests/main/integrations/clickup/clickupPublication.test.ts tests/main/integrations/github/pullRequestDescription.test.ts`.
- UI journey: build, then `pnpm exec playwright test e2e/taskSources.spec.ts --grep "GitHub Issues real-service"`. It uses the real service and persistence with a fake GitHub CLI transport.
- Live account permissions, notifications, Markdown round trips, and merge-triggered Issue closure require acceptance testing with a disposable repository.
- GitHub search is eventually consistent and exposes at most 1,000 results per query; narrow the query for larger repositories.
- Edits use a fresh read, compare their reviewed baseline, and write only changed fields. GitHub does not provide an atomic Issue-edit precondition, so a remote change between the final read and write can still race.
- This integration supports github.com remotes. Automatic import, bulk import, GitHub Projects, and fork-to-upstream PR publication remain deferred.
