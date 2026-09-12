import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  outputDir: 'output/playwright/test-results',
  preserveOutput: 'never',
  forbidOnly: Boolean(process.env.CI),
  workers: 1,
  reporter: 'list',
  use: { screenshot: 'off', trace: 'off', video: 'off' }
})
