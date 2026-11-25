# OpenCode provider

Adds OpenCode as a fifth provider, alongside Codex, Claude Code, Ollama and LM Studio. With it,
Conversations, implementation runs, difficulty estimates, implementation plans and generated
text (commit messages, PR summaries) work on any model that the user's OpenCode installation
can reach.

## Protocol choice

OpenCode can be driven in three ways:

| Option                                    | Transport                                  | Used by      |
| ----------------------------------------- | ------------------------------------------ | ------------ |
| `opencode acp` (Agent Client Protocol v1) | JSON-RPC 2.0, JSON lines over stdio        | Zed, editors |
| `opencode serve` plus `@opencode-ai/sdk`  | HTTP and SSE on a local port with password | T3 Code      |
| `opencode run --format json`              | one process per prompt                     | scripts      |

**Decision: ACP.** It is the same shape as the Codex app-server (JSON-RPC over stdio), so the
existing `OwnedProcess` handles framing, timeouts, cancellation and process-tree cleanup
unchanged. ACP needs no port, no password and no new dependency. We do not need T3 Code's
HTTP server, because Cubit never connects to an OpenCode server it did not start.

Probed against OpenCode 1.19.6 on this machine:

- `initialize` → `agentCapabilities.sessionCapabilities.resume`, `promptCapabilities.image`.
- `session/new {cwd, mcpServers: []}` → `sessionId` (`ses_…`) and `configOptions`. The
  `model` option lists every model OpenCode can reach (`opencode/big-pickle`,
  `lmstudio/qwen/qwen3-coder-30b`, …). The `mode` option lists `build` and `plan`. There is no
  reasoning-effort option.
- `session/set_model {sessionId, modelId}` switches the model.
- `session/prompt {sessionId, prompt: ContentBlock[]}` streams `session/update` notifications,
  then resolves with `{stopReason: 'end_turn' | 'cancelled' | …}`.
- Updates used: `agent_message_chunk`, `agent_thought_chunk`, `tool_call`,
  `tool_call_update` (with `kind`, `status`, `rawInput`, `content`, `locations`).
- `session/request_permission` is a client request. Answer it with
  `{outcome: {outcome: 'selected', optionId}}`, picking an option whose `kind` is `allow_once`
  or `reject_once`. A rejection fails only that tool call, not the Turn.
- `session/resume {sessionId, cwd, mcpServers}` in a new process continues the session with
  its history, without replaying it.
- `session/cancel {sessionId}` (a notification) stops the Turn.
- JSON-RPC requests work without the `"jsonrpc": "2.0"` field, which `OwnedProcess` omits.

## Sandbox enforcement

By default OpenCode runs edits and shell commands without asking. Cubit starts `opencode acp`
with `OPENCODE_CONFIG_CONTENT` set to
`{"permission":{"edit":"ask","bash":"ask","webfetch":"ask","external_directory":"ask"}}`.
Inline configuration overrides a project's `opencode.json`. This was verified: a project
config with `edit: allow` still produced a permission request. Reads, globs, greps and
listings stay allowed without asking.

Permission requests are then handled the same way as in `ClaudeCodeTurn`:

- `read-only`: decline edits. Forward commands to Cubit's approval flow.
- `workspace-write`: decline edits whose path is outside `cwd`. Forward everything else.
- `danger-full-access`: forward everything.
- No listener handled the approval: decline (fail closed).

## Architecture

```
src/main/providers/openCode/
  OpenCodeProcess.ts     implements AgentRuntimeProcess. Owns one `opencode acp` OwnedProcess
                         and maps the Codex methods (thread/start, thread/resume, turn/start,
                         turn/interrupt, thread/unsubscribe, skills/list,
                         experimentalFeature/list) onto ACP.
  OpenCodeTurn.ts        one session/prompt. Translates session/update and
                         session/request_permission into Codex notifications (item/started,
                         item/completed, item/agentMessage/delta, item/reasoning/
                         summaryTextDelta, item/*/requestApproval, turn/completed).
  openCodeItems.ts       ACP tool_call → Codex item (commandExecution with commandActions,
                         fileChange, dynamicToolCall).
  openCodeProtocol.ts    Zod schemas for the ACP messages listed above.
```

Mapping:

| Codex surface               | OpenCode ACP                                                                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `thread/start`              | `session/new`. The thread id is the `ses_…` id.                                                                                                  |
| `thread/resume`             | `session/resume`. Falls back to an error if the session no longer exists.                                                                        |
| `developerInstructions`     | Sent as a leading text block in the first prompt of a new session.                                                                               |
| `turn/start` `model`        | `session/set_model` when it differs from the session's current model.                                                                            |
| `turn/start` `effort`       | Not supported. Models report `efforts: null`.                                                                                                    |
| `turn/start` `outputSchema` | Prompt suffix asking for JSON only that matches the schema. The final agent text, with any code fence removed, is emitted as the `agentMessage`. |
| `turn/interrupt`            | `session/cancel`. Pending permissions are declined.                                                                                              |
| text, image and skill input | ACP `text` and `image` blocks. A skill becomes a text instruction.                                                                               |
| process exit during a Turn  | `turn/completed` with status `failed`.                                                                                                           |

`ProviderManager` gets an `openCodeStatus()` health check. It starts the ACP process, takes the
version from `initialize`, and reads model ids from `opencode models`, which prints one
`provider/model` per line. A `session/new` would also list models, but every check would then
leave an empty session in the user's OpenCode history. Authentication is reported as `null`,
because OpenCode has many credential sources. A check with zero models reports "OpenCode has no
models. Run opencode auth login, then refresh."

A `read` of a directory lists it. OpenCode marks this in `rawOutput.metadata.display.type`, and
Cubit then reports the call as a `listFiles` action, as difficulty estimates require.

Executable discovery: `opencode.exe` on `PATH`. On Windows, npm and pnpm install only a `.cmd`
shim, which Cubit cannot launch. Discovery therefore reads the shim and follows its quoted
`opencode.exe` path, and also checks the npm layout `node_modules/opencode-ai/bin/opencode.exe`.
`~/.opencode/bin` is added for the curl installer.

Environment: `providerEnvironment()` plus `OPENCODE_CONFIG_CONTENT`. Provider API keys that
are set only as environment variables (`OPENAI_API_KEY` and similar) are not forwarded, which
matches the secret boundary Codex has. Credentials from `opencode auth login` (`auth.json`)
work.

Renderer: `opencode` is added to `providerIds` and `providerNames` and gets a settings default.
Its icon is `OpenCodeIcon`, which draws OpenCode's square logo mark (`assets/opencode-logo.svg`,
from opencode.ai/brand) as a CSS mask in the current text colour, so it follows the theme. It
counts as a hosted runtime in `modelTargetName` and `selectedIcon`. The "Signed in" line stays
hidden because `authenticated` is `null`.

## Out of scope (v1)

- Reasoning-effort variants (ACP does not expose them).
- Usage allowance (OpenCode reports cost, not limits).
- CLI updates through `opencode upgrade`.
- A custom config or home directory.
- Connecting to an external `opencode serve`.
- MCP elicitation.

## Tests

`tests/openCode.test.ts`, with a fake ACP agent script run through `process.execPath`, the
same way `tests/claudeCode.test.ts` does it:

1. A Turn streams text and reasoning deltas and completes with `completed`.
2. A tool call becomes `item/started` and then `item/completed` (`commandExecution` with a
   `read` action).
3. An edit permission is forwarded, and approving it answers `allow_once`.
4. In read-only mode an edit permission is declined without being forwarded (`reject_once`).
5. In workspace-write mode an edit outside `cwd` is declined.
6. An interrupt sends `session/cancel` and completes with `interrupted`.
7. A structured-output Turn emits fenced JSON as a clean `agentMessage`.
8. The process exiting mid-Turn completes it with `failed`.

`tests/providers.test.ts`: update the provider-count and settings assertions.
Manual check: run `pnpm dev`, then Provider Settings → OpenCode → Refresh, and confirm the
model list. Run a Conversation Turn with `opencode/big-pickle` (free) that reads a file.
