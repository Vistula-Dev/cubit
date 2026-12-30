# Provider Settings

Provider Settings configures and inspects local Codex, Claude Code, Antigravity, and OpenCode
installations. It also owns the runtime processes it starts and connects Agent Runtimes
to Project Conversations and Agent Runs.

## What is implemented

Codex, Claude Code, Antigravity, and OpenCode have independent executable paths, enabled
states, and provider options. Local models run through OpenCode: configure Ollama, LM Studio, or
another local server in OpenCode, and Cubit lists the models that `opencode models` reports.

Leaving an executable blank lets the main process search `PATH` and common installation locations; the executable picker returns only the selected path.
On Windows, Cubit resolves Codex npm launchers to the native executable and launches it directly.
After saving changes, select **Refresh status and models** or **Start / connect**. See
[Local application settings](settings.md) for provider defaults and configuration storage.

Each provider reports:

- whether it is configured and whether an executable was found;
- health and current running or connection state;
- models reported by the installed runtime;
- reasoning-effort values reported for each Codex model;
- Codex allowance when the account exposes it; and
- the most recent retained diagnostic failure.

An absent allowance means unavailable information. It never means zero remaining
usage. OpenCode does not report effort levels, so the UI leaves reasoning efforts unavailable.
Provider diagnostics retain bounded failure messages and exclude raw subprocess output and secrets.

## When a provider is checked

A full check searches for the executable and probes the version, sign-in and models. It runs at
startup, when the user refreshes or starts a provider, and when a Turn needs a provider that is not
known to be ready. A Turn starts without a check when the last one succeeded within 15 minutes, it
listed the requested model and effort, and the provider process still runs. A check
reuses account limits that were read within the last 15 seconds.

## Context limits and native compaction

An Agent Runtime reports how full the working context of a Thread is through `readContext`, and
compacts it through `compactThread` where the harness can. Nothing in Cubit calls them yet, and
the user cannot see them. The types are in `src/main/providers/threadContext.ts`.

A reading keeps the model's maximum, the window configured by the user, the threshold of automatic
compaction, and the current usage apart. Each is one of:

- `measured`, with the quality `reported` (stated by the harness) or `estimated`;
- `unknown`: the harness can report it, but has not for this model and session; or
- `unsupported`: the harness has no way to report it, or it does not apply.

Subscription allowance is never used to derive any of them.

|                      | Codex                                        | Claude Code                   | OpenCode                                          | Antigravity                                                |
| -------------------- | -------------------------------------------- | ----------------------------- | ------------------------------------------------- | ---------------------------------------------------------- |
| Source               | `config/read`, `thread/tokenUsage/updated`   | `get_context_usage`           | ACP `usage_update`, session/workspace config      | ACP `usage_update`, `available_commands_update`            |
| Maximum              | After a Turn, unless a window is configured  | Reported                      | After a Turn                                      | After a Turn                                               |
| Configured           | `model_context_window`                       | When smaller than the maximum | Unsupported                                       | Unsupported                                                |
| Threshold            | `model_auto_compact_token_limit`, estimated  | Reported                      | Unsupported                                       | `AGY_CLI_AUTO_COMPACT_OVERRIDE` when set, else unsupported |
| Usage                | After a Turn                                 | Estimated                     | After a Turn                                      | After a Turn                                               |
| Automatic compaction | Supported, with events                       | As configured, with events    | As configured from 1.19.6, without events         | Supported from 1.5.1, without events                       |
| Manual compaction    | `thread/compact/start`, unless Codex refuses | `/compact`                    | `/compact`, from 1.19.6 or when session announces | `/compact`, only when session announces it                 |
| Background           | Unknown                                      | Unknown                       | Unknown                                           | Unknown                                                    |

The Codex, Claude Code, and OpenCode columns were checked against Codex 0.180.0, Claude Code
2.1.358, and OpenCode 1.19.6 with a local stand-in for the model. The Antigravity column follows
the ACP messages in its 1.6.4 executable and was not checked in a session. The Codex maximum is the
part of the window that Codex uses, which is slightly smaller than the window itself. A Claude Code
reading starts a short-lived process that makes no model request.

The model catalog holds what is known before a Thread exists: `maxContextTokens` comes from
`opencode models --verbose`, and `configuredContextTokens` from the Codex configuration. Both also
set the request size for Idea specifications.

An Idea discussion that does not fit in one such request is first condensed into decisions with their
sources. If the opened session reports `automatic: 'supported'` compaction, one read-only agent reads
the discussion from files in a temporary directory, which is its working directory, and returns the
receipt at the end of each file. Otherwise, or if a receipt is missing, Cubit sends the discussion in
chunks. Decisions that are still too large for one request are drafted into the specification part by
part. Without a known context size, requests hold at most 90,000 bytes, and are halved when the
provider rejects them as too large.

Readings belong to one runtime process, and so to one installation and account. They are dropped
when the model changes, when a session is opened or resumed, when the Thread closes, and when the
provider process exits. Pass the model of the next Turn to `readContext`; a size measured with
another model reads as `unknown`.

`compactThread` costs a model request. It holds the Thread like a Turn, is cancelled through its
abort signal, and resolves to `completed`, `cancelled`, `failed` with a message, or `unsupported`.
Opening the Thread again waits for the compaction, and listeners do not see its Turn. OpenCode and
Antigravity are only asked when they are known to accept the command; Codex is always asked, because
it refuses a request that it does not have. Codex compacts with the model that the Thread uses. Both requested and
automatic compactions are announced as `thread/compaction/updated` messages. OpenCode and
Antigravity end a compaction without emitting compaction lifecycle events, so their `completed` only
means that the command ended without an error or refusal.

### OpenCode, Antigravity, and ACP negotiation

- **Unsupported and unverified versions.** OpenCode `1.19.6+` handles `/compact` directly inside
  `opencode acp` (`session.summarize`) even though `available_commands_update` omits `compact` by
  default, and runs automatic compaction unless `compaction.auto` is `false`. Older or unversioned
  OpenCode installations (including `1.19.6` prereleases) report `automatic: 'unknown'` and
  `manual: 'unknown'` unless the session explicitly advertises `compact` in
  `available_commands_update`. Antigravity rejects installations older than `1.5.1`; verified
  `1.5.1+` installations report `automatic: 'supported'`, while an unversioned `initialize` response
  reports `automatic: 'unknown'`.
- **Command and threshold routing.** Antigravity advertises supported slash commands per session via
  `available_commands_update`: `compact` present maps to `manual: 'supported'`, a command list
  without `compact` (for example custom agents without the `context_summary` hook or older builds)
  maps to `manual: 'unsupported'`, and no announcement yet maps to `manual: 'unknown'`. Later
  command updates revoke support if `compact` disappears. Cubit only dispatches `/compact` when
  `manual === 'supported'`, so it never injects `/compact` as ordinary chat. Antigravity `1.5.31+`
  also advertises `/usage`, but `readContext` does not invoke it because it runs as a
  `session/prompt` that emits chat text and queries account quota over the network. If
  `AGY_CLI_AUTO_COMPACT_OVERRIDE` is present in Antigravity's process environment, Cubit resolves
  token counts, `K`/`M` shorthands, and percentages against the session's reported `maximum` as an
  `estimated` threshold (reporting `unknown` until `maximum` is known or when the value is invalid).
- **Cubit-owned session scope and policy.** Cubit never mutates global OpenCode or Antigravity
  configuration. `openCodeEnvironment()` forwards `OPENCODE_CONFIG` and `OPENCODE_CONFIG_DIR`, and
  `antigravityEnvironment()` forwards `AGY_CLI_AUTO_COMPACT_OVERRIDE`, so Cubit's capability checks
  match what the child process enforces. OpenCode automatic compaction checks config sources in
  precedence order (`OPENCODE_CONFIG_CONTENT`, `OPENCODE_CONFIG`, `<cwd>/opencode.json[c]`,
  `OPENCODE_CONFIG_DIR/opencode.json[c]`, and the user's `opencode` config directory) to detect
  `compaction.auto: false`. Incoming ACP `usage_update` and `available_commands_update`
  notifications are accepted only for Cubit-owned or actively opening sessions; foreign sessions,
  Antigravity `probe()` sessions, closed threads, and post-exit state are ignored or cleared.
- **Fallback signals.** Prefer harness-managed automatic compaction when `automatic === 'supported'`
  and do not run a second compactor alongside native processing. When `maximum`, `used`, or
  `threshold` is `unknown` or `unsupported` (including ACP `usage_update` packets with `size: 0` or
  missing fields), callers must not invent percentages or derive capacity from subscription
  allowances. Readings are invalidated on model switches (via `session/set_model`,
  `session/set_config_option`, or unsolicited `config_option_update`), on `session/resume` or
  `session/load` history replay, and after manual compaction (because OpenCode reports the summary
  request's token count at the end of `/compact`).

To add a runtime, extend `RuntimeAdapter`, implement `readContext` and `manualCompaction`, and call
`reportCompaction` for what the harness announces. Runtimes that speak ACP can use
`acp/acpContext.ts`. Override `compactThread` if the harness has no `/compact` command.

## CLI updates

Codex, Claude Code, and Antigravity CLIs can be updated from their provider card or from **Settings → Updates** (**Update all**). This follows T3 Code's approach: Cubit works out how the discovered executable was installed from its resolved path. In the background, after startup, every 12 hours, and after the user refreshes a provider, it looks up the newest release and offers the command that updates that same installation:

| Installed with               | Latest version from                                  | Update command                                  |
| ---------------------------- | ---------------------------------------------------- | ----------------------------------------------- |
| Claude Code native installer | `downloads.claude.ai/claude-code-releases/<channel>` | `claude update`                                 |
| Antigravity native installer | Antigravity Cloud Run updater release manifest       | `agy update`                                    |
| npm global                   | npm registry `latest`                                | `npm install -g --prefix <prefix> <pkg>@latest` |
| pnpm / bun global            | npm registry `latest`                                | `pnpm add -g` / `bun add -g`                    |

The Claude Code channel follows `autoUpdatesChannel` in its `settings.json`. Homebrew, project-local, and unrecognized installs get no offer. Update those by hand. An update waits until no Run or Conversation Turn is active, then stops the provider (Windows locks a running executable), runs the command, and refreshes the provider. If it fails, the provider records the failure and shows the command so it can be run in a terminal. The renderer can only request `update` for a provider. The command is always built in the main process.

## Security and process boundary

The renderer receives one narrow API: `window.api.providers.request`. Every request
and response is checked with Zod. The renderer cannot pass a command, arguments,
environment variables, or arbitrary URLs to the process layer.

```mermaid
flowchart LR
  UI[React Provider Settings] -->|validated provider action| Preload[Sandboxed preload]
  Preload -->|validated IPC| Main[Electron main process]
  Main --> Store[ProviderStore]
  Main --> Manager[ProviderManager]
  Manager -->|JSON lines over stdio| Codex[Codex app-server]
  Manager -->|print-mode subprocess per Turn| Claude[Claude Code]
  Manager -->|ACP over stdio| Acp[Antigravity and OpenCode]
  Manager -->|spawn and terminate| Owned[Owned process trees]
  Store -->|encrypted value| Safe[Electron safeStorage]
```

The main process owns process creation, stdin, stdout, stderr, timeouts,
cancellation, process-tree cleanup, and application-shutdown cleanup. Codex uses
JSON-lines JSON-RPC over stdio. Cubit never connects to a model server itself.

Imported Codex API keys are encrypted by Electron `safeStorage` before they are
written to `providers.json`. A key is decrypted only in the main process for the
narrow login operation, sent to Codex over stdin, and omitted from renderer state,
logs, errors, and diagnostics. On platforms where `safeStorage` cannot provide
operating-system-backed encryption, import fails closed. The source text file is
not changed or deleted.
Import a text file containing only the API key. Codex stores the imported key in memory for
the session and keeps existing CLI credentials in place.

## Codex flow

Cubit uses the normal Codex CLI login for the configured Codex home. Run `codex login` with that
home selected, then refresh provider status.

The main process starts `codex app-server --listen stdio://`, sends `initialize`,
and then sends `initialized`. It can import an API key with
`account/login/start`, read authentication with `account/read`, page through
`model/list`, and read `account/rateLimits/read`. All messages are validated before
the application uses them.

Codex model and effort options therefore follow the installed Codex version and
account instead of a hard-coded profile. Allowance remains unavailable when the
server omits it or the account type does not expose it.

## Network access

Codex is the only agent whose network Cubit turns off. It depends on the permission of the Turn:

| Permission | Codex network | Reason                                                              |
| ---------- | ------------- | ------------------------------------------------------------------- |
| Restricted | Off           | The Turn is read-only. This includes Ideas, Planning, and estimates |
| Always ask | On            | Codex asks before it runs a command that it does not trust          |
| Allow safe | Off           | Codex would go online inside its sandbox without asking             |
| Allow all  | On            | The user chose not to be asked                                      |

Cubit sets no network block for Claude Code, OpenCode, or Antigravity at any level. Their commands
follow the same approval rules online and offline.

With the network on, an installed package can run scripts, a web page can contain instructions for
the agent, and the agent can send any file that it can read. The Codex sandbox still blocks writes
outside the Workspace.

Package managers normally keep caches in the user's home folder, where the sandbox cannot write.
Cubit therefore points npm, pnpm, pip, cargo, and the temporary folder to `.cubit-cache` in the
Workspace. That folder hides itself from Git and can be deleted when no Turn is running.

Two package managers still fail in the Codex sandbox on Windows (Codex 0.180.0):

- pnpm 12 locks a file in `%LOCALAPPDATA%` that no setting can move. pnpm 10 and 11 work.
- cargo cannot download, because the sandbox cannot use the Windows TLS library (Schannel). The
  `curl.exe` that comes with Windows fails for the same reason. Node.js can reach HTTPS sites.

## Antigravity flow

The main process discovers `agy` (`%LOCALAPPDATA%\agy\bin`, `~/.local/bin`, `PATH`), launches
`agy acp` (passing `--gemini-dir` when a custom home directory is configured), and speaks
JSON-RPC 2.0 ACP over stdio via `AcpClient`. It verifies version `1.5.1+` during `initialize`,
authenticates with `authenticate`, discovers models and `thought_level` options from
`session/new`, and reads account limits via `agy usage --json`.

Conversations and read-only Agent Runs open sessions with `session/new`, resume via
`session/resume` (falling back to `session/load`), apply selected `model` and `thought_level`
config options via `session/set_config_option`, stream updates from `session/prompt`, and cancel
via `session/cancel`. Permissions are enforced against the active sandbox and workspace root,
native skills are discovered from project and global Antigravity directories, and raw RPC error
messages are never forwarded to the renderer.

## OpenCode flow

The main process starts `opencode acp` and speaks ACP over stdio via `AcpClient`. Each Thread is an
OpenCode session and each Turn is one `session/prompt`. Models come from `opencode models`. They
have no reasoning efforts and no allowance. Cubit sets `OPENCODE_CONFIG_CONTENT` so that edits,
shell commands, web fetches and access outside the directory all ask first, and it answers those
requests through the same sandbox and approval rules as the other runtimes. See
`docs/specs/opencode-provider.md` for the full mapping.

## Attached files

Cubit saves each attached file in `attachments/<conversation>/<turn>` of its application data and
deletes the folder with the Conversation. The agent gets the path of that copy, so it can read the
file again in later Turns. Each Turn passes the files of all Turns of its Conversation to the Agent
Runtime as `readableFiles`. The Claude Code, OpenCode and Antigravity adapters allow reading exactly
these files at every permission. Other files in the folder and any write to it are not allowed this
way. The sandboxes of Codex can read every file, so Codex does not need the list.

## Difficulty estimate flow

A difficulty estimate uses a temporary read-only Thread of the selected provider's runtime.

The first Turn requires the model to list tracked files and read the source, tests, configuration,
or documentation relevant to the Work Item. The Thread uses the read-only sandbox; on every host, the
app automatically accepts only commands that the runtime classifies as repository listing, reading, or
searching (plus a narrow fallback for `git ls-files`, `Get-Content`, `cat`, and `rg`) and declines every
other approval. Before requesting the strict estimate JSON in a separate Turn, Cubit requires
completed command evidence of a repository file listing and a read inside the repository. A
repository with no tracked files requires only a listing.

For Codex, Cubit checks the command text and working directory of completed commands with exit
code zero. It recognizes `git ls-files` at the repository root and single-file reads with `cat` or
`Get-Content`. If that evidence is missing, Cubit repeats the inspection Turn once in the same
Thread and checks the new Turn's commands. If the retry still lacks evidence, the Run fails before
the estimate Turn. The renderer can leave and revisit the Work Item without owning or
interrupting the run.

For the Electron integration, one Codex app-server subprocess lives in the main process.
Project Conversations start with `thread/start`, continue with `thread/resume`, and send prompts
with `turn/start`. The main process derives the Project directory. It fixes Idea and
Planning Turns to read-only with no approvals; other Project Conversations use the permission chosen
for each Turn, in the Project checkout. `turn/steer` adds a message to a running Turn; a Codex without
it, or a Turn that takes no input, leaves the message in the queue. `turn/interrupt` stops a turn, and app shutdown terminates the
app-server process tree through `OwnedProcess`.

Open a Project to use its Conversation. The Conversation header lists verified
Model Targets, retains the selected target and advertised effort per Conversation, and keeps Send
blocked when that retained target is unavailable.

## Where the code lives

| Path                                                                    | Responsibility                                               |
| ----------------------------------------------------------------------- | ------------------------------------------------------------ |
| `src/shared/providers.ts`, `src/preload/index.ts`                       | Validated IPC contract and the narrow renderer bridge        |
| `src/main/providers/`                                                   | Provider settings, discovery, health, updates, and processes |
| `src/main/providers/codex/`, `claudeCode/`, `antigravity/`, `openCode/` | What is specific to one provider                             |
| `src/main/conversations/`                                               | Conversations, Turns, permissions, and difficulty estimates  |
| `src/renderer/src/components/settings/ProviderSettings.tsx`             | Provider settings and diagnostics                            |
| `src/renderer/src/components/conversations/`                            | Timeline, composer, and the actions of each stage            |
| `tests/main/providers/`                                                 | Security-boundary, protocol, and process-lifecycle tests     |

## How to test it

Run the complete automated check:

```powershell
pnpm check
```

The provider tests verify that IPC rejects arbitrary commands and secret fields,
configuration for each provider persists independently, unsafe credential storage fails closed,
JSON-lines handles fragmented UTF-8 and invalid or oversized messages, timeouts and
cancellation work, child processes are terminated, models stay dynamic, and missing
usage is not presented as zero. The difficulty-estimate test validates the complete app-server request and JSON result, asserts that relevant list/read
tool calls are retained, and rejects a model response that skipped repository inspection.

For a manual test:

1. Run `pnpm dev` and open **Provider Settings**.
2. Leave each executable blank and select **Discover**. Confirm the discovered path
   is the expected installation.
3. Select **Refresh status and models** for Codex. Confirm authentication, models,
   effort options, and allowance or the explicit unavailable state.
4. Select **Start / connect**, then **Stop**. Confirm the provider's process exits.
5. With a local model server configured in OpenCode, refresh OpenCode. Confirm its models load
   and that one completes a Conversation Turn.
6. Import a disposable test API key file only when testing credentials. Confirm the
   UI shows that a key exists without displaying it, then clear it.
7. Quit the app while an owned provider is running and confirm its process tree exits.
8. Add a repository to a project, enable assistance on a Work Item, and generate a
   difficulty estimate with a local model through OpenCode. Confirm the result
   completes; a model that cannot issue tool calls should fail rather than produce an
   ungrounded estimate.

An earlier Electron smoke test also confirmed that the sandboxed renderer has the
provider API while raw Electron IPC and Node `require` are unavailable. It exercised
native credential encryption, Codex model/allowance loading, and saved selection. A
fresh smoke attempt on 12 September 2026 stopped before application code ran because Chromium's GPU subprocess could not start on the test
host; the automated checks and production build still passed.

## Known gaps and review findings

Difficulty estimates run as part of starting planning. Their durable results and failures are
recorded on Work Item timelines.

Conversations are authoritative in the main process and persist their messages, status, partial
output, timestamps, and provider resume cursors. They are reconstructed on startup and allow one
active Turn each. Approval requests appear in the Conversation and are answered there.

The review also found these smaller issues:

- a successful standalone discovery can leave a previous unavailable health state
  visible until Refresh is selected;
- some configuration, file-picker, and credential failures return a safe generic IPC
  error but are not retained as the provider's last diagnostic failure;
- provider identifiers and busy state have more than one source of truth; and
- parts of the settings UI still inherit default Mantine colors instead of applying
  the project theme explicitly.

These findings do not expose subprocess control or credentials to the renderer, but
they should be resolved before treating the feature as complete.

## OpenAI account and terms considerations

OpenAI documents the Codex app-server as the interface for deep integration inside
another product and documents its JSON-lines transport, authentication, model list,
and rate-limit methods in the
[Codex app-server guide](https://developers.openai.com/codex/app-server/). The
[Codex authentication guide](https://developers.openai.com/codex/auth/) also
documents OS-backed credential storage and ephemeral credential handling.

Using that documented interface does not by itself imply an account ban, but it is
not a guarantee against account action. Account action depends on the applicable
contract and on how the application and its users behave. The current design follows
the clearest technical safeguards because every user supplies their own Codex login
or API key, secrets stay in the main process, and the application does not attempt to
bypass limits.

Before distributing this to other users:

- do not share one person's account credentials or API key among users;
- do not bypass rate limits, safety controls, access restrictions, or account tiers;
- require users and generated content to comply with the
  [Usage Policies](https://openai.com/policies/usage-policies/);
- identify the integration honestly and contact OpenAI about registering the
  app-server `clientInfo.name` if it is intended for enterprise use; and
- use the applicable contract: individual ChatGPT/Codex use is governed by the
  [Terms of Use](https://openai.com/policies/terms-of-use/), while API and business
  customers are generally governed by the
  [Services Agreement](https://openai.com/policies/services-agreement/).

The Terms of Use prohibit sharing account credentials and circumventing rate limits
or protective measures, prohibit automatic or programmatic extraction of data or
Output, and allow suspension for breaches or risk. That extraction clause creates a
contract question for distributing a client that uses consumer ChatGPT credentials,
even though the app-server guide documents product integration. For a commercial
release, obtain confirmation from OpenAI or use an applicable API/business agreement.
The Services Agreement expressly permits customers to integrate the API into customer
applications and make those applications available to end users, while also
prohibiting key transfer and circumvention. The current code cannot guarantee
compliance by future product features or users, so those controls must remain part of
any Run implementation.
