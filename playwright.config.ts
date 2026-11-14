import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  outputDir: 'output/playwright/test-results',
  preserveOutput: 'failures-only',
  forbidOnly: Boolean(process.env.CI),
  workers: 1,
  reporter: 'list',
  use: { screenshot: 'only-on-failure', trace: 'retain-on-failure', video: 'off' }
})
