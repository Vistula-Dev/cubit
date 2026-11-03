# ClickUp desktop authentication contract

Status: approved by the user on 28 October 2026 for task 869fmb3qn: “Approve personal-use/testing contract”.

## Proposed supported mode and audience

Retain the existing personal API token mode for individual/testing installations of Cubit. Each person supplies their own ClickUp token. This mode is not a production authentication contract for distributing an integration to other users. The task's remaining publication, linking, refresh, and pending-command behavior can be demonstrated in this personal-use installation without a hosted service.

ClickUp's [authentication documentation](https://developer.clickup.com/docs/authentication), checked on 28 October 2026, recommends personal tokens for individual/testing use and OAuth for apps used by others. Personal tokens currently do not expire.

## Credential ownership and lifecycle

- The user owns the personal token; Cubit contains no application secret and does not use this chat's connector.
- Electron main resolves the token's authenticated user before saving it. Project bindings and task associations retain that user ID; a different account cannot silently take over existing links.
- Reuse `ClickUpCredentials` and Electron `safeStorage`: encrypted local credential storage, no plaintext fallback, no token in renderer snapshots, publication previews, logs, or errors. Reject storage when OS encryption is unavailable.
- Connect accepts a token from the account settings form; clear the form after successful connection. Replacement requires identity validation and preserves historical bindings.
- Disconnect removes the local encrypted token and cached credential identity, preserving Projects, Work Items, publication outcomes, and pending commands. It does not revoke a token at ClickUp.
- To invalidate a personal token at the provider, regenerate it in ClickUp Settings → Apps. Treat authorization failures as recoverable errors; retain local data and require reconnection. Never silently retry uncertain external creation.

## Redirects and infrastructure

Personal token mode needs no redirect registration, OAuth application, hosted callback, or backend. No new package is required.

For wider distribution, use a separately approved OAuth deployment. ClickUp documents an authorization-code flow whose token exchange requires `client_id`, `client_secret`, and `code`; its public documentation does not establish a secretless desktop/PKCE contract. An OAuth app must be created by a ClickUp Workspace owner/admin. A concrete production design must name the backend operator, HTTPS callback domain, server-side secret store, desktop handoff/session binding, and provider revocation process before implementation. Do not embed a shared OAuth secret in Electron or assume localhost redirects remain supported.

## Approval decision

Approve the personal-use/testing contract above to continue this ticket using the existing credential architecture, or require an OAuth distribution contract and identify who will operate its backend and registered callback. Approval of the ticket's publication or this document's preparation does not substitute for that decision.
