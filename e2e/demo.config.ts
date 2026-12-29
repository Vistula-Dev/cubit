import { defineConfig } from '@playwright/test'

/** Runs one scenario for `pnpm demo` and keeps its window open for the reviewer. */
export default defineConfig({
  testMatch: 'support/openDemo.ts',
  outputDir: '../output/playwright/demo-results',
  timeout: 0,
  reporter: 'line'
})
