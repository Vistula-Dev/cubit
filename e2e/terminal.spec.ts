import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { expectTerminalRetained, rememberTerminal } from './support/terminalRetention'
import { app, page, test, userData } from './support/app'
import {
  createWorkItem,
  createAndOpenProject,
  openProjectCreation,
  topMenuAction
} from './support/steps'

test('Edit Select All selects terminal output rather than the helper textarea', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 800))
  await createAndOpenProject()
  await topMenuAction('Terminal', 'New Terminal')
  const panel = page.getByRole('region', { name: 'Terminal panel' })
  const input = panel.locator('.xterm:visible .xterm-helper-textarea')
  await expect(input).toBeAttached()
  await expect(
    panel.getByRole('button', { name: 'New terminal (Ctrl+Shift+`)', exact: true })
  ).toBeEnabled()
  await input.pressSequentially('echo MENU_BUFFER')
  await input.press('Enter')
  await expect(panel.locator('.xterm-rows')).toContainText('MENU_BUFFER')
  await topMenuAction('Edit', 'Select All')
  await expect(panel.locator('.xterm-selection > div').first()).toBeAttached()
})

test('terminal menu editing restores shell input focus after closing', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 800))
  await createAndOpenProject()
  await topMenuAction('Terminal', 'New Terminal')
  const input = page
    .getByRole('region', { name: 'Terminal panel' })
    .locator('.xterm:visible .xterm-helper-textarea')
  await input.focus()
  await topMenuAction('Terminal', 'Select All')
  await expect(input).toBeFocused()
})

test('terminal sessions support raw input, shell selection, splits, keyboard navigation and panel lifetime', async () => {
  await createAndOpenProject()
  await page.evaluate(() => {
    const state = window as unknown as { terminalTestEvents: { sessionId: string; data: string }[] }
    state.terminalTestEvents = []
    window.api.terminal.onEvent((event) => state.terminalTestEvents.push(event))
  })
  const panel = page.getByRole('region', { name: 'Terminal panel' })
  const input = (): ReturnType<Page['locator']> =>
    panel.locator('.xterm:visible .xterm-helper-textarea').last()
  const newTerminal = panel.getByRole('button', {
    name: 'New terminal (Ctrl+Shift+`)',
    exact: true
  })
  const output = (): Promise<string> =>
    page.evaluate(() =>
      (window as unknown as { terminalTestEvents: { data: string }[] }).terminalTestEvents
        .map(({ data }) => data)
        .join('')
    )
  await page.keyboard.press('Control+Backquote')
  await expect(panel).toBeVisible()
  const panelBorder = await page
    .getByRole('complementary', { name: 'Supporting panel' })
    .evaluate((element) => getComputedStyle(element).borderTopWidth)
  await expect(panel).toHaveCSS('border-top-width', panelBorder)
  await expect(newTerminal).toBeEnabled()
  await expect(panel.locator('.xterm:visible')).toHaveCount(1)
  await expect(panel.getByRole('navigation', { name: 'Terminal sessions' })).toHaveCount(0)
  await panel.locator('span[tabindex="0"]').hover()
  // The tooltip of the sidebar row can still be closing.
  await expect(page.getByRole('tooltip').filter({ hasText: 'Starting directory:' })).toContainText(
    'Rich integration:'
  )
  await page.mouse.move(0, 0)
  await input().pressSequentially('echo cubit_TERMINAL_FIRST')
  await input().press('Enter')
  await expect.poll(output).toContain('cubit_TERMINAL_FIRST')
  await input().press('ArrowUp')
  await input().press('Enter')
  await expect
    .poll(async () => (await output()).split('cubit_TERMINAL_FIRST').length)
    .toBeGreaterThan(2)
  await page.keyboard.press('Control+Shift+5')
  await expect(panel.locator('.xterm:visible')).toHaveCount(2)
  await expect(newTerminal).toBeEnabled()
  await expect(panel.getByRole('navigation', { name: 'Terminal sessions' })).toBeVisible()
  const navigationBox = (await panel
    .getByRole('navigation', { name: 'Terminal sessions' })
    .boundingBox())!
  const terminalBox = (await panel.locator('.xterm:visible').last().boundingBox())!
  expect(navigationBox.x).toBeGreaterThanOrEqual(terminalBox.x + terminalBox.width)
  const navigation = panel.getByRole('navigation', { name: 'Terminal sessions' })
  await expect(navigation.getByRole('group', { name: 'Split terminal group' })).toHaveCount(1)
  const terminalNames = await navigation.getByRole('button').allTextContents()
  expect(terminalNames.every((name) => !/^\d+:/.test(name))).toBe(true)
  const spacing = await navigation.evaluate((element) => {
    const style = getComputedStyle(element)
    return [style.paddingLeft, style.paddingRight, style.marginLeft, style.marginRight].map(
      parseFloat
    )
  })
  expect(spacing.slice(0, 3).every((value) => value > 0)).toBe(true)
  expect(spacing[3]).toBe(0)
  await input().focus()
  await expect(input()).toBeFocused()
  const activeBefore = await navigation
    .getByRole('button', { pressed: true })
    .evaluate((element) =>
      Array.from(element.parentElement!.parentElement!.children).indexOf(element.parentElement!)
    )
  await page.keyboard.press('Control+Shift+BracketLeft')
  await expect
    .poll(() =>
      navigation
        .getByRole('button', { pressed: true })
        .evaluate((element) =>
          Array.from(element.parentElement!.parentElement!.children).indexOf(element.parentElement!)
        )
    )
    .not.toBe(activeBefore)
  const hoveredEntry = navigation.getByRole('button', { pressed: true }).locator('..')
  await expect(
    hoveredEntry.getByRole('button', { name: 'Split terminal', exact: true })
  ).toBeHidden()
  await hoveredEntry.hover()
  await expect(
    hoveredEntry.getByRole('button', { name: 'Split terminal', exact: true })
  ).toBeVisible()
  await expect(
    hoveredEntry.getByRole('button', { name: 'Close terminal', exact: true })
  ).toBeVisible()
  await expect(
    panel.getByRole('button', { name: 'Split terminal (Ctrl+Shift+5)', exact: true })
  ).toHaveCount(0)
  await page.screenshot({ path: 'output/playwright/terminal-split-navigation.png' })
  await page.keyboard.press('Control+Shift+Backquote')
  await expect(newTerminal).toBeEnabled()
  await expect(panel.locator('.xterm:visible')).toHaveCount(1)
  await input().press('Control+PageUp')
  await expect(panel.locator('.xterm:visible')).toHaveCount(2)
  await page.keyboard.press('Control+Shift+j')
  await expect(panel.getByRole('button', { name: 'Restore panel (Ctrl+Shift+J)' })).toBeVisible()
  await page.keyboard.press('Control+Shift+j')
  await page.keyboard.press('Control+Backquote')
  await expect(panel).toBeHidden()
  await page.keyboard.press('Control+Backquote')
  await expect(panel.locator('.xterm:visible')).toHaveCount(2)
  await expect.poll(output).toContain('cubit_TERMINAL_FIRST')
  for (let remaining = 3; remaining > 0; remaining--) {
    if (remaining > 1) {
      const entry = navigation.getByRole('button', { pressed: true }).locator('..')
      await entry.getByRole('button', { pressed: true }).focus()
      await entry.getByRole('button', { name: 'Close terminal', exact: true }).click()
    } else await panel.getByRole('button', { name: 'Close active terminal (Ctrl+Shift+W)' }).click()
    await confirmTerminationIfNeeded()
  }
  await expect(panel).toBeHidden()
  await page.keyboard.press('Control+Backquote')
  await expect(panel.locator('.xterm:visible')).toHaveCount(1)
  await expect(newTerminal).toBeEnabled()
  await input().pressSequentially('exit')
  await input().press('Enter')
  await expect(panel).toBeHidden()
})

test('terminal links open in the system browser only with the modifier key', async () => {
  await app!.evaluate(({ BrowserWindow, shell }) => {
    BrowserWindow.getAllWindows()[0].setSize(1400, 800)
    const state = globalThis as unknown as { openedLinks: string[] }
    state.openedLinks = []
    shell.openExternal = async (url) => void state.openedLinks.push(url)
  })
  const openedLinks = (): Promise<string[]> =>
    app!.evaluate(() => (globalThis as unknown as { openedLinks: string[] }).openedLinks)
  const plain = 'http://localhost:4173/plain'
  const wrapped = `http://localhost:4173/${'a'.repeat(500)}/end`
  const labelled = 'https://example.com/labelled'
  const osc8 = (url: string, label: string): string =>
    `\u001b]8;;${url}\u0007${label}\u001b]8;;\u0007`
  const script = join(userData, 'links.cjs')
  const lines = [
    `${plain}.`,
    wrapped,
    'file:///tmp/plain-file',
    osc8(labelled, 'labelled-web'),
    osc8('file:///tmp/labelled', 'labelled-file'),
    'links-printed'
  ]
  await writeFile(script, `console.log(${JSON.stringify(lines.join('\n'))})`)

  await createAndOpenProject()
  await page.keyboard.press('Control+Backquote')
  const panel = page.getByRole('region', { name: 'Terminal panel' })
  await expect(
    panel.getByRole('button', { name: 'New terminal (Ctrl+Shift+`)', exact: true })
  ).toBeEnabled()
  // Every link has to stay on screen.
  await page.keyboard.press('Control+Shift+j')
  const input = panel.locator('.xterm:visible .xterm-helper-textarea')
  await input.pressSequentially(`node "${script}"`)
  await input.press('Enter')
  const rows = panel.locator('.xterm-rows > div')
  await expect(rows.filter({ hasText: 'links-printed' })).toBeVisible()

  const hint = page.getByText(`${process.platform === 'darwin' ? 'Cmd' : 'Ctrl'}+click to open`, {
    exact: false
  })
  const point = async (text: string | RegExp): Promise<{ x: number; y: number }> => {
    const box = (await rows.filter({ hasText: text }).first().boundingBox())!
    return { x: box.x + 30, y: box.y + box.height / 2 }
  }
  const modifierClick = async (): Promise<void> => {
    await page.keyboard.down('ControlOrMeta')
    await page.mouse.down()
    await page.mouse.up()
    await page.keyboard.up('ControlOrMeta')
  }
  const unlinked = await point('links-printed')
  const opened: string[] = []
  for (const [text, url] of [
    [plain, plain],
    [/^a+$/, wrapped],
    ['labelled-web', labelled]
  ] as const) {
    const { x, y } = await point(text)
    await page.mouse.move(x, y)
    await expect(hint).toBeVisible()
    await page.mouse.down()
    await page.mouse.up()
    expect(await openedLinks()).toEqual(opened)
    await modifierClick()
    opened.push(url)
    await expect.poll(openedLinks).toEqual(opened)
    await page.mouse.move(unlinked.x, unlinked.y)
    await expect(hint).toBeHidden()
  }
  for (const text of ['file:///tmp/plain-file', 'labelled-file']) {
    const { x, y } = await point(text)
    await page.mouse.move(x, y)
    await modifierClick()
    await expect(hint).toBeHidden()
  }

  const { x, y } = await point(plain)
  await page.mouse.move(x, y)
  await expect(hint).toBeVisible()
  await page.mouse.down()
  await page.mouse.move(x + 100, y, { steps: 5 })
  await page.mouse.up()
  await expect(panel.locator('.xterm-selection > div').first()).toBeAttached()
  await page.mouse.move(x, y)
  await expect(hint).toBeVisible()
  await page.keyboard.press('Control+Backquote')
  await expect(panel).toBeHidden()
  await expect(hint).toBeHidden()
  expect(await openedLinks()).toEqual(opened)
})

test('terminal close shortcut targets the focused pane before focus state commits', async () => {
  await createAndOpenProject()
  await page.keyboard.press('Control+Backquote')
  const panel = page.getByRole('region', { name: 'Terminal panel' })
  const ready = panel.getByRole('button', { name: 'New terminal (Ctrl+Shift+`)', exact: true })
  await expect(ready).toBeEnabled()
  const retained = await rememberTerminal(page, panel)
  await page.keyboard.press('Control+Shift+5')
  await expect(panel.locator('.xterm:visible')).toHaveCount(2)
  await expect(ready).toBeEnabled()
  const splitPaneId = await panel
    .locator('[data-terminal-id]:visible')
    .last()
    .getAttribute('data-terminal-id')
  // xterm's IME input can remain 0x0 until its cursor is laid out.
  await page.addStyleTag({
    content: `[data-terminal-id="${splitPaneId}"] .xterm-helper-textarea { width: 0 !important; height: 0 !important; }`
  })
  const inputs = panel.locator('.xterm:visible .xterm-helper-textarea')
  await expect(inputs).toHaveCount(2)
  await inputs.first().focus()
  await expect(inputs.first()).toBeFocused()
  await inputs.last().evaluate((element) => {
    ;(element as HTMLTextAreaElement).focus()
    element.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'W',
        code: 'KeyW',
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true
      })
    )
  })
  await confirmTerminationIfNeeded()
  await expect(panel.locator('.xterm:visible')).toHaveCount(1)
  await expectTerminalRetained(page, retained)
})

test('terminal close shortcut sees a new pane during its initial focus effect', async () => {
  await createAndOpenProject()
  await page.keyboard.press('Control+Backquote')
  const panel = page.getByRole('region', { name: 'Terminal panel' })
  const ready = panel.getByRole('button', { name: 'New terminal (Ctrl+Shift+`)', exact: true })
  const retainedId = await panel.locator('[data-terminal-id]').getAttribute('data-terminal-id')
  // The first pane can mount while its shell is still starting.
  await expect(ready).toBeEnabled()
  await page.evaluate((retainedId) => {
    const nativeFocus = HTMLElement.prototype.focus
    HTMLElement.prototype.focus = function (options?: FocusOptions): void {
      nativeFocus.call(this, options)
      const paneId = this.closest<HTMLElement>('[data-terminal-id]')?.dataset.terminalId
      if (!this.matches('.xterm-helper-textarea') || !paneId || paneId === retainedId) return
      HTMLElement.prototype.focus = nativeFocus
      document.documentElement.dataset.closeOnPaneFocus = 'dispatched'
      this.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'W',
          code: 'KeyW',
          ctrlKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true
        })
      )
    }
  }, retainedId)
  await page.keyboard.press('Control+Shift+5')
  await expect(page.locator('html')).toHaveAttribute('data-close-on-pane-focus', 'dispatched')
  const dialog = page.getByRole('dialog', { name: 'Terminate session?' })
  await expect(dialog).toContainText('A command may still be running')
  await dialog.getByRole('button', { name: 'Terminate session', exact: true }).click()
  await expect(ready).toBeEnabled()
  await expect(panel.locator('.xterm:visible')).toHaveCount(1)
  await expect(panel.locator(`[data-terminal-id="${retainedId}"] .xterm`)).toBeVisible()
})

test('Project terminals survive navigation and start other installed shell profiles', async () => {
  await createAndOpenProject()
  const panel = page.getByRole('region', { name: 'Terminal panel' })
  const newTerminal = panel.getByRole('button', {
    name: 'New terminal (Ctrl+Shift+`)',
    exact: true
  })
  await page.keyboard.press('Control+Shift+Backquote')
  await expect(newTerminal).toBeEnabled()
  const retained = await rememberTerminal(page, panel)
  await openProjectCreation()
  await page
    .getByRole('dialog')
    .getByRole('textbox', { name: 'Name', exact: true })
    .fill('Other project')
  await page
    .getByRole('dialog')
    .getByRole('textbox', { name: 'Local repository folder' })
    .fill(process.cwd())
  await page.getByRole('dialog').getByRole('button', { name: 'Create', exact: true }).click()
  const projects = page.getByRole('region', { name: 'Projects', exact: true })
  await projects.getByRole('button', { name: 'Other project', exact: true }).dblclick()
  await expect(newTerminal).toBeEnabled()
  await expect(panel.locator('.xterm:visible')).toHaveCount(1)
  await expect(retained.pane).toBeHidden()
  await projects.getByRole('button', { name: 'E2E project', exact: true }).click()
  await expectTerminalRetained(page, retained)
  await expect(panel.locator('.xterm:visible')).toHaveCount(1)
  await page.evaluate(() => {
    const state = window as unknown as { terminalProfileOutput: string }
    state.terminalProfileOutput = ''
    window.api.terminal.onEvent(({ data }) => {
      state.terminalProfileOutput += data
    })
  })
  const shells = await page.evaluate(() => window.api.terminal.request({ action: 'shells' }))
  expect(shells.ok).toBe(true)
  const alternate = shells.ok ? shells.shells?.[1] : undefined
  if (alternate) {
    await panel.getByRole('button', { name: 'Select shell for new terminal' }).click()
    await page.getByRole('menuitem', { name: alternate.name, exact: true }).click()
    await expect(newTerminal).toBeEnabled()
    await expect(
      panel
        .getByRole('navigation', { name: 'Terminal sessions' })
        .getByRole('button', { pressed: true })
    ).toHaveText(alternate.name)
    const navigation = panel.getByRole('navigation', { name: 'Terminal sessions' })
    const originalEntry = navigation.locator('button[aria-pressed="false"]').locator('..')
    await originalEntry.getByRole('button', { pressed: false }).focus()
    await originalEntry.getByRole('button', { name: 'Split terminal', exact: true }).click()
    await expect(panel.locator('.xterm:visible')).toHaveCount(2)
    await expect(newTerminal).toBeEnabled()
    await expect(
      navigation
        .getByRole('group', { name: 'Split terminal group' })
        .getByRole('button', { pressed: true })
    ).toHaveText(
      await navigation
        .getByRole('group', { name: 'Split terminal group' })
        .locator('button[aria-pressed="false"]')
        .innerText()
    )
    await panel.locator('.xterm:visible .xterm-helper-textarea').last().press('Control+Shift+W')
    await confirmTerminationIfNeeded()
    await navigation.getByRole('button', { name: alternate.name, exact: true }).click()
    const input = panel.locator('.xterm:visible .xterm-helper-textarea')
    await input.pressSequentially('echo cubit_ALTERNATE_SHELL')
    await input.press('Enter')
    if (alternate.name === 'pwsh' || alternate.name === 'powershell') {
      await expect
        .poll(() =>
          page.evaluate(
            () => (window as unknown as { terminalProfileOutput: string }).terminalProfileOutput
          )
        )
        .toContain(']133;A')
      await panel.locator('span[tabindex="0"]').hover()
      await expect(
        page.getByRole('tooltip').filter({ hasText: 'Rich integration: Available' }).first()
      ).toBeVisible()
      await page.mouse.move(0, 0)
      await input.pressSequentially('1..80 | ForEach-Object { "scroll $_" }')
      await input.press('Enter')
      await expect
        .poll(() =>
          page.evaluate(
            () => (window as unknown as { terminalProfileOutput: string }).terminalProfileOutput
          )
        )
        .toContain('scroll 80')
    }
    await input.press('Control+Shift+Home')
    await input.press('Control+Shift+End')
    await input.press('Control+Shift+K')
    await input.press('Control+Shift+W')
    await confirmTerminationIfNeeded()
    await expectTerminalRetained(page, retained)
    await expect(page.getByRole('tab', { name: 'E2E project', exact: true })).toBeVisible()
  }
  await page.screenshot({ path: 'output/playwright/terminal-panel.png' })
})

test('every terminal commands menu item leaves the keyboard in the terminal', async () => {
  await createAndOpenProject()
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1600, 900))
  // Paste must not depend on, or run, what the system clipboard holds.
  await page.evaluate(() => {
    navigator.clipboard.readText = async () => ''
  })
  const panel = page.getByRole('region', { name: 'Terminal panel' })
  const ready = panel.getByRole('button', { name: 'New terminal (Ctrl+Shift+`)', exact: true })
  await page.keyboard.press('Control+Backquote')
  // The button can be enabled before the automatic first session starts.
  await expect(panel.locator('.xterm:visible')).toHaveCount(1)
  await expect(ready).toBeEnabled()
  await page.keyboard.press('Control+Shift+Backquote')
  await expect(panel.getByRole('navigation', { name: 'Terminal sessions' })).toBeVisible()
  await expect(ready).toBeEnabled()
  await page.keyboard.press('Control+Shift+5')
  await expect(panel.locator('.xterm:visible')).toHaveCount(2)
  await expect(ready).toBeEnabled()
  const menuButton = panel.getByRole('button', { name: 'Terminal commands and keyboard shortcuts' })
  const items = page.getByRole('menuitem')
  await menuButton.click()
  await expect(items).toHaveCount(14)
  await page.keyboard.press('Escape')
  await expect(menuButton).toBeFocused()
  await page.evaluate(() => {
    const state = window as unknown as { terminalKeys: string }
    state.terminalKeys = ''
    document.addEventListener(
      'keydown',
      ({ key, target }) => {
        if ((target as Element).matches('.xterm-helper-textarea')) state.terminalKeys += key
      },
      true
    )
  })
  let expected = ''
  for (let index = 0; index < 14; index++) {
    await menuButton.click()
    await items.nth(index).click()
    const typed = `typed_after_menu_item_number_${index}_`
    await page.keyboard.type(typed)
    expected += typed
    expect
      .soft(
        await page.evaluate(() => (window as unknown as { terminalKeys: string }).terminalKeys),
        `menu item ${index}`
      )
      .toContain(typed)
  }
  expect(
    await page.evaluate(() => (window as unknown as { terminalKeys: string }).terminalKeys)
  ).toBe(expected)
})

for (const shellName of ['cmd', 'pwsh', 'powershell']) {
  test(`clearing ${shellName} keeps the next command near the top for keyboard and menu actions`, async () => {
    test.skip(process.platform !== 'win32', 'Regression for the Windows ConPTY screen buffer.')
    await createAndOpenProject()
    await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1600, 900))
    await page.evaluate(() => {
      const state = window as unknown as { clearOutput: string }
      state.clearOutput = ''
      window.api.terminal.onEvent(({ data }) => {
        state.clearOutput += data
      })
    })
    await page.keyboard.press('Control+Backquote')
    const panel = page.getByRole('region', { name: 'Terminal panel' })
    await expect(
      panel.getByRole('button', { name: 'New terminal (Ctrl+Shift+`)', exact: true })
    ).toBeEnabled()
    const profiles = await page.evaluate(() => window.api.terminal.request({ action: 'shells' }))
    const profile = profiles.ok
      ? profiles.shells?.find(({ name }) => name === shellName)
      : undefined
    test.skip(!profile, `${shellName} is not installed.`)
    if (profiles.ok && profile?.id !== profiles.shells?.[0]?.id) {
      await panel.getByRole('button', { name: 'Select shell for new terminal' }).click()
      await page.getByRole('menuitem', { name: shellName, exact: true }).click()
      await expect(
        panel.getByRole('button', { name: 'New terminal (Ctrl+Shift+`)', exact: true })
      ).toBeEnabled()
      await expect
        .poll(() => page.evaluate(() => (window as unknown as { clearOutput: string }).clearOutput))
        .toContain(']133;A')
    }
    const command = (token: string): string =>
      shellName === 'cmd'
        ? `echo ${[...token].map((character) => `^${character}`).join('')}`
        : `Write-Output ('${token.slice(0, 6)}' + '${token.slice(6)}')`
    const input = panel.locator('.xterm:visible .xterm-helper-textarea')
    const occurrences = (token: string): Promise<number> =>
      page.evaluate(
        (value) =>
          (window as unknown as { clearOutput: string }).clearOutput.split(value).length - 1,
        token
      )
    const cursorRow = (): Promise<number> =>
      input.evaluate((element) => parseFloat(element.style.top) / parseFloat(element.style.height))
    const visibleRows = panel.locator('.xterm:visible .xterm-rows > div')
    for (const method of ['keyboard', 'menu']) {
      for (let index = 0; index < 6; index++) {
        const token = `BEFORE_${method}_${index}`
        await input.pressSequentially(command(token))
        await input.press('Enter')
        await expect.poll(() => occurrences(token)).toBeGreaterThanOrEqual(1)
      }
      const token = `AFTER_${method}`
      const nextCommand = command(token)
      // Exercise PSReadLine's input preservation as well as clearing an empty prompt.
      const prefix = shellName === 'cmd' ? '' : nextCommand.slice(0, 8)
      await input.pressSequentially(prefix)
      if (method === 'keyboard') await input.press('Control+Shift+K')
      else {
        await panel
          .getByRole('button', { name: 'Terminal commands and keyboard shortcuts' })
          .click()
        await page.getByRole('menuitem', { name: 'Clear terminal', exact: false }).click()
      }
      // Locator typing would focus the terminal again and hide a lost focus.
      await page.keyboard.type(nextCommand.slice(prefix.length))
      await expect.poll(cursorRow).toBeLessThanOrEqual(1)
      await input.press('Enter')
      await expect.poll(() => occurrences(token)).toBeGreaterThanOrEqual(1)
      const outputRow = async (): Promise<number> =>
        (await visibleRows.allTextContents()).findIndex((row) => row.includes(token))
      await expect.poll(outputRow).toBeGreaterThanOrEqual(0)
      await expect.poll(outputRow).toBeLessThanOrEqual(2)
      await expect(panel.locator('.xterm:visible .xterm-rows')).not.toContainText(
        `BEFORE_${method}_`
      )
    }
  })
}

async function confirmTerminationIfNeeded(): Promise<void> {
  const confirm = page.getByRole('button', { name: 'Terminate session', exact: true })
  if (await confirm.isVisible()) await confirm.click()
}

test('PowerShell termination names the running command and Cancel keeps it running', async () => {
  test.skip(process.platform !== 'win32')
  await createAndOpenProject()
  await page.keyboard.press('Control+Backquote')
  const panel = page.getByRole('region', { name: 'Terminal panel' })
  await panel.getByRole('button', { name: 'Select shell for new terminal' }).click()
  await page
    .getByRole('menuitem', { name: /^(pwsh|powershell)$/ })
    .first()
    .click()
  const activity = (): Promise<string | undefined> =>
    page.evaluate(async () => {
      const reply = await window.api.terminal.request({ action: 'list' })
      return reply.ok ? reply.sessions[1]?.state : undefined
    })
  await expect.poll(activity).toBe('idle')
  const input = panel.locator('.xterm:visible .xterm-helper-textarea')
  const command = 'Start-Sleep -Seconds 5'
  await input.pressSequentially(command)
  await input.press('Enter')
  await expect.poll(activity).toBe('busy')
  const entry = panel
    .getByRole('navigation', { name: 'Terminal sessions' })
    .getByRole('button', { pressed: true })
    .locator('..')
  const close = entry.getByRole('button', { name: 'Close terminal', exact: true })
  await entry.hover()
  await close.click()
  const dialog = page.getByRole('dialog', { name: 'Terminate session?' })
  await expect(dialog).toContainText(command)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  expect(await activity()).toBe('busy')
  await page.keyboard.press('Control+Backquote')
  await expect(panel).toBeHidden()
  await expect.poll(activity, { timeout: 10000 }).toBe('idle')
  await page.keyboard.press('Control+Backquote')
  await entry.hover()
  await close.click()
  await expect.poll(activity).toBeUndefined()
  await expect(dialog).toBeHidden()
})

for (const crash of ['main', 'floating']) {
  test('a server in the other window survives a ' + crash + ' renderer crash', async () => {
    await createWorkItem('Floating terminal')
    await page
      .getByRole('tab', { name: 'Floating terminal', exact: true })
      .click({ button: 'right' })
    const opened = app!.waitForEvent('window')
    await page.getByRole('menuitem', { name: 'Move into New Window', exact: true }).click()
    const floating = await opened
    await expect(floating.getByRole('textbox', { name: 'Name', exact: true })).toBeVisible()
    const survivor = crash === 'main' ? floating : page
    const victim = crash === 'main' ? page : floating
    const script = join(userData, 'server.cjs')
    const portFile = join(userData, 'port')
    await writeFile(
      script,
      `
        const server = require('node:http').createServer((_, response) => response.end('alive'))
        server.listen(0, '127.0.0.1', () => {
          require('node:fs').writeFileSync(process.argv[2], String(server.address().port))
        })
      `
    )
    const projectId = await survivor.evaluate(async () => {
      const state = await window.api.projects.request({ action: 'state' })
      if (!state.ok) throw new Error(state.error)
      return state.projects[0].id
    })
    const startShell = (target: Page): Promise<string> =>
      target.evaluate(async (projectId) => {
        const scope = { projectId, workItemId: null }
        const result = await window.api.terminal.request({
          action: 'open',
          scope,
          columns: 100,
          rows: 24
        })
        if (!result.ok) throw new Error(result.error)
        return result.sessionId
      }, projectId)
    await startShell(victim)
    const sessionId = await startShell(survivor)
    await survivor.evaluate(
      async ({ sessionId, data }) => {
        const result = await window.api.terminal.request({ action: 'input', sessionId, data })
        if (!result.ok) throw new Error(result.error)
      },
      { sessionId, data: `node "${script}" "${portFile}"\r` }
    )
    const response = async (): Promise<string> => {
      const port = await readFile(portFile, 'utf8').catch(() => '')
      if (!port) return ''
      return fetch('http://127.0.0.1:' + port, {
        keepalive: false,
        headers: { Connection: 'close' }
      }).then((r) => r.text())
    }
    await expect.poll(response).toBe('alive')
    const victimWindow = await app!.browserWindow(victim)
    const victimPid = await victimWindow.evaluate((win) => win.webContents.getOSProcessId())
    expect(victimPid).toBeGreaterThan(0)
    // On Linux forcefullyCrashRenderer can block the main process. Kill the renderer externally.
    process.kill(victimPid, 'SIGKILL')
    await expect
      .poll(() =>
        survivor.evaluate(async (projectId) => {
          const reply = await window.api.terminal.request({ action: 'list', filter: { projectId } })
          if (!reply.ok) throw new Error(reply.error)
          return reply.sessions.map((session) => session.sessionId)
        }, projectId)
      )
      .toEqual([sessionId])
    await expect(response()).resolves.toBe('alive')
  })
}
test('multiline paste asks before sending input and can join the lines', async () => {
  test.skip(process.platform !== 'win32', 'Command Prompt runs pasted lines immediately.')
  await createAndOpenProject()
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1600, 900))
  await page.keyboard.press('Control+Backquote')
  const panel = page.getByRole('region', { name: 'Terminal panel' })
  await expect(panel.locator('.xterm:visible')).toHaveCount(1)
  if (!(await panel.getByLabel('cmd terminal').count())) {
    await panel.getByRole('button', { name: 'Select shell for new terminal' }).click()
    await page.getByRole('menuitem', { name: 'cmd', exact: true }).click()
  }
  const terminal = panel.getByLabel('cmd terminal', { exact: true })
  const input = terminal.locator('.xterm-helper-textarea')
  await expect(input).toBeFocused()
  const text = 'echo first\r\necho second\r\necho third'
  await page.evaluate((value) => {
    navigator.clipboard.readText = async () => value
  }, text)
  await input.press('Control+Shift+v')
  const question = page.getByRole('dialog', { name: 'Paste 3 lines into Command Prompt?' })
  await expect(question.locator('pre')).toHaveText(text)
  await question.getByRole('button', { name: 'Cancel' }).click()
  await expect(input).toBeFocused()
  const rows = terminal.locator('.xterm-rows')
  await expect(rows).not.toContainText('echo first')
  await panel.getByRole('button', { name: 'Terminal commands and keyboard shortcuts' }).click()
  await page.getByRole('menuitem', { name: /^Paste/ }).click()
  await question.getByRole('button', { name: 'Cancel' }).click()
  await expect(input).toBeFocused()
  await topMenuAction('Edit', 'Paste')
  await question.getByLabel('Do not ask again').check()
  await question.getByRole('button', { name: 'Paste as one line' }).click()
  await expect(input).toBeFocused()
  await expect(rows).toContainText('echo first echo second echo third')
  await expect
    .poll(() =>
      page.evaluate(
        async () =>
          (await window.api.settings.request({ action: 'state' })).settings[
            'terminal.askBeforeMultilinePaste'
          ]
      )
    )
    .toBe(false)
  await page.evaluate(() =>
    window.api.settings.request({
      action: 'patch',
      patch: { 'terminal.askBeforeMultilinePaste': true }
    })
  )
  await input.press('Control+Shift+v')
  await expect(question).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(input).toBeFocused()
})
