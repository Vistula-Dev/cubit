# Provider Settings

Provider Settings configures and inspects local Codex, Ollama, and LM Studio
installations. It also owns the runtime processes it starts and connects local
models to ai-agile Runs through Codex.

## What is implemented

Codex, Ollama, and LM Studio have independent executable paths, enabled states, and
provider options. Leaving an executable blank lets the main process search `PATH`
and common installation locations; the executable picker returns only the selected
path.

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
`lms server start`. Stopping a server started by ai-agile terminates it; a server
that was already running is left alone.

Imported Codex API keys are encrypted by Electron `safeStorage` before they are
written to `providers.json`. A key is decrypted only in the main process for the
narrow login operation, sent to Codex over stdin, and omitted from renderer state,
logs, errors, and diagnostics. On platforms where `safeStorage` cannot provide
operating-system-backed encryption, import fails closed. The source text file is
not changed or deleted.

## Codex flow

The main process starts `codex app-server --listen stdio://`, sends `initialize`,
and then sends `initialized`. It can import an API key with
`account/login/start`, read authentication with `account/read`, page through
`model/list`, and read `account/rateLimits/read`. All messages are validated before
the application uses them.

Codex model and effort options therefore follow the installed Codex version and
account instead of a hard-coded profile. Allowance remains unavailable when the
server omits it or the account type does not expose it.

## Ollama flow

The main process checks `http://127.0.0.1:<port>/api/tags`. If that fails and Start
was requested, it launches `ollama serve` with local-only settings and retries the
health check. It fetches details for the returned models to detect thinking
capability. No cloud Ollama endpoint or renderer-selected URL is accepted.

## LM Studio flow

The main process checks `http://127.0.0.1:<port>/api/v1/models`, using port `1234` by
default. If that fails and Start was requested, it runs
`lms server start --port <port> --bind 127.0.0.1`, then retries the validated model
request. Stop runs `lms server stop` only when ai-agile started the server. The
adapter does not send a renderer-selected URL and does not expose reasoning-effort
or allowance values that this endpoint does not report. LM Studio servers configured
to require an API token are not supported by this adapter yet. Embedding-only models
are excluded from both local provider model pickers because Codex needs a completion model.

## Using local models through the Codex harness

Codex has built-in `ollama` and `lmstudio` model providers. A direct CLI smoke test is:

```powershell
codex --oss --local-provider ollama -m qwen3:8b -s read-only -a never exec "Reply with OK"
codex --oss --local-provider lmstudio -m qwen/qwen3-vl-8b -s read-only -a never exec "Reply with OK"
```

For the Electron integration, keep one Codex app-server subprocess in the main process.
After `initialize`, start each Run with `thread/start`, passing the selected local provider
as `modelProvider`, the selected model as `model`, the project directory as `cwd`, and the
Run's approval and sandbox policy. Send prompts with `turn/start`; validate and forward only
the specific notifications the Run UI needs. `turn/interrupt` cancels a turn, and app shutdown
must terminate the app-server process tree through `OwnedProcess`.

The provider servers and the Codex harness have different jobs: Ollama or LM Studio loads and
samples the model, while Codex owns the agent loop, repository context, tool calls, approvals,
and turn lifecycle. No translation proxy is required for these two built-in providers.

Open a work item and use **Run with a local model** to choose its provider, model, absolute
project directory, sandbox, and approval policy. The main process checks the local provider,
starts a Codex thread and turn, and streams validated agent-message text and terminal state back
to that work item. Approval requests are declined until an approval UI is implemented. Cancel
uses `turn/interrupt` and terminates the Codex process if the turn does not stop promptly.

Model discovery cannot guarantee harness compatibility. A completion model must also accept
Codex's tool definitions and message sequence. On this development machine, Codex 0.153.4
completed a read-only smoke turn with Ollama `qwen3:8b` and LM Studio
`qwen/qwen3-vl-8b`; LM Studio `mistralai/ministral-3-3b` rejected the message sequence in its
Jinja chat template. Treat that as a model/template compatibility failure rather than a failed
provider connection.

## Where the code lives

| File                                               | Responsibility                                                     |
| -------------------------------------------------- | ------------------------------------------------------------------ |
| `src/shared/providers.ts`                          | Zod-validated IPC contracts and renderer-safe provider state       |
| `src/preload/index.ts`                             | The narrow, validated renderer bridge                              |
| `src/main/providers/ipc.ts`                        | Trusted-frame checks and allowed action routing                    |
| `src/main/providers/ProviderStore.ts`              | Independent settings and encrypted credential persistence          |
| `src/main/providers/ProviderManager.ts`            | Discovery, health, model, allowance, and provider coordination     |
| `src/main/providers/OwnedProcess.ts`               | JSON-lines stdio, timeouts, cancellation, and process-tree cleanup |
| `src/main/providers/CodexRun.ts`                   | One validated Codex thread/turn lifecycle for an ai-agile Run      |
| `src/main/providers/protocol.ts`                   | Codex, Ollama, and LM Studio message schemas                       |
| `src/renderer/src/components/ProviderSettings.tsx` | Settings and diagnostics UI                                        |
| `src/renderer/src/components/RunPanel.tsx`         | Local-provider Run selection, output, and cancellation             |
| `tests/providers.test.ts`                          | Security-boundary and process-lifecycle tests                      |

## How to test it

Run the complete automated check:

```powershell
pnpm check
```

The provider tests verify that IPC rejects arbitrary commands and secret fields,
configuration for all three providers persists independently, unsafe credential storage fails closed,
JSON-lines handles fragmented UTF-8 and invalid or oversized messages, timeouts and
cancellation work, child processes are terminated, external Ollama servers remain
running, models stay dynamic, and missing usage is not presented as zero.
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
6. With LM Studio installed, repeat steps 2–5. Its default port is `1234` and its
   executable is the `lms` CLI.
7. Import a disposable test API key file only when testing credentials. Confirm the
   UI shows that a key exists without displaying it, then clear it.
8. Quit the app while an owned provider is running and confirm its process tree exits.

An earlier Electron smoke test also confirmed that the sandboxed renderer has the
provider API while raw Electron IPC and Node `require` are unavailable. It exercised
native credential encryption, Codex model/allowance loading, saved selection, and an
app-owned Ollama server. A fresh smoke attempt on 12 September 2026 stopped before
application code ran because Chromium's GPU subprocess could not start on the test
host; the automated checks and production build still passed.

## Known gaps and review findings

Runs are currently ephemeral and support one active turn at a time. Persisted Run history and
interactive approval decisions should be added only when the product has a durable Run model and
approval UI; until then approvals fail closed and only validated agent text reaches the renderer.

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
