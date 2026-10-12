# ai-agile

An Electron application with React and TypeScript

## Architecture and domain context

Before changing Projects, Work Items, agent execution, or provider integration, read the shared
[domain language](CONTEXT.md) and the accepted
[agentic execution design](docs/agentic-execution-design.md). The design also contains the proposed
Jira replanning order and identifies which parts of the current Run prototype should be preserved or
replaced.

## Local providers

Open **Provider Settings** to configure Codex, Ollama, and LM Studio independently. Leave the
executable blank for PATH/common-install discovery, or choose a native executable.
Windows Codex npm launchers are resolved to their native binary without a shell.
Save configuration changes, then **Refresh status and models** or **Start / connect**.
Model and reasoning selections are saved as provider defaults. Project Conversations use
the configured Codex model under enforced read-only repository access. Execution proposals use
the selected Ollama or LM Studio model through isolated Codex inspection and estimate Turns, which must list
and inspect relevant repository files before its JSON result is accepted; see
[Provider Settings](docs/provider-settings.md) for the boundary and manual procedure.

Codex uses your normal CLI login and optional Codex home. Sign in with `codex login`
for that home, or import a text file containing only an API key. Imported keys are
encrypted with Electron `safeStorage`, never returned to the renderer, and passed
to Codex over stdin with in-memory credential storage. Import does not modify the
source file or migrate an existing CLI login's credential storage.

Ollama connects only to `127.0.0.1` on the configured port. **Start / connect** reuses
an existing server or starts an app-owned server. **Stop / Cancel** and application
shutdown terminate owned process trees; disconnecting never kills an external server.
Configuration is stored in `providers.json` in Electron's user-data directory.

LM Studio uses its local `/api/v1/models` endpoint on `127.0.0.1:1234`
by default. It discovers the `lms` CLI and can start a server when needed. Because
the CLI does not expose verifiable instance ownership, servers remain running when disconnected.

Models and Codex reasoning efforts come from the runtime. Ollama and LM Studio do not
expose an effort-level catalog through the endpoints used here, so the UI labels that
information unavailable. Missing Codex allowance is shown as unavailable, not zero.
Diagnostics retain bounded failure messages, never raw subprocess output or secrets.

The settings flow follows T3 Code's provider configuration and status probe pattern,
using the [Codex app-server protocol](https://learn.chatgpt.com/docs/app-server),
the [Ollama local API](https://docs.ollama.com/api/introduction), and the
[LM Studio OpenAI-compatible API](https://lmstudio.ai/docs/developer/openai-compat).

## Workspace tabs

Drag a Project, Work Item, Conversation, or Inbox from the sidebar into the central workspace to
open a permanent tab. Drag tabs along a tab strip to reorder them, or into another group to move
them. Drop near the left, right, top, or bottom edge of a view to create a 50–50 split.
Sidebar drops open a separate view, even when that item is already open. Hold Ctrl while dragging
a tab to copy its view. Views share the same underlying item, with separate drafts and scroll positions.

Each group keeps its own selected tab. Resize the dividers with the mouse or arrow keys;
double-click a divider to restore equal sizes. The **Arrange tabs** menu provides keyboard-accessible
reordering, splitting, and moving between groups. Empty groups collapse automatically. Tab drafts,
group selections, and split proportions are restored when the application reopens.

## Recommended IDE Setup

- [VSCode](https://code.visualstudio.com/) + [ESLint](https://marketplace.visualstudio.com/items?itemName=dbaeumer.vscode-eslint) + [Prettier](https://marketplace.visualstudio.com/items?itemName=esbenp.prettier-vscode)

## Project Setup

### Install

```bash
$ pnpm install
```

### Development

```bash
$ pnpm dev
```

### Code quality before pushing

Every `git push` automatically runs `pnpm check` through Husky. The push is
stopped if formatting, linting, TypeScript validation, or tests fail.

```bash
# Run every check that must pass before pushing
$ pnpm check

# Check ESLint only
$ pnpm lint

# Fix ESLint issues that can be fixed automatically
$ pnpm lint --fix

# Check Prettier formatting only
$ pnpm format:check

# Fix Prettier formatting
$ pnpm format

# Check TypeScript only
$ pnpm typecheck

# Run tests only
$ pnpm test
```

ESLint reports the file, line, rule, and problem to fix. Run `pnpm lint --fix`,
then fix any remaining errors manually. Prettier reports unformatted files;
run `pnpm format`. TypeScript reports type errors that must be corrected in the
listed files. Tests report the failing test and assertion. Run `pnpm check`
again before pushing; success means all checks passed.

GitHub Actions runs the same `pnpm check`, a production build, and the CI-safe
Electron test for every pull request and when code is pushed to `dev`.

### Testing

```bash
# Node suites plus the Jest Project and Conversation lifecycle suites
$ pnpm test

# Run either test lane directly
$ pnpm test:node
$ pnpm test:jest

# Build and run the Electron E2E test
$ pnpm test:e2e

```

Jest tests the public Conversation contract and lifecycle: strict IPC payloads, exact Codex
parameters, thread resume, ordered output, terminal states, fail-closed approvals,
interruption, malformed provider data, directory isolation, and secret-safe errors.

The CI-safe Playwright tests launch the built Electron app, verify the renderer sandbox,
exercise Git-backed Project validation, open the Conversation composer, and check the Work Item
timeline and Automation view. Playwright output is kept under ignored `output/playwright/` and is
not uploaded by CI.

Husky blocks a local push when `pnpm check` fails. The GitHub Actions `required` job
reports failures on pull requests, but this private repository cannot enforce that
status as a merge requirement on GitHub Free for organizations; protected branches
for private repositories require a paid plan. GitHub Free still includes 2,000
private-repository Actions minutes per month. See GitHub's
[protected-branch availability](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches)
and [Actions allowances](https://docs.github.com/en/billing/concepts/product-billing/github-actions).

### Build

```bash
# For windows
$ pnpm build:win

# For macOS
$ pnpm build:mac

# For Linux
$ pnpm build:linux
```
