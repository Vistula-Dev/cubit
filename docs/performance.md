# Performance Tracking and Checks

Cubit tracks build-time and runtime performance against a single authoritative budget file: [`perf-budgets.json`](../perf-budgets.json).

## Automated checks

| Command              | What it checks                                                                                                                                                                                              | Where it runs                                                   |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `pnpm perf:compiler` | Counts `babel-plugin-react-compiler` `CompileError` bailouts across `src/renderer/src` against `reactCompiler.maxBailouts`.                                                                                 | `pnpm check`, CI `required`                                     |
| `pnpm perf:bundles`  | Checks built bundle sizes in `out/` (renderer JS/CSS, preload, main, persistence worker) against `bundles.*`.                                                                                               | `pnpm perf:check`, CI `required` & `windows` after `pnpm build` |
| `pnpm perf:check`    | Runs both `pnpm perf:compiler` and `pnpm perf:bundles`.                                                                                                                                                     | Local & agent verification                                      |
| `pnpm perf:e2e`      | Runs [`e2e/performance.spec.ts`](../e2e/performance.spec.ts) on the built Electron app (startup, tab switch, typing latency, streaming throughput) and writes `output/playwright/performance-metrics.json`. | Local & CI Playwright suite                                     |

Pass `--json` to `node scripts/perf/check-react-compiler.ts --json` or `node scripts/perf/check-bundles.ts --json` for machine-readable output.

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

## Tightening budgets

Each entry in [`perf-budgets.json`](../perf-budgets.json) records the current regression ceiling (`maxBytes`, `maxBailouts`, `maxMs`), the long-term target, and the tracking GitHub issue (`#95`–`#106`). When an optimization PR improves a metric, tighten the corresponding ceiling in `perf-budgets.json` in the same PR so future changes cannot regress it.
