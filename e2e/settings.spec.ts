import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import { preferenceFields } from '../src/renderer/src/components/settings/preferenceFields'
import { providerNames } from '../src/shared/providers'
import { restoreProjectConversation } from './support/restoreProjectConversation'
import { openPlace } from './support/openPlace'
import { app, closeApp, launchApp, page, test } from './support/app'
import { createAndOpenProject, openInboxMenu } from './support/steps'

test('app windows are granted only the web permissions the interface uses', async () => {
  const outcome = await page.evaluate(async () => ({
    copied: await navigator.clipboard.writeText('copied').then(
      () => true,
      () => false
    ),
    geolocation: (await navigator.permissions.query({ name: 'geolocation' })).state,
    notifications: await Notification.requestPermission()
  }))
  expect(outcome).toEqual({ copied: true, geolocation: 'denied', notifications: 'denied' })
})

test('grouped settings give each preference one home and link to Git models', async () => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Settings', exact: true })
  await expect(modal.locator('[role="tablist"] h2')).toHaveText([
    'Preferences',
    'Agents',
    'Connections',
    'Cubit'
  ])
  const reset = modal.getByRole('button', { name: 'Reset all saved data' })
  const labels: string[] = []
  for (const name of ['General', 'Appearance', 'Terminal', 'Agents', 'Git & GitHub']) {
    await modal.getByRole('tab', { name, exact: true }).click()
    await expect(reset).toHaveCount(0)
    labels.push(...(await modal.locator('fieldset > div:first-child label[for]').allTextContents()))
  }
  expect(labels.sort()).toEqual(preferenceFields.map((field) => field.label).sort())
  for (const label of ['Remove agent credits', 'Default pull request target']) {
    await expect(modal.getByText(label, { exact: true })).toBeVisible()
  }
  await modal.getByRole('button', { name: /models in Agents/ }).click()
  await expect(modal.getByRole('tab', { name: 'Agents', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  for (const label of ['Commit message model', 'Pull request summary model']) {
    await expect(modal.getByText(label, { exact: true })).toBeVisible()
  }
  await modal.getByRole('tab', { name: 'Advanced' }).click()
  await expect(reset).toBeVisible()
})

test('settings mounts selected controls and caps font results after filtering', async () => {
  await page.evaluate(() =>
    Object.defineProperty(window, 'queryLocalFonts', {
      configurable: true,
      value: async () => Array.from({ length: 100 }, (_, i) => ({ family: 'Test Font ' + i }))
    })
  )
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Settings', exact: true })
  const font = modal.getByRole('combobox', {
    name: 'Interface font',
    exact: true,
    includeHidden: true
  })
  await expect(font).toHaveCount(0)
  await modal.getByRole('tab', { name: 'Appearance', exact: true }).click()
  await font.click()
  await expect(page.getByRole('option')).toHaveCount(50)
  await expect(page.locator('[role="option"] [style*="font-family"]')).toHaveCount(0)
  await font.fill('Test Font 99')
  await expect(page.getByRole('option')).toHaveText(['Test Font 99'])
  await modal.getByRole('textbox', { name: 'Search settings' }).fill('UI font size')
  await expect(modal.locator('[aria-label="UI font size"]')).toHaveCount(1)
  await expect(
    modal.getByRole('button', { name: 'Save', exact: true, includeHidden: true })
  ).toHaveCount(1)
  await expect(font).toHaveCount(0)
})

test('font selectors group built-ins before system fonts and apply independent preferences', async () => {
  const nativeFonts = await page.evaluate(async () => {
    const source = window as Window & { queryLocalFonts?: () => Promise<{ family: string }[]> }
    try {
      return (await source.queryLocalFonts?.())?.length ?? 0
    } catch {
      return 0
    }
  })
  expect(nativeFonts).toBeGreaterThan(0)
  await page.evaluate(() => {
    Object.defineProperty(window, 'queryLocalFonts', {
      configurable: true,
      value: async () => [
        { family: 'Zed Test Font' },
        { family: 'Arial' },
        { family: 'Arial' },
        { family: 'Inter' }
      ]
    })
  })
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Settings', exact: true })
  await modal.getByRole('tab', { name: 'Appearance', exact: true }).click()
  const section = modal.getByRole('region', { name: 'Fonts', exact: true })
  const interfaceFont = section.getByRole('combobox', { name: 'Interface font', exact: true })
  await interfaceFont.click()
  await expect(page.getByRole('option')).toHaveText([
    'JetBrains Mono',
    'Inter',
    'Joan',
    'Atkinson Hyperlegible',
    'Arial',
    'Zed Test Font'
  ])
  await page.getByRole('option', { name: 'Joan', exact: true }).click()
  const chatFont = section.getByRole('combobox', { name: 'Chat font', exact: true })
  await chatFont.fill('Atkinson')
  await page.getByRole('option', { name: 'Atkinson Hyperlegible', exact: true }).click()
  await section
    .getByRole('combobox', { name: 'Code font', exact: true })
    .fill("'Custom Code', monospace")
  await section
    .getByRole('combobox', { name: 'Terminal font family', exact: true })
    .fill('Consolas')
  await modal.getByRole('button', { name: 'Save', exact: true }).click()
  await expect
    .poll(() =>
      page.evaluate(() => {
        const style = document.documentElement.style
        return ['--font-sans', '--font-chat', '--font-mono'].map((key) =>
          style.getPropertyValue(key)
        )
      })
    )
    .toEqual(['Joan', 'Atkinson Hyperlegible', "'Custom Code', monospace"])
  const settings = await page.evaluate(
    async () => (await window.api.settings.request({ action: 'state' })).settings
  )
  expect(settings['terminal.fontFamily']).toBe('Consolas')
  await page.keyboard.press('Escape')
  await createAndOpenProject()
  await restoreProjectConversation(page)
  const editor = page.locator('.conversation-composer .tiptap').first()
  await expect(editor).toHaveCSS('font-family', '"Atkinson Hyperlegible"')
  await editor.fill('Text')
  await editor.press('End')
  await editor.press('Control+e')
  await editor.pressSequentially('code')
  await expect(editor.locator('code')).toHaveCSS('font-family', '"Custom Code", monospace')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  const messages = page.getByRole('region', { name: 'Conversation messages' })
  await expect(messages.locator('.chat-content').first()).toHaveCSS(
    'font-family',
    '"Atkinson Hyperlegible"'
  )
  await expect(messages.locator('code').first()).toHaveCSS(
    'font-family',
    '"Custom Code", monospace'
  )
})

test('font selectors retain built-in choices and manual entry when discovery fails', async () => {
  await page.evaluate(() =>
    Object.defineProperty(window, 'queryLocalFonts', {
      value: async () => {
        throw new Error('Unavailable')
      }
    })
  )
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Settings', exact: true })
  await modal.getByRole('tab', { name: 'Appearance', exact: true }).click()
  const input = modal.getByRole('combobox', { name: 'Interface font', exact: true })
  await input.click()
  await expect(page.getByRole('option')).toHaveText([
    'JetBrains Mono',
    'Inter',
    'Joan',
    'Atkinson Hyperlegible'
  ])
  await input.fill('My Font, sans-serif')
  await modal.getByRole('button', { name: 'Save', exact: true }).click()
  await expect
    .poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--font-sans')))
    .toBe('My Font, sans-serif')
})

test('settings UI and JSON share a local file, recover from invalid external edits, and persist after restart', async () => {
  await openInboxMenu()
  await page.getByRole('tab', { name: 'Inbox', exact: true }).click({ button: 'right' })
  const opened = app!.waitForEvent('window')
  await page.getByRole('menuitem', { name: 'Copy into New Window', exact: true }).click()
  const floating = await opened
  await expect(floating.getByRole('tab', { name: 'Inbox', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Settings', exact: true })
  await modal.getByRole('textbox', { name: 'Search settings' }).fill('UI font size')
  await modal.getByRole('textbox', { name: 'UI font size', exact: true }).fill('18')
  await modal.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => page.evaluate(() => document.documentElement.style.fontSize)).toBe('18px')
  const settingsPath = await page.evaluate(
    async () => (await window.api.settings.request({ action: 'state' })).path
  )
  const document = JSON.parse(await readFile(settingsPath, 'utf8'))
  expect(document['appearance.fontSize']).toBe(18)
  expect(document.providers.codex.model).toBe('fake-model')
  expect(document.credential).toBeUndefined()
  await floating.reload()
  await expect
    .poll(() => floating.evaluate(() => document.documentElement.style.fontSize))
    .toBe('18px')
  await modal.getByRole('tab', { name: 'Advanced', exact: true }).click()
  const json = modal.getByRole('textbox', { name: 'Settings JSON' })
  document['appearance.fontSize'] = 20
  document['sidebar.groupByProject'] = false
  await json.fill(JSON.stringify(document, null, 2))
  await modal.getByRole('button', { name: 'Save JSON', exact: true }).click()
  await expect.poll(() => page.evaluate(() => document.documentElement.style.fontSize)).toBe('20px')
  await expect
    .poll(() => floating.evaluate(() => document.documentElement.style.fontSize))
    .toBe('20px')
  const unsavedJson = JSON.stringify({ ...document, 'terminal.fontSize': 22 })
  await json.fill(unsavedJson)
  await modal.getByRole('tab', { name: 'General', exact: true }).click()
  await modal.getByRole('tab', { name: 'Advanced', exact: true }).click()
  await expect(json).toHaveValue(unsavedJson)
  await writeFile(settingsPath, '{broken')
  await expect(modal.getByRole('alert').first()).toContainText('Invalid settings JSON')
  await expect.poll(() => page.evaluate(() => document.documentElement.style.fontSize)).toBe('20px')
  document['appearance.fontSize'] = 19
  document['removed.setting'] = 'kept'
  await writeFile(settingsPath, JSON.stringify(document))
  await expect.poll(() => page.evaluate(() => document.documentElement.style.fontSize)).toBe('19px')
  await expect
    .poll(() => floating.evaluate(() => document.documentElement.style.fontSize))
    .toBe('19px')
  await expect(modal.getByRole('button', { name: 'Save JSON', exact: true })).toBeDisabled()
  await modal.getByRole('button', { name: 'Reload JSON', exact: true }).click()
  await expect(json).toHaveValue(JSON.stringify(document))
  await expect(modal.getByText('Not used by this version: removed.setting')).toBeVisible()
  await modal.getByRole('textbox', { name: 'Search settings' }).fill('UI font size')
  await modal.getByRole('button', { name: 'Reset to default', exact: true }).click()
  await modal.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => page.evaluate(() => document.documentElement.style.fontSize)).toBe('16px')
  expect(JSON.parse(await readFile(settingsPath, 'utf8'))['removed.setting']).toBe('kept')
  await closeApp()
  await launchApp()
  await expect.poll(() => page.evaluate(() => document.documentElement.style.fontSize)).toBe('16px')
  const restored = await page.evaluate(
    async () => (await window.api.settings.request({ action: 'state' })).settings
  )
  expect(restored['sidebar.groupByProject']).toBe(false)
})

test('preferences share a save button and confirm unsaved changes on close', async () => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Settings', exact: true })
  const search = modal.getByRole('textbox', { name: 'Search settings' })
  await search.fill('UI font size')
  await modal.getByRole('textbox', { name: 'UI font size', exact: true }).fill('18')
  await search.fill('Terminal font size')
  await modal.getByRole('textbox', { name: 'Terminal font size', exact: true }).fill('20')
  await search.fill('UI font size')
  await expect(modal.getByRole('textbox', { name: 'UI font size', exact: true })).toHaveValue('18')
  await expect.poll(() => page.evaluate(() => document.documentElement.style.fontSize)).toBe('16px')
  await expect(modal.getByRole('button', { name: 'Save', exact: true })).toHaveCount(1)
  await page.keyboard.press('Escape')
  const confirmation = page.getByRole('dialog', { name: 'Unsaved settings', exact: true })
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(modal).toBeVisible()
  await expect(modal.getByRole('textbox', { name: 'UI font size', exact: true })).toHaveValue('18')
  await page.keyboard.press('Escape')
  await confirmation.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(modal).not.toBeVisible()
  const saved = await page.evaluate(
    async () => (await window.api.settings.request({ action: 'state' })).settings
  )
  expect(saved['appearance.fontSize']).toBe(18)
  expect(saved['terminal.fontSize']).toBe(20)
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await search.fill('UI font size')
  await modal.getByRole('textbox', { name: 'UI font size', exact: true }).fill('19')
  await page.keyboard.press('Escape')
  await confirmation.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(modal).not.toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.style.fontSize)).toBe('18px')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await search.fill('UI font size')
  await modal.getByRole('textbox', { name: 'UI font size', exact: true }).fill('21')
  const path = await page.evaluate(
    async () => (await window.api.settings.request({ action: 'state' })).path
  )
  await writeFile(path, '{broken')
  await expect(modal.getByRole('alert').first()).toContainText('Invalid settings JSON')
  await page.keyboard.press('Escape')
  await confirmation.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(confirmation.getByRole('alert')).toBeVisible()
  await expect(confirmation.getByRole('button', { name: 'Save', exact: true })).toBeEnabled()
  await expect(modal).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.style.fontSize)).toBe('18px')
})

test('provider settings show remaining quota, keep drafts between providers, and expose readable controls', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 1050))
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Settings', exact: true })
  await modal.getByRole('tab', { name: 'Providers', exact: true }).click()
  await expect(
    modal.getByRole('progressbar', { name: '5h limit remaining allowance' })
  ).toHaveAttribute('aria-valuenow', '86')
  await expect(
    modal.getByRole('progressbar', { name: 'Weekly limit remaining allowance' })
  ).toHaveAttribute('aria-valuenow', '98')
  await expect(modal.getByText(/^Updated /).first()).toBeVisible()
  await expect(modal.getByRole('button', { name: 'Save settings', exact: true })).toBeDisabled()
  await modal
    .getByRole('tabpanel', { name: 'Codex', exact: true })
    .getByText('Connection settings', { exact: true })
    .click()
  const home = modal.getByRole('textbox', { name: 'Codex home', exact: true })
  await home.fill('unsaved-home')
  await modal.getByRole('tab', { name: 'OpenCode', exact: true }).click()
  await expect(modal.getByRole('progressbar')).toHaveCount(0)
  await expect(modal.getByRole('button', { name: 'Start / connect', exact: true })).toBeDisabled()
  await modal.getByRole('tab', { name: 'Codex', exact: true }).click()
  await expect(home).toHaveValue('unsaved-home')
  await home.fill('')
  const colors = await home.evaluate((node) => ({
    input: getComputedStyle(node).backgroundColor,
    card: getComputedStyle(node.closest('.provider-settings')!).backgroundColor,
    border: getComputedStyle(node).borderTopWidth
  }))
  expect(colors.input).not.toBe(colors.card)
  expect(parseFloat(colors.border)).toBeGreaterThan(0)
  await modal
    .getByRole('tabpanel', { name: 'Codex', exact: true })
    .getByText('Connection settings', { exact: true })
    .click()
  await mkdir(join(process.cwd(), 'output', 'playwright'), { recursive: true })
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'provider-settings.png')
  })
})

test('unsaved provider edits survive a search that leaves every category reachable', async () => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Settings', exact: true })
  const search = modal.getByRole('textbox', { name: 'Search settings' })
  const codex = modal.getByRole('tabpanel', { name: 'Codex', exact: true })
  const executable = codex.getByLabel('Executable path')
  await modal.getByRole('tab', { name: 'Providers', exact: true }).click()
  await codex.getByText('Connection settings', { exact: true }).click()
  await executable.fill('unsaved-codex')
  for (const name of ['General', 'Appearance', 'Terminal', 'Providers']) {
    await modal.getByRole('tab', { name, exact: true }).click()
  }
  await expect(executable).toHaveValue('unsaved-codex')
  await search.fill('UI font size')
  await expect(executable).toHaveCount(0)
  await search.press('Tab')
  await expect(modal.getByRole('tab', { name: 'General', exact: true })).toBeFocused()
  await modal.getByRole('tab', { name: 'Agents', exact: true }).click()
  await expect(search).toHaveValue('')
  await modal.getByRole('tab', { name: 'Providers', exact: true }).click()
  await expect(executable).toHaveValue('unsaved-codex')
})

test('recommended models are offered once for connected providers and fill only empty steps', async () => {
  const manual = { providerId: 'codex', modelId: 'text-model', effort: null } as const
  await page.evaluate(
    (review) =>
      window.api.settings.request({
        action: 'patch',
        patch: { 'models.recommendationKey': null, 'review.target': review }
      }),
    manual
  )
  const dialog = page.getByRole('dialog', { name: 'Recommended models', exact: true })
  await expect(dialog).toBeVisible({ timeout: 20_000 })
  const rows = dialog.getByRole('list', { name: 'Recommended models' }).getByRole('listitem')
  await expect(rows).toHaveCount(9)
  await expect(rows.filter({ hasText: 'Implementation model' })).toContainText(
    'Fake Model · Codex · high effort'
  )
  await expect(rows.filter({ hasText: 'Review model' })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Apply', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  const { settings } = await page.evaluate(() => window.api.settings.request({ action: 'state' }))
  expect(settings['implementation.target']).toEqual({
    providerId: 'codex',
    modelId: 'fake-model',
    effort: 'high'
  })
  expect(settings['git.commitMessageTarget']?.effort).toBe('low')
  expect(settings['review.target']).toEqual(manual)
  expect(settings['models.recommendationKey']).toBe('codex:unknown')

  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Settings', exact: true })
  await modal.getByRole('tab', { name: 'Agents', exact: true }).click()
  await modal.getByRole('button', { name: 'Use recommended models', exact: true }).click()
  await expect(dialog.getByText(/Every step already has a model/)).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Apply', exact: true })).toBeDisabled()
})

test('every provider card opens its connection settings without logging an app error', async () => {
  const appErrors = async (): Promise<number> =>
    (await page.evaluate(() => window.api.diagnostics.request({ action: 'state' }))).reports
      .filter(({ trigger }) => trigger === 'app-error')
      .reduce((total, { occurrences }) => total + occurrences, 0)
  const before = await appErrors()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Settings', exact: true })
  await modal.getByRole('tab', { name: 'Providers', exact: true }).click()
  for (const name of Object.values(providerNames)) {
    await modal.getByRole('tab', { name, exact: true }).click()
    const panel = modal.getByRole('tabpanel', { name, exact: true })
    await panel.getByText('Connection settings', { exact: true }).click()
    await expect(panel.getByRole('textbox', { name: 'Executable path', exact: true })).toBeVisible()
  }
  // A render crash blanks the window and is recorded by Diagnostics as an app error.
  expect(await appErrors()).toBe(before)
  await page.keyboard.press('Escape')
})

test('a setting place opens Settings at its control, also while Settings show something else', async () => {
  const place = { kind: 'setting', key: 'agents.maxConcurrentRuns' } as const
  expect(await openPlace(page, place)).toBe('opened')
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true })
  const control = dialog.getByRole('textbox', { name: 'Maximum concurrent Runs', exact: true })
  await expect(control).toBeFocused()
  await expect(control).toBeInViewport()
  await expect(dialog.locator('fieldset[data-place-highlight]')).toHaveCount(1)

  await dialog.getByRole('tab', { name: 'Appearance', exact: true }).click()
  await expect(control).toHaveCount(0)
  expect(await openPlace(page, place)).toBe('opened')
  await expect(control).toBeFocused()
})
