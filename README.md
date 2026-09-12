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
Model and reasoning selections are saved as provider defaults. Work items can run
through Codex with a selected Ollama or LM Studio model; see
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
by default. It discovers the `lms` CLI and can start or stop a server that ai-agile
started. Existing servers remain running when disconnected.

Models and Codex reasoning efforts come from the runtime. Ollama and LM Studio do not
expose an effort-level catalog through the endpoints used here, so the UI labels that
information unavailable. Missing Codex allowance is shown as unavailable, not zero.
Diagnostics retain bounded failure messages, never raw subprocess output or secrets.

The settings flow follows T3 Code's provider configuration and status probe pattern,
using the [Codex app-server protocol](https://learn.chatgpt.com/docs/app-server),
the [Ollama local API](https://docs.ollama.com/api/introduction), and the
[LM Studio OpenAI-compatible API](https://lmstudio.ai/docs/developer/openai-compat).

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
# Existing Node test suites plus the Jest Run lifecycle suite
$ pnpm test

# Run either unit-test lane independently
$ pnpm test:node
$ pnpm test:jest

# Build and run model-independent Electron E2E tests
$ pnpm test:e2e

# Build and manually run tests against installed local models
$ pnpm test:e2e:local
```

Jest tests the public Run contract and lifecycle: strict IPC payloads, exact Codex
parameters, ordered output, terminal states, fail-closed approvals, cancellation,
forced cleanup, malformed provider data, and secret-safe errors.

The CI-safe Playwright test launches the built Electron app, verifies the renderer
sandbox, creates a project and work item, opens the Run UI, and confirms that app
shutdown leaves no child processes. Tests tagged `@local-model` are excluded from
CI and only run through `pnpm test:e2e:local`. They use Ollama `qwen3:8b` and LM
Studio `qwen/qwen3-vl-8b` by default, skip unavailable runtimes/models, and can be
overridden with `OLLAMA_TEST_MODEL` or `LMSTUDIO_TEST_MODEL`. Playwright output is
kept under ignored `output/playwright/` and is not uploaded by CI.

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
