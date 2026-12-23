# Cubit

Upgrading a pre-alpha installation? Follow the [manual transition guide](docs/brand-transition.md).

Task management with agentic coding workflows, by Vistula Development.

See [Releasing Cubit](docs/releasing.md) for platform packages, signing credentials, and the
GitHub Actions release workflow.

## Architecture and domain context

Before changing Projects, Ideas, Work Items, agent execution, or provider integration, read the
shared [domain language](CONTEXT.md). It holds the current invariants. The
[agentic execution design](docs/agentic-execution-design.md) is a historical record of the
decisions behind them.

The source follows Electron's processes:

- `src/main` owns all authoritative state, Agent Runtimes, Git, and integrations, with one folder
  per domain.
- `src/preload` exposes the narrow `window.api` bridge.
- `src/renderer` shows projections of that state. `app` composes the window: its frame, navigation,
  and the content of each tab. Each feature has a folder under `components`, and `views` holds what a
  tab shows. `components/workbench` holds the tabs and what features may use from the window, such as
  commands and settings. `models` holds rules without interface code, and `integrations` one folder
  per external service. "Workspace" always means the Git worktree of a Work Item.
- `src/shared` holds the schemas and types that cross the process boundary.

## Providers

Open **Provider Settings** to configure Codex, Claude Code, Antigravity, Ollama, and LM Studio
independently. Leave the
executable blank for PATH/common-install discovery, or choose a native executable.
Windows Codex npm launchers are resolved to their native binary without a shell.
Save configuration changes, then **Refresh status and models** or **Start / connect**.
Model and reasoning selections are saved as provider defaults. Each Conversation uses the Model
Target you select for it. Difficulty estimates run in isolated inspection and estimate Turns, which
must list and inspect relevant repository files before their JSON result is accepted; see
[Provider Settings](docs/provider-settings.md) for the boundary and manual procedure.

Codex uses your normal CLI login and optional Codex home. Sign in with `codex login`
for that home, or import a text file containing only an API key. Imported keys are
encrypted with Electron `safeStorage`, never returned to the renderer, and passed
to Codex over stdin with in-memory credential storage. Import does not modify the
source file or migrate an existing CLI login's credential storage.

Ollama connects only to `127.0.0.1` on the configured port. **Start / connect** reuses
an existing server or starts an app-owned server. **Stop / Cancel** and application
shutdown terminate owned process trees; disconnecting never kills an external server.

Provider configuration is part of [`settings.json`](docs/settings.md) in Electron's user-data
directory. `providers.json` beside it holds only the encrypted Codex credential.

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

Right-click a tab for pinning, closing other/right/all tabs, reopening the last closed tab,
splitting, maximizing its group, or moving/copying it into a floating window. Pinned tabs stay
at the front and survive bulk close commands. Ctrl-click selects multiple tabs; Shift-click
selects a range. Drag selected tabs together, or use the group handle to drag the whole group.
Hover over a tab while dragging to activate it.

Split commands copy the view, including when it is the group's only tab. **Split Editor in Group**
shows two independent views inside one tab; its menu can change orientation or join them again.
Joining protects the secondary view's unsaved draft and leaves the primary draft intact.
The **Arrange tabs** menu also offers locked groups and Single, Two Columns, Two Rows,
Three Columns, and 2×2 Grid layouts. Ordinary navigation opens elsewhere when a group is locked;
explicit drops can still enter it. Each group has its own preview slot.

Drag a tab or group outside the app to detach it, or use its window menu commands. Floating
windows save their own tabs and drafts, restore their position after restarting, and receive
live Conversation and Project updates. Moving a view saves it before removing the original.

Keyboard controls (Ctrl also accepts Cmd where applicable):
Ctrl+P opens search. Ctrl+K starts an editor-command chord when a tab is active; in an empty
workspace, it retains the previous search shortcut.

| Shortcut                                | Action                                        |
| --------------------------------------- | --------------------------------------------- |
| Ctrl+W / Ctrl+F4                        | Close the current tab                         |
| Ctrl+Shift+T                            | Reopen the last closed tab                    |
| Ctrl+Tab / Ctrl+Shift+Tab               | Next / previous tab                           |
| Ctrl+PageDown / Ctrl+PageUp             | Next / previous tab                           |
| Ctrl+Shift+PageDown / Ctrl+Shift+PageUp | Move tab right / left                         |
| Ctrl+1…9                                | Focus an editor group                         |
| Ctrl+Alt+Arrow                          | Focus the neighboring group                   |
| Ctrl+\\                                 | Copy the current view into a right split      |
| Ctrl+K, Ctrl+Arrow                      | Move the current tab to the neighboring group |
| Ctrl+K, M                               | Toggle maximized group                        |
| Ctrl+K, W                               | Close unpinned tabs in the current group      |
| Ctrl+K, Shift+Enter                     | Toggle pinning                                |
| Ctrl+K, O                               | Copy the view into a floating window          |
| Ctrl+K, Ctrl+Shift+\\                   | Toggle split inside the current tab           |
| Ctrl+K, Left / Right                    | Focus the first / second in-tab view          |

## Recommended IDE Setup

- [VSCode](https://code.visualstudio.com/) + [ESLint](https://marketplace.visualstudio.com/items?itemName=dbaeumer.vscode-eslint) + [Prettier](https://marketplace.visualstudio.com/items?itemName=esbenp.prettier-vscode)

## Project Setup

### Install

```bash
$ pnpm install
```

If an earlier install left `pnpm dev` failing with `Error: Electron uninstall`, restore
the executable after installing the updated dependencies:

```bash
$ pnpm rebuild electron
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

GitHub Actions runs the same `pnpm check`, a production build, and the Electron tests for every
pull request and when code is pushed to `dev`. A Windows job also runs the test suites, because some
regressions only appear there.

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

Tests sit in the folder of the process they cover (`tests/main`, `tests/renderer`, `tests/preload`,
`tests/shared`), and `tests/main` repeats the folders of `src/main`. A new test uses `node:test` (`*.test.ts`) unless it needs Jest's module mocks or
spies, or extends an existing `*.jest.ts` suite.

Jest tests the public Conversation contract and lifecycle: strict IPC payloads, exact Codex
parameters, thread resume, ordered output, terminal states, fail-closed approvals,
interruption, malformed provider data, directory isolation, and secret-safe errors.

The Playwright tests launch the built Electron app against a fake Codex app-server, with one spec
per feature in `e2e/` and shared steps in `e2e/support/`. The fake server's protocol lives in
`tests/support/fakeCodex.ts` and also serves the Jest suites. Playwright output is kept under
ignored `output/playwright/`; CI uploads it only when a test fails.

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
