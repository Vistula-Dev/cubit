# Performance checks

[Performance budgets](../perf-budgets.json) define the blocking limits and warnings. For a local check, run `pnpm build` and then `pnpm perf:e2e`. Run `pnpm perf:compiler` to enforce the React Compiler bailout limit.

## Bundle growth

`pnpm build:bundle` uses Rollup's static import graph and records the resulting sizes in `output/bundle-metrics.json`. The app package excludes this report. `pnpm perf:bundles` checks the latest report. Rebuild after source changes. The full `pnpm build` runs both steps.

To compare locally, save the base build's metrics outside the checkout, build the proposed revision and run `pnpm perf:bundles --base <saved-file>`. Add `--json` for structured output. Without a base, only absolute and architectural checks block.

The Quality workflow compares the PR merge build with its exact base SHA. Pushes to `dev` compare with the previous tip. A cache miss builds the base with its lockfile and the current analyzer. Missing baseline data fails the comparison. The job summary lists changes in bytes, policy limits and the largest chunks.

- `maxBytes` applies to the entire preload and the persistence worker bootstrap. Equality passes.
- `warnBytes` and `blockBytes` apply to growth in main startup JS, renderer entry JS, renderer startup JS and startup CSS. Reaching a threshold triggers it. Investigate unexpected eager imports before changing a threshold.
- Empty policies report total emitted JS and lazy renderer JS. Startup follows static imports transitively, counting shared chunks once per graph. External packages and dynamic imports are outside that measurement. Entry sizes overlap startup sizes, so do not sum them.
- React DOM server code, designated tab views and workspace tools must stay outside the eager graph. Extend the checks in [the analyzer](../scripts/perf/build.ts) when adding a new boundary.

## Runtime and history

The independent runtime job runs [performance scenarios](../e2e/performance.spec.ts) with fresh data and a fake provider. It enforces startup, warm tab switching, typing and streaming ceilings with the existing CI multiplier. Conversation restoration includes a page reload. First Ideas open and restoration are reported separately from warm switches.

[Nightly performance](../.github/workflows/performance.yml) runs against `dev` at 03:17 UTC and supports manual dispatch. Scheduled workflows start once present on GitHub's default branch. The stress scenario restores 700 Work Items and 24 tabs, samples process working sets before, during and immediately after tab use, and exercises tab switching. Memory includes shared pages and may stay allocated after closing tabs. Treat this as a trend signal. Run locally with `CUBIT_STRESS=1` and `pnpm exec playwright test e2e/performanceStress.spec.ts`.

The nightly job also exercises long conversation restoration and builds a Linux AppImage without publishing. Three fresh launches of the unpacked executable provide median timings. The summary compares the latest run with the previous run and the oldest of up to 30 runs. A rolling cache holds up to 90 successful samples and may restart after eviction. Download the history artifact for raw measurements. Review sustained growth even if individual PRs stayed below warning thresholds.

## Runtime telemetry

- **Main process (`src/main/performance/PerformanceTracker.ts`):**
  - Records startup milestones (`appReady`, `diagnosticsInitialized`, `settingsLoaded`, `providersRegistered`, `conversationsRegistered`, `windowCreated`, `windowReadyToShow`).
  - Times IPC handlers (`TrustedIpc`), persistence reads/writes (`PersistenceService`), Git subprocess spawns (`git`), and provider checks (`ProviderManager`), plus counts IPC broadcasts and subprocess spawns.
  - Uses bounded ring buffers (200 samples per metric, 100 slow events) so instrumentation never grows unbounded in memory.
  - Set `CUBIT_PERF_LOG=1` when running `pnpm dev` to log slow operations to the terminal as they happen.
- **Renderer process (`src/renderer/src/utils/performanceTelemetry.ts`):**
  - Passively records paint milestones (`rendererFirstPaint`, `rendererFirstContentfulPaint`, `rendererMounted`), Chromium `longtask` entries, and root `<Profiler id="CubitApp">` commit durations without triggering React re-renders.
  - Flushes buffered samples to the main process on a low-frequency visibility-aware cadence (and on `pagehide` or `cubit:perf-flush`).
- **Diagnostics integration:**
  - Every captured or exported Diagnostic Report includes `evidence.performance` with the latest runtime snapshot, automatically passed through `redactDiagnostic`.
- **IPC access:**
  - Query `window.api.performance.request({ action: 'snapshot' })` or `{ action: 'reset' }` from tests and dev tooling.
