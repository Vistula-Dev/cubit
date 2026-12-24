# Provider Settings

Provider Settings configures and inspects local Codex, Claude Code, Antigravity, OpenCode, Ollama, and
LM Studio installations. It also owns the runtime processes it starts and connects Agent Runtimes
to Project Conversations and Agent Runs.

## What is implemented

Codex, Claude Code, Antigravity, OpenCode, Ollama, and LM Studio have independent executable paths, enabled
states, and provider options. Leaving an executable blank lets the main process search `PATH`
and common installation locations; the executable picker returns only the selected path.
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
usage. Ollama reports whether a model supports thinking, but its local API does not
publish a catalog of effort levels, so the UI leaves reasoning efforts unavailable.
Provider diagnostics retain bounded failure messages and exclude raw subprocess output and secrets.

## When a provider is checked

A full check searches for the executable and probes the version, sign-in and models. It runs at
startup, when the user refreshes or starts a provider, and when a Turn needs a provider that is not
known to be ready. A Turn starts without a check when the last one succeeded within 15 minutes, it
listed the requested model and effort, and the provider process still runs. Local servers can stop
without Cubit noticing, so for Ollama and LM Studio one `/v1/models` request confirms the model
instead. A check reuses account limits that were read within the last 15 seconds.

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
  Manager -->|localhost HTTP| Ollama[Ollama API]
  Manager -->|localhost HTTP| LM[LM Studio API]
  Manager -->|spawn and terminate| Owned[Owned process trees]
  Store -->|encrypted value| Safe[Electron safeStorage]
```

The main process owns process creation, stdin, stdout, stderr, timeouts,
cancellation, process-tree cleanup, and application-shutdown cleanup. Codex uses
JSON-lines JSON-RPC over stdio. Ollama and LM Studio use HTTP bound to `127.0.0.1`.
If no server is listening, the main process can start `ollama serve` or
`lms server start`. Ollama's owned process can be stopped; LM Studio is treated as
external after startup because the CLI does not provide a verifiable instance
identity, so Cubit never stops it without proof of ownership.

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

## Ollama flow

The main process checks `http://127.0.0.1:<port>/api/tags`. If that fails and Start
was requested, it launches `ollama serve` with local-only settings and retries the
health check. It fetches details for the returned models to detect thinking
capability. No cloud Ollama endpoint or renderer-selected URL is accepted.
**Stop / Cancel** and application shutdown stop app-owned Ollama process trees. An
existing server is reused and keeps running when disconnected. See the [Ollama local API](https://docs.ollama.com/api/introduction).

## LM Studio flow

The main process checks `http://127.0.0.1:<port>/api/v1/models`, using port `1234` by
default. If that fails and Start was requested, it runs
`lms server start --port <port> --bind 127.0.0.1`, then retries the validated model
request. The adapter does not send a renderer-selected URL and does not expose reasoning-effort
or allowance values that this endpoint does not report. LM Studio servers configured
to require an API token are not supported by this adapter yet. Embedding-only models
are excluded from both local provider model pickers because Codex needs a completion model.

## Difficulty estimate flow

Difficulty estimates route Ollama and LM Studio models through an isolated Codex
app-server. Each run gets a temporary Codex home and an exact model-catalog entry built from the
provider's context-window metadata. Apps, plugins, skills, web search, image viewing, user-input,
and multi-agent tools are disabled, leaving only Codex's shell execution pair. Ollama or LM Studio
still loads and samples the model; it no longer receives a proposal request directly from Cubit.

The first Turn requires the model to list tracked files and read the source, tests, configuration,
or documentation relevant to the Work Item. Codex runs in its read-only sandbox; on every host, the
app automatically accepts only commands that Codex classifies as repository listing, reading, or
searching (plus a narrow fallback for `git ls-files`, `Get-Content`, `cat`, and `rg`) and declines every
other approval. The second Turn requests the strict estimate JSON. The main process records the
`commandExecution` items and rejects the result unless a completed file listing and at least one
completed read inside the repository occurred. A model that only describes commands or returns
JSON without inspecting the repository therefore fails the Agent Run. The renderer can leave and
revisit the Work Item without owning or interrupting the run.

Codex has built-in `ollama` and `lmstudio` model providers. A direct CLI smoke test is:

```powershell
codex --oss --local-provider ollama -m qwen3:8b -s read-only -a never exec "Reply with OK"
codex --oss --local-provider lmstudio -m qwen/qwen3-vl-8b -s read-only -a never exec "Reply with OK"
```

For the Electron integration, one Codex app-server subprocess lives in the main process.
Project Conversations start with `thread/start`, continue with `thread/resume`, and send prompts
with `turn/start`. The main process derives the Project directory. It fixes Idea and
Planning Turns to read-only with no approvals; other Project Conversations use the permission chosen
for each Turn, in the Project checkout. `turn/interrupt` stops a turn, and app shutdown terminates the
app-server process tree through `OwnedProcess`.

The provider servers and the Codex app-server have different jobs: Ollama or LM Studio loads and
samples the model, while Codex owns the agent loop, repository context, tool calls, approvals,
and turn lifecycle. No translation proxy is required for these two built-in providers.

Open a Project to use its Conversation. The Conversation header lists verified hosted and local
Model Targets, retains the selected target and advertised effort per Conversation, and keeps Send
blocked when that retained target is unavailable.

Model discovery cannot guarantee that a model works with Codex. A completion model must also accept
Codex's tool definitions and message sequence. On this development machine, Codex 0.153.4
completed a read-only smoke turn with Ollama `qwen3:8b` and LM Studio
`qwen/qwen3-vl-8b`; LM Studio `mistralai/ministral-3-3b` rejected the message sequence in its
Jinja chat template. Treat that as a model/template compatibility failure rather than a failed
provider connection.

## Where the code lives

| Path                                                                              | Responsibility                                               |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `src/shared/providers.ts`, `src/preload/index.ts`                                 | Validated IPC contract and the narrow renderer bridge        |
| `src/main/providers/`                                                             | Provider settings, discovery, health, updates, and processes |
| `src/main/providers/codex/`, `claudeCode/`, `antigravity/`, `openCode/`, `local/` | What is specific to one provider                             |
| `src/main/conversations/`                                                         | Conversations, Turns, permissions, and difficulty estimates  |
| `src/renderer/src/components/settings/ProviderSettings.tsx`                       | Provider settings and diagnostics                            |
| `src/renderer/src/components/conversations/`                                      | Timeline, composer, and the actions of each stage            |
| `tests/main/providers/`                                                           | Security-boundary, protocol, and process-lifecycle tests     |

## How to test it

Run the complete automated check:

```powershell
pnpm check
```

The provider tests verify that IPC rejects arbitrary commands and secret fields,
configuration for each provider persists independently, unsafe credential storage fails closed,
JSON-lines handles fragmented UTF-8 and invalid or oversized messages, timeouts and
cancellation work, child processes are terminated, external Ollama servers remain
running, models stay dynamic, and missing usage is not presented as zero. The difficulty-estimate
test validates the complete app-server request and JSON result, asserts that relevant list/read
tool calls are retained, and rejects a model response that skipped repository inspection.
The LM Studio test also validates dynamic `/v1/models` results and verifies that
disconnecting leaves an existing server running.

For a manual test:

1. Run `pnpm dev` and open **Provider Settings**.
2. Leave each executable blank and select **Discover**. Confirm the discovered path
   is the expected installation.
3. Select **Refresh status and models** for Codex. Confirm authentication, models,
   effort options, and allowance or the explicit unavailable state.
4. With Ollama installed, select **Start / connect**. Confirm installed models load.
5. Select **Stop / Cancel**. Confirm an app-owned server exits. Confirm a server that
   was running before the app stays running.
6. With LM Studio installed, repeat discovery and status checks. Its default port is
   `1234` and its executable is the `lms` CLI; confirm Stop leaves its server running.
7. Import a disposable test API key file only when testing credentials. Confirm the
   UI shows that a key exists without displaying it, then clear it.
8. Quit the app while an owned provider is running and confirm its process tree exits.
9. Add a repository to a project, enable assistance on a Work Item, and generate an
   difficulty estimate with a Codex-compatible Ollama or LM Studio model. Confirm the result
   completes; a model that cannot issue Codex tool calls should fail rather than produce an
   ungrounded estimate.

An earlier Electron smoke test also confirmed that the sandboxed renderer has the
provider API while raw Electron IPC and Node `require` are unavailable. It exercised
native credential encryption, Codex model/allowance loading, saved selection, and an
app-owned Ollama server. A fresh smoke attempt on 12 September 2026 stopped before
application code ran because Chromium's GPU subprocess could not start on the test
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
