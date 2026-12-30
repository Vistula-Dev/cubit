import { expect, type Page } from '@playwright/test'
import { app, closeApp, launchApp, page, test } from './support/app'
import { rememberTerminal, expectTerminalRetained } from './support/terminalRetention'
import { createAndOpenProject, openInboxMenu, topMenuAction } from './support/steps'

async function expectScheme(target: Page, scheme: 'dark' | 'light'): Promise<void> {
  await expect(target.locator('html')).toHaveAttribute('data-mantine-color-scheme', scheme)
  await expect(target.locator('body')).toHaveCSS(
    'background-color',
    scheme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(27, 27, 31)'
  )
}

test('Theme follows native appearance across windows and persists on restart', async () => {
  await expectScheme(page, 'dark')
  await openInboxMenu()
  await page.getByRole('tab', { name: 'Inbox', exact: true }).click({ button: 'right' })
  const opened = app!.waitForEvent('window')
  await page.getByRole('menuitem', { name: 'Copy into New Window', exact: true }).click()
  const floating = await opened
  await expectScheme(floating, 'dark')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Settings', exact: true })
  await modal.getByRole('tab', { name: 'Appearance', exact: true }).click()
  for (const [label, source] of [
    ['Light', 'light'],
    ['Dark', 'dark'],
    ['Match system', 'system'],
    ['Light', 'light']
  ] as const) {
    await modal.getByLabel('Theme', { exact: true }).click()
    await page.getByRole('option', { name: label, exact: true }).click()
    await modal.getByRole('button', { name: 'Save', exact: true }).click()
    await expect
      .poll(() => app!.evaluate(({ nativeTheme }) => nativeTheme.themeSource))
      .toBe(source)
    const scheme = (await app!.evaluate(({ nativeTheme }) => nativeTheme.shouldUseDarkColors))
      ? 'dark'
      : 'light'
    await expectScheme(page, scheme)
    await expectScheme(floating, scheme)
  }
  await closeApp()
  await launchApp()
  await expectScheme(page, 'light')
})

test('an open terminal changes colors without restarting its shell', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 800))
  await createAndOpenProject()
  await topMenuAction('Terminal', 'New Terminal')
  const panel = page.getByRole('region', { name: 'Terminal panel' })
  const terminal = await rememberTerminal(page, panel)
  await page.evaluate(() =>
    window.api.settings.request({ action: 'patch', patch: { 'appearance.theme': 'light' } })
  )
  await expectScheme(page, 'light')
  await expect(terminal.pane.locator('.xterm-viewport')).toHaveCSS(
    'background-color',
    'rgb(255, 255, 255)'
  )
  await expectTerminalRetained(page, terminal)
})
