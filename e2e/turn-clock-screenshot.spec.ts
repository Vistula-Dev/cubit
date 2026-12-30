import { join } from 'node:path'
import { expect } from '@playwright/test'
import { app, page, test } from './support/app'
import { createRepository } from './support/repository'
import { createAndOpenProject, topMenuAction } from './support/steps'

test('capture a waiting conversation', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 800))
  await createAndOpenProject(await createRepository())
  await topMenuAction('File', 'New Conversation')
  await page.getByRole('combobox', { name: 'Permission level' }).click()
  await page.getByRole('option', { name: 'Always ask', exact: true }).click()
  const composer = page.getByRole('textbox', { name: 'Message', exact: true })
  await composer.fill('PERMISSION_NO_DETAILS')
  await composer.press('Enter')
  await expect(page.getByRole('button', { name: 'Allow once', exact: true })).toBeVisible()
  await expect(page.getByRole('main').getByText('Waiting for you', { exact: false })).toBeVisible()
  await page.screenshot({ path: join(process.cwd(), 'output/playwright/turn-clock.png') })
})

test('elapsed time advances during an active conversation', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 800))
  await createAndOpenProject(await createRepository())
  await topMenuAction('File', 'New Conversation')
  const composer = page.getByRole('textbox', { name: 'Message', exact: true })
  await composer.fill('CHANGE_AND_WAIT')
  await composer.press('Enter')
  await expect(page.getByRole('main').getByText(/Elapsed (?:[2-9]|\d{2,}) seconds/)).toBeVisible({
    timeout: 15_000
  })
})

test('elapsed time remains frozen while a permission is pending', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 800))
  await createAndOpenProject(await createRepository())
  await topMenuAction('File', 'New Conversation')
  await page.getByRole('combobox', { name: 'Permission level' }).click()
  await page.getByRole('option', { name: 'Always ask', exact: true }).click()
  const composer = page.getByRole('textbox', { name: 'Message', exact: true })
  await composer.fill('PERMISSION_COMMAND_DELAYED')
  await composer.press('Enter')
  const clock = page.getByRole('main').getByText(/Waiting for you · Elapsed/)
  await expect(clock).toContainText(/Elapsed (?:[1-9]\d*) seconds?/)
  const pausedTime = await clock.textContent()
  await page.waitForTimeout(3000)
  await expect(clock).toHaveText(pausedTime!)
  await expect(page.getByRole('button', { name: 'Allow once', exact: true })).toBeVisible()
})
