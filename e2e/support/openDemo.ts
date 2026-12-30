import { page, test } from './app'

const name = process.env.CUBIT_DEMO!

test(`demo ${name}`, async () => {
  const { openDemo } = (await import(`../demos/${name}.ts`)) as { openDemo: () => Promise<void> }
  await openDemo()
  console.log(`\nDemo ${name} is ready. Close the Cubit window to delete its data.`)
  await page.waitForEvent('close', { timeout: 0 })
})
