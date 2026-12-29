# Developing Cubit

## Local setup

```sh
pnpm install --frozen-lockfile
pnpm dev
```

If Electron's executable is missing after an earlier install, run `pnpm rebuild electron` after installing the current dependencies. The extractor override in [`pnpm-workspace.yaml`](../pnpm-workspace.yaml) fixes an issue that could truncate extracted files.

See [`package.json`](../package.json) for the available scripts and pnpm version. See [Releasing Cubit](releasing.md) for platform packaging.

To style the GitHub pull request requirements in the real Work Item sidebar, run:

```sh
pnpm dev:github-requirements
```

This builds the Electron main process and preload, starts a Vite renderer with hot reload, and opens an isolated demo session with fake GitHub responses. It creates a temporary Project and Work Item automatically, without running tests or any agent workflow or modifying your normal application data. Edit the renderer components and styles to see updates immediately. Enter `1`, `2`, `3`, or `4` in the terminal to switch between required and optional checks, unavailable requirements, optional checks only, and all requirements satisfied. Close the demo window or enter `q` to close the session and delete its temporary data. Main process and preload changes require restarting the command.

## Source layout

- `src/main` owns authoritative application state, Agent Runtimes, Git, and integrations. Its folders follow the application domains.
- `src/preload` exposes the narrow `window.api` bridge.
- `src/renderer/src` renders projections of application state. `app` composes the window frame, navigation, and tab content. `views` holds the contents of individual tabs, `components` groups UI by feature, and `components/workbench` handles tabs and shared window features such as commands and settings. `models` holds logic independent of the UI, and `integrations` groups renderer-side code by external service.
- `src/shared` holds schemas and types used across the process boundary.

## Checks and tests

Husky runs `pnpm check:commit` before commits and `pnpm check:push` before pushes. For docs-only staged changes, `pnpm check:commit` checks formatting on the affected files only; otherwise it runs `pnpm check-fast` (cached formatting, lint, and parallel incremental TypeScript checks; set `CUBIT_FULL_COMMIT_CHECK=1` to force `pnpm check-fast`). On push, `pnpm check:push` runs formatting only for docs-only changes, or runs static checks plus only the tests affected by the pushed commits (capped to the closest suites for wide changes; set `CUBIT_FULL_PUSH_CHECK=1` to run the full `pnpm check` locally). Run `pnpm check` directly to execute all static checks, the cached React Compiler check, and the full Node and Jest suites. For individual checks, use the scripts in [`package.json`](../package.json).

Place tests under `tests/main`, `tests/renderer`, `tests/preload`, or `tests/shared`, according to the process they cover. Under `tests/main`, mirror the domain folders in `src/main`. Use `node:test` (`*.test.ts`) for new tests. Use Jest (`*.jest.ts`) when a test needs Jest's module mocks or spies, or when extending an existing Jest suite. The Conversation lifecycle suite covers IPC validation, Codex request parameters, thread resume, ordered output, terminal states, approvals, interruption, directory isolation, and safe handling of malformed data and errors.

Playwright launches the built Electron app. Put feature specs in `e2e/` and shared steps in `e2e/support/`. The fake Codex app-server protocol in `tests/support/fakeCodex.ts` serves both Playwright and Jest. Run `pnpm test:e2e` to build and run the Electron suite, or use `pnpm exec playwright test e2e/<feature>.spec.ts` to run a single spec against a current build. Failed runs retain output under `output/playwright/`.

The [quality workflow](../.github/workflows/quality.yml) runs on pull requests and pushes to `dev`. Docs-only pull requests run only `docs-check` (`pnpm format:check`). For code changes and pushes to `dev`, `checks` (full `pnpm check` with cached ESLint, Prettier, TypeScript, React Compiler, and Jest caches), `build` (production bundle build, bundle budget check, and `out/` upload), `windows-node-tests`, and `windows-jest-tests` run in parallel. Once `build` finishes, eight parallel Ubuntu Playwright `e2e` shards and two parallel `windows-e2e` jobs download `out/` and run the Electron specs (uploading Playwright artifacts on failure). All E2E jobs exclude local-model Playwright tests.

The [main source workflow](../.github/workflows/main-source.yml) fails every pull request to `main` unless it comes from this repository's `dev` branch.
