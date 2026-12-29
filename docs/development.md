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

The [quality workflow](../.github/workflows/quality.yml) runs on pull requests and pushes to `dev`. Docs-only pull requests run only `docs-check`. Code changes run `checks`, `build`, `windows-node-tests` and `windows-jest-tests` in parallel. After a successful build, bundle comparison, runtime benchmarks, eight Ubuntu Playwright shards and two Windows Playwright jobs run independently. A failed performance check leaves the E2E results available. Local-model tests are excluded. See [performance checks](performance.md) for thresholds and scheduled workloads.

The [main source workflow](../.github/workflows/main-source.yml) fails every pull request to `main` unless it comes from this repository's `dev` branch.

## Pull requests with visible changes

Their description needs a **Screenshots** section and a **How to test** section.

The [visual changes workflow](../.github/workflows/visual-changes.yml) fails a pull request that changes `src/renderer` without an image and steps directly under a "How to test" heading. It runs again when the description or labels change. If nothing looks different, such as after a refactor, add the `no-visual-change` label. The check cannot tell whether an image shows the right thing, and it does not notice visible changes made outside `src/renderer`.

### How to test

Write numbered steps that someone can follow without reading code:

1. Start with `gh pr checkout <number>`, `pnpm install` and `pnpm dev`. Mention any setup, such as a connected GitHub account.
2. Say what to open and click, and what should appear after each action.
3. Include a case that should be refused or stay unchanged, if there is one.

### Screenshots

1. In the Playwright spec that covers the change, save the view with `page.screenshot({ path: join(process.cwd(), 'output/playwright/<name>.png') })`. Specs use a fake Codex and a temporary data directory, so the images contain no personal data. For a "before" image, run the same capture on the base branch.
2. Run `pnpm build:bundle`, then `pnpm exec playwright test e2e/<feature>.spec.ts`. Open the images and check that they show the change.
3. From the pull request branch, run `pnpm pr:screenshots output/playwright/<name>.png [...]`. It pushes the images to the `pr-screenshots` branch and prints Markdown for the **Screenshots** section. Use a table for before and after.

The repository is public, so never publish screenshots of your own Cubit data. The `pr-screenshots` branch holds only images and is never merged. Links point to a commit, so later uploads do not change them. Do not delete or rewrite the branch: older pull requests would lose their images.
