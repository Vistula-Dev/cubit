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
