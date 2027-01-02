import { unlink } from 'node:fs/promises'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { createRepository } from './support/repository'
import { app, closeApp, launchApp, page, test, userData } from './support/app'
import {
  createAndOpenProject,
  createWorkItem,
  openProjectCreation,
  topMenuAction
} from './support/steps'

async function compactMenuAction(menu: string, action: string): Promise<void> {
  await page.getByRole('button', { name: 'Application menu', exact: true }).click()
  await page.getByRole('menuitem', { name: menu, exact: true }).hover()
  await page.getByRole('menuitem', { name: action, exact: true }).click()
}

test('Cubit branding is visible and the explicit data directory is preserved', async () => {
  await expect(page).toHaveTitle('Cubit')
  const logo = page.locator('img[alt="Cubit"]')
  await expect(logo).toBeVisible()
  expect(await logo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
  await expect(page.getByRole('banner', { name: 'Window title bar' })).toContainText('Cubit')
  expect(await app!.evaluate(({ app }) => app.getName())).toBe('Cubit')
  expect(await app!.evaluate(({ app }) => app.getPath('userData'))).toBe(userData)
})

test('spellchecking covers natural text, excludes constrained inputs and applies themed corrections', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 800))
  await app!.evaluate(({ session }) => {
    if (process.platform !== 'darwin') session.defaultSession.setSpellCheckerLanguages(['en-US'])
  })
  const menu = page.getByRole('menu', { name: 'Text editing', exact: true })
  const correction = menu.getByRole('menuitem', { name: 'spelling', exact: true })
  await openProjectCreation()
  const dialog = page.getByRole('dialog', { name: 'New Project', exact: true })
  const name = dialog.getByRole('textbox', { name: 'Name', exact: true })
  const description = dialog.getByRole('textbox', { name: 'Description', exact: true })
  await expect(name).toHaveAttribute('spellcheck', 'true')
  await expect(description).toHaveAttribute('spellcheck', 'true')
  await expect(name).toHaveAttribute('autocorrect', 'off')
  await expect(dialog.getByRole('textbox', { name: 'Local repository folder' })).toHaveAttribute(
    'spellcheck',
    'false'
  )
  await name.fill('')
  await name.pressSequentially('speling ')
  await expect
    .poll(
      async () => {
        await name.click({ button: 'right', position: { x: 20, y: 15 } })
        return correction.isVisible()
      },
      { timeout: 20_000 }
    )
    .toBe(true)
  await expect(menu.getByRole('menuitem', { name: 'Add to dictionary', exact: true })).toBeEnabled()
  const menuColors = await menu.evaluate((element) => {
    const root = getComputedStyle(document.documentElement)
    const style = getComputedStyle(element)
    const resolve = (color: string): string => {
      const probe = document.createElement('span')
      probe.style.color = color
      document.body.append(probe)
      const resolved = getComputedStyle(probe).color
      probe.remove()
      return resolved
    }
    return {
      background: style.backgroundColor,
      foreground: style.color,
      expectedBackground: resolve(root.getPropertyValue('--color-background-secondary')),
      expectedForeground: resolve(root.getPropertyValue('--color-foreground'))
    }
  })
  expect(menuColors.background).toBe(menuColors.expectedBackground)
  expect(menuColors.foreground).toBe(menuColors.expectedForeground)
  await menu.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'spelling-context-menu.png')
  })
  await menu.press('ArrowDown')
  // Native dictionaries rank suggestions differently across platforms.
  await expect(menu.getByRole('menuitem').first()).toBeFocused()
  await correction.focus()
  await page.keyboard.press('Enter')
  await expect(name).toHaveValue('spelling ')
  await name.fill('')
  await name.pressSequentially('speling ')
  await name.click({ button: 'right', position: { x: 20, y: 15 } })
  await expect(correction).toBeVisible()
  await name.fill('Changed while the menu was open')
  await correction.click()
  await expect(name).toHaveValue('Changed while the menu was open')
  const repository = dialog.getByRole('textbox', { name: 'Local repository folder' })
  await repository.fill('')
  await repository.pressSequentially('speling ')
  await repository.click({ button: 'right', position: { x: 20, y: 15 } })
  await expect(menu).toBeVisible()
  await expect(correction).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await page.keyboard.press('Escape')
  await createAndOpenProject()
  await topMenuAction('File', 'New Conversation')
  const editor = page.getByRole('textbox', { name: 'Message', exact: true })
  await expect(editor).toHaveAttribute('spellcheck', 'true')
  await editor.fill('`code`')
  await editor.press('Space')
  await expect(editor.locator('code')).toHaveAttribute('spellcheck', 'false')
  await editor.press('Control+Alt+c')
  await expect(editor.locator('pre')).toHaveAttribute('spellcheck', 'false')
  const seeded = await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    return window.api.conversations.request({
      action: 'send',
      projectId: state.projects[0].id,
      prompt: 'Spellchecking conversation'
    })
  })
  expect(seeded.ok).toBe(true)
  await page.getByRole('button', { name: 'Recent conversations', exact: true }).click()
  await page
    .getByRole('region', { name: 'Conversations', exact: true })
    .getByRole('button', { name: /^Manage / })
    .first()
    .click()
  await page.getByRole('menuitem', { name: 'Rename', exact: true }).click()
  const rename = page.getByRole('dialog', { name: 'Rename Conversation', exact: true })
  const title = rename.getByRole('textbox', { name: 'Conversation title', exact: true })
  await expect(title).toHaveAttribute('spellcheck', 'true')
  await title.fill('Spelling review')
  await rename.getByRole('button', { name: 'Rename', exact: true }).click()
  await expect(rename).toHaveCount(0)
  await expect(
    page
      .getByRole('region', { name: 'Conversations', exact: true })
      .getByRole('button', { name: 'Manage Spelling review', exact: true })
  ).toBeAttached()

  const server = createServer((_request, response) => {
    response.setHeader('Content-Type', 'text/html')
    response.end('<input spellcheck="true" autofocus>')
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  try {
    const right = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
    await right.getByRole('button', { name: 'Add supporting tab' }).click()
    await page.getByRole('menuitem', { name: 'Browser', exact: true }).click()
    const address = right.getByRole('textbox', { name: 'Browser address' })
    await expect(address).toHaveAttribute('spellcheck', 'false')
    await address.fill(origin)
    await right.getByRole('button', { name: 'Go', exact: true }).click()
    await expect
      .poll(() =>
        app!.evaluate(
          ({ webContents }, url) =>
            webContents
              .getAllWebContents()
              .some(
                (contents) => contents.getType() === 'webview' && contents.getURL().startsWith(url)
              ),
          origin
        )
      )
      .toBe(true)
    const guest = await app!.evaluateHandle(
      ({ webContents }, url) =>
        webContents
          .getAllWebContents()
          .find(
            (contents) => contents.getType() === 'webview' && contents.getURL().startsWith(url)
          )!,
      origin
    )
    await guest.evaluate(async (contents) => {
      if (process.platform !== 'darwin') contents.session.setSpellCheckerLanguages(['en-US'])
      await contents.executeJavaScript('document.querySelector("input").focus()')
      await contents.insertText('speling ')
    })
    await expect(async () => {
      await guest.evaluate((contents) => {
        contents.focus()
        contents.sendInputEvent({
          type: 'mouseDown',
          button: 'right',
          x: 20,
          y: 15,
          clickCount: 1
        })
        contents.sendInputEvent({ type: 'mouseUp', button: 'right', x: 20, y: 15, clickCount: 1 })
      })
      await expect(correction).toBeVisible()
    }).toPass({ timeout: 20_000 })
    await expect(
      menu.getByRole('menuitem', { name: 'Add to dictionary', exact: true })
    ).toBeDisabled()
    await correction.click()
    expect(
      await guest.evaluate((contents) =>
        contents.executeJavaScript('document.querySelector("input").value')
      )
    ).toBe('spelling ')
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

test('top menus expose existing actions, keyboard navigation and hidden-sidebar controls', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 800))
  await expect(page.getByRole('navigation', { name: 'Application menus' })).toBeVisible()
  const labels = await page
    .getByRole('navigation', { name: 'Application menus' })
    .getByRole('button')
    .evaluateAll((buttons) =>
      buttons.map((button) => {
        const range = document.createRange()
        range.selectNodeContents(button)
        const bounds = range.getBoundingClientRect()
        return { left: bounds.left, right: bounds.right }
      })
    )
  for (let index = 1; index < labels.length; index++) {
    expect(labels[index].left - labels[index - 1].right).toBeGreaterThanOrEqual(15.5)
  }
  await page
    .getByRole('navigation', { name: 'Application menus' })
    .screenshot({ path: test.info().outputPath('top-menus.png') })
  const menu = (name: string): ReturnType<Page['getByRole']> =>
    page.getByRole('button', { name, exact: true })
  const item = (name: string): ReturnType<Page['getByRole']> =>
    page.getByRole('menuitem', { name, exact: true })
  await menu('File').click()
  await expect(item('New Work Item…')).toBeDisabled()
  await item('New Project…').click()
  await expect(page.getByRole('dialog', { name: 'New Project' })).toBeVisible()
  await page.keyboard.press('Escape')
  await menu('View').click()
  await item('Left Sidebar').click()
  await expect(page.getByRole('complementary', { name: 'Main navigation' })).toBeHidden()
  await menu('File').click()
  await item('Settings…').click()
  await expect(page.getByRole('dialog', { name: 'Settings', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+,')
  await expect(page.getByRole('dialog', { name: 'Settings', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await menu('Go').click()
  await expect(item('Inbox')).toContainText(process.platform === 'darwin' ? '⇧⌘Y' : 'Ctrl+Shift+Y')
  await item('Search…').click()
  await expect(
    page.getByRole('textbox', { name: 'Search projects, work items, and conversations' })
  ).toBeVisible()
  await page.keyboard.press('Escape')
  await menu('File').focus()
  await page.keyboard.press('ArrowRight')
  await expect(menu('Edit')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(item('Undo')).toBeVisible()
  await page.keyboard.press('Escape')
  await menu('Go').click()
  await item('Ideas').click()
  await expect(page.getByRole('heading', { name: 'Ideas', exact: true })).toBeVisible()
  await menu('File').click()
  await item('Close Tab').click()
  await expect(page.getByRole('heading', { name: 'Ideas', exact: true })).toHaveCount(0)
  await page.keyboard.press('Control+Shift+T')
  await expect(page.getByRole('heading', { name: 'Ideas', exact: true })).toBeVisible()
  await menu('Run').click()
  await expect(item('Stop')).toBeDisabled()
  await page.keyboard.press('Escape')
  await menu('Terminal').click()
  await expect(item('New Terminal')).toBeDisabled()
})

test('top menus remain accessible in narrow windows', async () => {
  await createAndOpenProject()
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(600, 670))
  await page.getByRole('button', { name: 'Application menu', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Go', exact: true }).hover()
  await page.getByRole('menuitem', { name: 'Ideas', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Ideas', exact: true })).toBeAttached()
  await compactMenuAction('View', 'Left Sidebar')
  await compactMenuAction('View', 'Right Sidebar')
  await page.getByRole('tab', { name: 'Edit E2E project', exact: true }).click()
  const name = page.getByRole('textbox', { name: 'Name', exact: true })
  await name.fill('Narrow title')
  await compactMenuAction('Edit', 'Select All')
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
  await expect(name).toBeFocused()
  await page.keyboard.type('Replacement')
  await expect(name).toHaveValue('Replacement')
  await page.getByRole('button', { name: 'Application menu', exact: true }).click()
  await page.getByRole('menuitem', { name: 'File', exact: true }).hover()
  await page.getByRole('menuitem', { name: 'New Project…', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'New Project' })).toBeVisible()
})

test('top menus preserve focused text selection and rich editor history', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 800))
  await createAndOpenProject()
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  const name = page.getByRole('textbox', { name: 'Name', exact: true })
  await name.fill('Original title')
  await topMenuAction('Edit', 'Select All')
  await page.keyboard.type('Replacement title')
  await expect(name).toHaveValue('Replacement title')
  await topMenuAction('File', 'New Work Item…')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Menu work item')
  await dialog.getByRole('button', { name: 'Create Work Item', exact: true }).click()
  await expect(page.getByRole('main').getByText('Menu work item', { exact: true })).toBeVisible()
  await topMenuAction('File', 'New Conversation')
  const editor = page.getByRole('textbox', { name: 'Message', exact: true })
  await editor.fill('Original message')
  await editor.press('End')
  await editor.pressSequentially(' addition')
  await topMenuAction('Edit', 'Undo')
  await expect(editor).not.toContainText('addition')
  await editor.press('Control+Shift+z')
  await expect(editor).toContainText('addition')
  await topMenuAction('View', 'Split Editor Right')
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toHaveCount(2)
  await topMenuAction('View', 'Editor Layout')
  await page.getByRole('menuitem', { name: 'Single Group', exact: true }).click()
})

test('top menus run controls follow the focused pane and terminal actions use existing sessions', async () => {
  test.setTimeout(60_000)
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1600, 900))
  await createAndOpenProject()
  await topMenuAction('Terminal', 'New Terminal')
  const panel = page.getByRole('region', { name: 'Terminal panel' })
  const terminals = panel.locator('.xterm:visible')
  await expect(terminals).toHaveCount(1)
  await topMenuAction('Terminal', 'Clear Terminal')
  await expect(panel.locator('.xterm:visible .xterm-helper-textarea')).toBeFocused()
  await topMenuAction('Terminal', 'Split Terminal')
  await expect(terminals).toHaveCount(2)
  await topMenuAction('Terminal', 'Close Active Terminal')
  const confirmation = page.getByRole('dialog', { name: 'Terminate session?' })
  await expect
    .poll(async () => (await confirmation.isVisible()) || (await terminals.count()) === 1)
    .toBe(true)
  if (await confirmation.isVisible())
    await confirmation.getByRole('button', { name: 'Terminate session', exact: true }).click()
  await expect(terminals).toHaveCount(1)
  await topMenuAction('Terminal', 'Select Shell…')
  await expect(page.getByRole('menu')).toContainText(/PowerShell|Command Prompt|bash|zsh/)
  await page.keyboard.press('Escape')
  await topMenuAction('View', 'Terminal Panel')
  await topMenuAction('File', 'New Conversation')
  await page.getByRole('combobox', { name: 'Model Target' }).click()
  await page.getByRole('option', { name: /Fake Model/ }).click()
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('MENU_WAIT')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
  await topMenuAction('View', 'Split Editor Right')
  await topMenuAction('Go', 'Current Project')
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'Stop', exact: true })).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.getByRole('textbox', { name: 'Message', exact: true }).click()
  await topMenuAction('Run', 'Stop')
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
})

test('workbench panels toggle with VS Code shortcuts and resize by dragging', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 750))
  await createAndOpenProject()
  await expect(page.getByRole('banner', { name: 'Window title bar' })).toBeVisible()
  const left = page.getByRole('complementary', { name: 'Main navigation' })
  const right = page.getByRole('complementary', { name: 'Supporting panel' })
  const terminal = page.getByRole('region', { name: 'Terminal panel' })
  await expect(left).toBeVisible()
  await expect(right).toBeVisible()

  await page.keyboard.press('Control+b')
  await expect(left).toHaveCount(0)
  await page.getByRole('button', { name: 'Show left side bar (Ctrl+B)' }).click()
  await expect(left).toBeVisible()

  await page.keyboard.press('Control+Alt+b')
  await expect(right).toBeHidden()
  await page.getByRole('button', { name: 'Show right side bar (Ctrl+Alt+B)' }).click()
  await expect(right).toBeVisible()

  await page.keyboard.press('Control+Backquote')
  await expect(terminal).toBeVisible()
  await page.keyboard.press('Control+j')
  await expect(terminal).toHaveCount(0)
  await page.getByRole('button', { name: 'Show terminal panel (Ctrl+`)' }).click()

  for (const [name, axis, distance] of [
    ['Resize left side bar', 'x', 50],
    ['Resize right side bar', 'x', -50],
    ['Resize terminal panel', 'y', -50]
  ] as const) {
    const handle = page.getByRole('separator', { name })
    const before = Number(await handle.getAttribute('aria-valuenow'))
    const box = (await handle.boundingBox())!
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + (axis === 'x' ? distance : 0), y + (axis === 'y' ? distance : 0))
    await page.mouse.up()
    expect(Number(await handle.getAttribute('aria-valuenow'))).toBeGreaterThan(before)
  }

  const bottomHandle = page.getByRole('separator', { name: 'Resize terminal panel' })
  const restoredHeight = await bottomHandle.getAttribute('aria-valuenow')
  const topSnap = (await bottomHandle.boundingBox())!
  await page.mouse.move(topSnap.x + topSnap.width / 2, topSnap.y + topSnap.height / 2)
  await page.mouse.down()
  await page.mouse.move(topSnap.x + topSnap.width / 2, 38)
  await page.mouse.up()
  await expect(terminal.getByRole('button', { name: 'Restore panel (Ctrl+Shift+J)' })).toBeVisible()
  expect((await terminal.boundingBox())!.y).toBeLessThan(55)
  await terminal.getByRole('button', { name: 'Restore panel (Ctrl+Shift+J)' }).click()
  await expect(bottomHandle).toHaveAttribute('aria-valuenow', restoredHeight!)

  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  for (const [name, panel, restore, edge] of [
    ['Resize left side bar', left, 'Show left side bar (Ctrl+B)', 'left'],
    ['Resize right side bar', right, 'Show right side bar (Ctrl+Alt+B)', 'right'],
    ['Resize terminal panel', terminal, 'Show terminal panel (Ctrl+`)', 'bottom']
  ] as const) {
    const handle = page.getByRole('separator', { name })
    const previousSize = await handle.getAttribute('aria-valuenow')
    const box = (await handle.boundingBox())!
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(
      edge === 'left' ? 0 : edge === 'right' ? viewport.width : x,
      edge === 'bottom' ? viewport.height : y
    )
    await page.mouse.up()
    await expect(panel).toHaveCount(0)
    await page.getByRole('button', { name: restore }).click()
    await expect(handle).toHaveAttribute('aria-valuenow', previousSize!)
  }
  const leftHandle = page.getByRole('separator', { name: 'Resize left side bar' })
  const rightHandle = page.getByRole('separator', { name: 'Resize right side bar' })
  const leftWidth = await leftHandle.getAttribute('aria-valuenow')
  await rightHandle.dblclick()
  await expect(rightHandle).toHaveAttribute('aria-valuenow', '288')
  await expect(leftHandle).toHaveAttribute('aria-valuenow', leftWidth!)
  await expect(bottomHandle).toHaveAttribute('aria-valuenow', restoredHeight!)
})

test('left sidebar keeps its controls visible at its minimum width', async () => {
  const sidebar = page.getByRole('complementary', { name: 'Main navigation' })
  const handle = page.getByRole('separator', { name: 'Resize left side bar' })
  const box = (await handle.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 32, y)
  await page.mouse.move(x - 2, y)
  await page.mouse.up()
  await expect(handle).toHaveAttribute('aria-valuenow', '224')
  for (const name of ['Conversations', 'Projects']) {
    await expect(sidebar.getByRole('region', { name })).toHaveCSS('overflow-x', 'hidden')
  }
  const sidebarBox = (await sidebar.boundingBox())!
  for (const name of [
    'Recent conversations',
    'Grouped conversations',
    'Recent Ideas',
    'Ideas by project',
    'New Idea',
    'Inbox'
  ]) {
    const controlBox = (await sidebar.getByRole('button', { name, exact: true }).boundingBox())!
    expect(controlBox.x).toBeGreaterThanOrEqual(sidebarBox.x)
    expect(controlBox.x + controlBox.width).toBeLessThanOrEqual(sidebarBox.x + sidebarBox.width)
  }
})

test('search shortcut and sidebar control focus the search input', async () => {
  const openShortcut = process.platform === 'darwin' ? 'Meta+p' : 'Control+p'
  const unusedShortcut = process.platform === 'darwin' ? 'Meta+k' : 'Control+k'
  const sidebarSearch = page.getByRole('textbox', { name: 'Search', exact: true })
  await expect(sidebarSearch).toHaveAttribute(
    'aria-keyshortcuts',
    process.platform === 'darwin' ? 'Meta+P' : 'Control+P'
  )

  await page.keyboard.press(unusedShortcut)
  await expect(page.getByRole('dialog', { name: 'Search' })).toHaveCount(0)

  await sidebarSearch.focus()
  await page.evaluate(() => {
    document.addEventListener('keydown', (event) => event.stopPropagation(), { once: true })
  })
  await page.keyboard.press(openShortcut)
  const searchDialog = page.getByRole('dialog', { name: 'Search' })
  const searchInput = searchDialog.getByRole('textbox')
  await expect(searchInput).toBeFocused()
  await expect(searchDialog.getByRole('heading')).toHaveCount(0)
  await expect(searchDialog.getByRole('button', { name: 'Close' })).toHaveCount(0)
  await expect(searchDialog).toContainText('Select')
  await expect(searchDialog).toContainText('Preview focused result')
  await expect(searchDialog.getByRole('button', { name: 'Search all types' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  for (const name of ['Search projects', 'Search work items', 'Search conversations']) {
    await searchDialog.getByRole('button', { name, exact: true }).click()
    await expect(searchDialog.getByRole('button', { name, exact: true })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  }
  await searchDialog.getByRole('button', { name: 'Search all types' }).click()
  await page.keyboard.press('Escape')
  await expect(searchDialog).toHaveCount(0)
  await expect(sidebarSearch).toBeFocused()

  await sidebarSearch.press('Enter')
  await expect(searchInput).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(sidebarSearch).toBeFocused()

  await sidebarSearch.press('Space')
  await expect(searchInput).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(sidebarSearch).toBeFocused()

  await sidebarSearch.click()
  await expect(searchInput).toBeFocused()
})

test('search fuzzy toggle updates search.fuzzy across reopens, Settings and restart', async () => {
  await page.evaluate(async (repositoryLocation) => {
    const projectReply = await window.api.projects.request({
      action: 'create',
      name: 'Theme project',
      description: '',
      color: 'var(--color-foreground)',
      repositoryLocation
    })
    if (!projectReply.ok) throw new Error(projectReply.error)
    const itemReply = await window.api.projects.request({
      action: 'createWorkItem',
      projectId: projectReply.project.id,
      name: 'Add dark mode',
      description: '',
      assistanceMode: false,
      lifecycleState: 'draft'
    })
    if (!itemReply.ok) throw new Error(itemReply.error)
  }, process.cwd())
  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Search', exact: true })).toBeVisible()

  const shortcut = process.platform === 'darwin' ? 'Meta+p' : 'Control+p'
  const dialog = page.getByRole('dialog', { name: 'Search', exact: true })
  const fuzzy = dialog.getByRole('button', { name: 'Fuzzy search', exact: true })
  const input = dialog.getByRole('textbox')
  const match = dialog.getByRole('option', { name: /Add dark mode/ })

  await page.keyboard.press(shortcut)
  await expect(fuzzy).toHaveAttribute('aria-pressed', 'true')
  await input.fill('drk md')
  await expect(match).toHaveCount(1)

  await fuzzy.click()
  await expect(fuzzy).toHaveAttribute('aria-pressed', 'false')
  await expect(match).toHaveCount(0)
  await input.fill('DARK MODE')
  await expect(match).toHaveCount(1)

  // Reopen Search: toggle stays off
  await page.keyboard.press('Escape')
  await page.keyboard.press(shortcut)
  await expect(fuzzy).toHaveAttribute('aria-pressed', 'false')

  // Settings change updates an open Search immediately
  await page.evaluate(async () => {
    await window.api.settings.request({ action: 'patch', patch: { 'search.fuzzy': true } })
  })
  await expect(fuzzy).toHaveAttribute('aria-pressed', 'true')
  await input.fill('drk md')
  await expect(match).toHaveCount(1)

  // Turn fuzzy off again and restart Cubit: stays off in Search and Settings
  await fuzzy.click()
  await expect(fuzzy).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Escape')

  await closeApp()
  await launchApp()
  await expect(page.getByRole('textbox', { name: 'Search', exact: true })).toBeVisible()

  await page.keyboard.press(shortcut)
  const reopenedDialog = page.getByRole('dialog', { name: 'Search', exact: true })
  await expect(
    reopenedDialog.getByRole('button', { name: 'Fuzzy search', exact: true })
  ).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  const section = settings.getByRole('region', { name: 'Search', exact: true })
  await expect(section.getByRole('switch', { name: 'Fuzzy search by default' })).not.toBeChecked()
})

test('search handles keyboard selection, steady delayed replies, errors, recent items and opening modes', async () => {
  test.setTimeout(60_000)
  const seeded = await page.evaluate(async (repositoryLocation) => {
    const projectReply = await window.api.projects.request({
      action: 'create',
      name: 'Alpha workspace',
      description: 'Notes about dark mode',
      color: 'var(--color-foreground)',
      repositoryLocation
    })
    if (!projectReply.ok) throw new Error(projectReply.error)
    const projectId = projectReply.project.id
    const darkItem = await window.api.projects.request({
      action: 'createWorkItem',
      projectId,
      name: 'Add dark mode',
      description: '',
      assistanceMode: false,
      lifecycleState: 'draft'
    })
    if (!darkItem.ok) throw new Error(darkItem.error)
    const loginItem = await window.api.projects.request({
      action: 'createWorkItem',
      projectId,
      name: 'Fix login',
      description: '',
      assistanceMode: false,
      lifecycleState: 'draft'
    })
    if (!loginItem.ok) throw new Error(loginItem.error)
    const ideaReply = await window.api.ideas.request({
      action: 'create',
      title: 'Dark mode palette',
      objective: 'Explore palette options'
    })
    if (!ideaReply.ok) throw new Error(ideaReply.error)
    const convTitleReply = await window.api.conversations.request({
      action: 'send',
      projectId,
      prompt: 'dark mode planning thread'
    })
    if (!convTitleReply.ok) throw new Error(convTitleReply.error)
    const convBodyReply = await window.api.conversations.request({
      action: 'send',
      projectId,
      prompt: 'Discuss dark mode tokens'
    })
    if (!convBodyReply.ok) throw new Error(convBodyReply.error)
    await window.api.conversations.request({
      action: 'rename',
      conversationId: convBodyReply.conversation.id,
      title: 'Release notes'
    })
    return {
      projectId,
      ideaId: ideaReply.ideaId,
      convTitleId: convTitleReply.conversation.id,
      convBodyId: convBodyReply.conversation.id
    }
  }, process.cwd())
  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Search', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Recent conversations', exact: true }).click()

  // Open a Project, Work Item, Idea, and two Conversations to populate recent items
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'Alpha workspace', exact: true })
    .click()
  await page.getByRole('main').getByText('Fix login', { exact: true }).click()
  await page
    .getByRole('region', { name: 'Ideas', exact: true })
    .getByRole('button', { name: /Dark mode palette/ })
    .click()
  await page
    .getByRole('region', { name: 'Conversations', exact: true })
    .locator('[data-sidebar-row]', { hasText: 'Release notes' })
    .click()
  await page
    .getByRole('region', { name: 'Conversations', exact: true })
    .locator('[data-sidebar-row]', { hasText: 'dark mode planning thread' })
    .click()

  const shortcut = process.platform === 'darwin' ? 'Meta+p' : 'Control+p'
  const dialog = page.getByRole('dialog', { name: 'Search', exact: true })
  const input = dialog.getByRole('textbox')

  // Empty query shows recent items newest first and respects the filter
  await page.keyboard.press(shortcut)
  const options = dialog.getByRole('option')
  await expect(options).toHaveCount(5)
  await expect(options.nth(0)).toContainText('dark mode planning thread')
  await expect(options.nth(0)).toHaveAttribute('aria-selected', 'true')
  await expect(options.nth(1)).toContainText('Release notes')
  await expect(options.nth(2)).toContainText('Dark mode palette')
  await expect(options.nth(3)).toContainText('Fix login')
  await expect(options.nth(4)).toContainText('Alpha workspace')

  await dialog.getByRole('button', { name: 'Search work items', exact: true }).click()
  await expect(options).toHaveCount(1)
  await expect(options.first()).toContainText('Fix login')
  await dialog.getByRole('button', { name: 'Search all types', exact: true }).click()
  await expect(options).toHaveCount(5)

  // Space in query types a space; clearing returns recent items
  await input.type('Fix')
  await input.press('Space')
  await input.type('login')
  await expect(input).toHaveValue('Fix login')
  await input.fill('')
  await expect(options).toHaveCount(5)

  // Delete a recent Conversation: deleted record is omitted from recent items
  await page.keyboard.press('Escape')
  await expect
    .poll(() =>
      page.evaluate(async (conversationId) => {
        const reply = await window.api.conversations.request({ action: 'read', conversationId })
        return (
          reply.ok &&
          reply.conversation?.status !== 'active' &&
          reply.conversation?.status !== 'starting'
        )
      }, seeded.convTitleId)
    )
    .toBe(true)
  await page
    .getByRole('region', { name: 'Conversations', exact: true })
    .getByRole('button', { name: 'Manage dark mode planning thread', exact: true })
    .click()
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Delete Conversation', exact: true })
    .getByRole('button', { name: 'Delete', exact: true })
    .click()
  await expect(
    page
      .getByRole('region', { name: 'Conversations', exact: true })
      .locator('[data-sidebar-row]', { hasText: 'dark mode planning thread' })
  ).toHaveCount(0)
  await page.keyboard.press(shortcut)
  await expect(options).toHaveCount(4)
  await expect(options.first()).toContainText('Release notes')
  await page.keyboard.press('Escape')

  // Restart Cubit: recent items survive restart
  await closeApp()
  await launchApp()
  await expect(page.getByRole('textbox', { name: 'Search', exact: true })).toBeVisible()

  await page.keyboard.press(shortcut)
  const afterRestartDialog = page.getByRole('dialog', { name: 'Search', exact: true })
  const afterRestartInput = afterRestartDialog.getByRole('textbox')
  await expect(afterRestartDialog.getByRole('option')).toHaveCount(4)
  await expect(afterRestartDialog.getByRole('option').first()).toContainText('Release notes')

  // Delay conversation search replies in main process to test steady selection, late replies, and errors
  await app!.evaluate(({ ipcMain }, convBodyId) => {
    const pending: Array<{
      query: string
      resolve: (reply: unknown) => void
    }> = []
    ;(globalThis as Record<string, unknown>).__searchControl = {
      pending,
      failNext: false,
      convBodyId
    }
    ipcMain.removeHandler('conversations:request')
    ipcMain.handle(
      'conversations:request',
      (_event, request: { action: string; query?: string }) => {
        const control = (globalThis as Record<string, unknown>).__searchControl as {
          pending: Array<{ query: string; resolve: (reply: unknown) => void }>
          failNext: boolean
          convBodyId: string
        }
        if (request.action === 'search') {
          if (control.failNext) {
            control.failNext = false
            return { ok: false, error: 'Conversation search failed.' }
          }
          return new Promise((resolve) => {
            control.pending.push({ query: request.query ?? '', resolve })
          })
        }
        return { ok: false, error: 'Unexpected action in search test' }
      }
    )
  }, seeded.convBodyId)

  // Search "dark mode": local matches appear immediately, "Searching conversations…" shows,
  // Work Item selected with ArrowDown stays selected when delayed message match arrives
  await afterRestartInput.fill('dark mode')
  await expect(afterRestartDialog.getByRole('status')).toHaveText('Searching conversations…')
  await expect(afterRestartDialog.getByText('No results')).toHaveCount(0)
  await expect(afterRestartDialog.getByRole('option', { name: /Alpha workspace/ })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await page.keyboard.press('ArrowDown')
  const darkOption = afterRestartDialog.getByRole('option', { name: /Add dark mode/ })
  await expect(darkOption).toHaveAttribute('aria-selected', 'true')
  await expect(afterRestartInput).toBeFocused()

  await expect
    .poll(() =>
      app!.evaluate(
        () =>
          (
            (globalThis as Record<string, unknown>).__searchControl as {
              pending: Array<{ query: string }>
            }
          ).pending.length
      )
    )
    .toBe(1)

  // Resolve the "dark mode" message search -> Release notes arrives, selection stays on Add dark mode
  await app!.evaluate(() => {
    const control = (globalThis as Record<string, unknown>).__searchControl as {
      pending: Array<{ query: string; resolve: (reply: unknown) => void }>
      convBodyId: string
    }
    const next = control.pending.shift()!
    next.resolve({
      ok: true,
      matches: [
        {
          id: control.convBodyId,
          snippet: [{ text: 'Discuss dark mode tokens', highlighted: true }]
        }
      ]
    })
  })
  await expect(afterRestartDialog.getByRole('option', { name: /Release notes/ })).toBeVisible()
  await expect(darkOption).toHaveAttribute('aria-selected', 'true')

  // Trigger another delayed search ("dark"), then switch to "Fix login" before delayed reply returns
  await afterRestartInput.fill('dark')
  await expect(afterRestartDialog.getByRole('option', { name: /Release notes/ })).toHaveCount(0)
  await expect
    .poll(() =>
      app!.evaluate(
        () =>
          (
            (globalThis as Record<string, unknown>).__searchControl as {
              pending: Array<{ query: string }>
            }
          ).pending.length
      )
    )
    .toBe(1)

  await afterRestartInput.fill('Fix login')
  await expect
    .poll(() =>
      app!.evaluate(
        () =>
          (
            (globalThis as Record<string, unknown>).__searchControl as {
              pending: Array<{ query: string }>
            }
          ).pending.length
      )
    )
    .toBe(2)

  // Release the stale "dark" reply first -> must be ignored!
  await app!.evaluate(() => {
    const control = (globalThis as Record<string, unknown>).__searchControl as {
      pending: Array<{ query: string; resolve: (reply: unknown) => void }>
      convBodyId: string
    }
    const stale = control.pending.shift()!
    stale.resolve({
      ok: true,
      matches: [
        {
          id: control.convBodyId,
          snippet: [{ text: 'stale dark snippet', highlighted: true }]
        }
      ]
    })
    const current = control.pending.shift()!
    current.resolve({ ok: true, matches: [] })
  })
  await expect(afterRestartDialog.getByRole('status')).toHaveCount(0)
  await expect(afterRestartDialog.getByRole('option')).toHaveCount(1)
  await expect(afterRestartDialog.getByRole('option', { name: /Fix login/ })).toHaveAttribute(
    'aria-selected',
    'true'
  )

  // Message search failure shows error and does NOT show "No results"
  await app!.evaluate(() => {
    const control = (globalThis as Record<string, unknown>).__searchControl as {
      failNext: boolean
    }
    control.failNext = true
  })
  await afterRestartInput.fill('zzzz-missing')
  await expect(afterRestartDialog.getByRole('alert')).toContainText('Conversation search failed.')
  await expect(afterRestartDialog.getByText('No results')).toHaveCount(0)

  // Double-click makes a permanent tab before the dialog closes
  await afterRestartInput.fill('Fix login')
  await afterRestartDialog.getByRole('option', { name: /Fix login/ }).dblclick()
  await expect(afterRestartDialog).toHaveCount(0)
  const fixLoginTab = page.getByRole('tab', { name: 'Fix login', exact: true })
  await expect(fixLoginTab).toBeVisible()
  await expect(fixLoginTab).not.toHaveClass(/italic/)

  // Enter keeps selected result open permanently
  await page.keyboard.press(shortcut)
  const enterDialog = page.getByRole('dialog', { name: 'Search', exact: true })
  await enterDialog.getByRole('textbox').fill('Add dark mode')
  await page.keyboard.press('Enter')
  await expect(enterDialog).toHaveCount(0)
  const darkTab = page.getByRole('tab', { name: 'Add dark mode', exact: true })
  await expect(darkTab).toBeVisible()
  await expect(darkTab).not.toHaveClass(/italic/)

  // Space on a focused result row previews it (temporary tab) and closes after the delay
  await page.getByRole('button', { name: 'Close Alpha workspace', exact: true }).click()
  await expect(page.getByRole('tab', { name: 'Alpha workspace', exact: true })).toHaveCount(0)
  await page.keyboard.press(shortcut)
  const spaceDialog = page.getByRole('dialog', { name: 'Search', exact: true })
  await spaceDialog.getByRole('textbox').fill('Alpha workspace')
  const projectOption = spaceDialog.getByRole('option', { name: /Alpha workspace/ })
  await projectOption.focus()
  await page.keyboard.press('Space')
  await expect(spaceDialog).toHaveCount(0)
  const alphaTab = page.getByRole('tab', { name: 'Alpha workspace', exact: true })
  await expect(alphaTab).toBeVisible()
  await expect(alphaTab).toHaveClass(/italic/)
})

test('File New Idea opens capture above the current view while Go Ideas returns to the library scroll position', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 720))
  await createAndOpenProject()
  await page.evaluate(async () => {
    for (let index = 1; index <= 25; index++) {
      const reply = await window.api.ideas.request({
        action: 'create',
        title: `Library idea ${index}`,
        objective: `Objective for library idea ${index}`
      })
      if (!reply.ok) throw new Error(reply.error)
    }
  })

  // File -> New Idea opens capture above the Project tab without leaving it.
  await topMenuAction('File', 'New Idea…')
  const dialog = page.getByRole('dialog', { name: 'New Idea', exact: true })
  await expect(dialog).toBeVisible()
  await expect(page.getByRole('heading', { name: 'E2E project', exact: true })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Ideas', exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  // Go -> Ideas opens the library, and returning to it preserves scroll position.
  await topMenuAction('Go', 'Ideas')
  const ideasPanel = page.getByRole('tabpanel', { name: 'Ideas', exact: true })
  await expect(ideasPanel.getByRole('heading', { name: 'Ideas', exact: true })).toBeVisible()
  await expect(ideasPanel.getByRole('button', { name: 'New Idea', exact: true })).toBeVisible()
  await ideasPanel.click({ position: { x: 10, y: 10 } })
  const scrolled = await ideasPanel.evaluate((element) => {
    element.scrollTop = 320
    element.dispatchEvent(new Event('scroll'))
    return element.scrollTop
  })
  expect(scrolled).toBeGreaterThan(200)

  await page.getByRole('tab', { name: 'E2E project', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'E2E project', exact: true })).toBeVisible()
  await topMenuAction('Go', 'Ideas')
  await expect.poll(() => ideasPanel.evaluate((element) => element.scrollTop)).toBeGreaterThan(200)
})

async function openWindowMenu(target: Page): Promise<void> {
  const desktopButton = target.getByRole('button', { name: 'Window', exact: true })
  if (await desktopButton.isVisible()) {
    await desktopButton.click()
    return
  }
  await target.getByRole('button', { name: 'Application menu', exact: true }).click()
  await target.getByRole('menuitem', { name: 'Window', exact: true }).hover()
}

test('Window menu lists all windows, focuses and restores them, tracks renames and closes, and rescues off-edge windows on restart', async () => {
  test.setTimeout(60_000)
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 800))
  await createWorkItem('Review')
  await page.getByRole('tab', { name: 'Review', exact: true }).dblclick()
  await topMenuAction('File', 'New Work Item…')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Logs')
  await dialog.getByRole('button', { name: 'Create Work Item', exact: true }).click()
  await page.getByRole('tab', { name: 'E2E project', exact: true }).click()
  await page.getByRole('main').getByText('Logs', { exact: true }).click()
  await expect(page.getByRole('tab', { name: 'Logs', exact: true })).toBeVisible()

  const reviewOpened = app!.waitForEvent('window')
  await page.getByRole('tab', { name: 'Review', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Move into New Window', exact: true }).click()
  const reviewPage = await reviewOpened
  await reviewPage.waitForLoadState('domcontentloaded')

  const logsOpened = app!.waitForEvent('window')
  await page.getByRole('tab', { name: 'Logs', exact: true }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Move into New Window', exact: true }).click()
  const logsPage = await logsOpened
  await logsPage.waitForLoadState('domcontentloaded')

  // System window titles match the Window menu names.
  await expect
    .poll(() =>
      app!.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().map((window) => window.getTitle())
      )
    )
    .toEqual(expect.arrayContaining(['Main Window', 'Review', 'Logs']))

  // Main Window menu lists all three windows and marks Main Window as current.
  await openWindowMenu(page)
  await expect(page.getByRole('menuitem', { name: 'Main Window', exact: true })).toHaveAttribute(
    'aria-current',
    'true'
  )
  await expect(page.getByRole('menuitem', { name: 'Review', exact: true })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Logs', exact: true })).toBeVisible()
  await page.getByRole('menuitem', { name: 'Logs', exact: true }).click()

  // Choosing Logs brings it to the front.
  await expect
    .poll(() =>
      app!.evaluate(({ BrowserWindow }) => BrowserWindow.getFocusedWindow()?.getTitle() ?? null)
    )
    .toBe('Logs')

  // Floating window menu marks Logs as current and can focus Main Window.
  await openWindowMenu(logsPage)
  await expect(logsPage.getByRole('menuitem', { name: 'Logs', exact: true })).toHaveAttribute(
    'aria-current',
    'true'
  )
  await expect(logsPage.getByRole('menuitem', { name: 'Main Window', exact: true })).toBeVisible()
  await expect(logsPage.getByRole('menuitem', { name: 'Review', exact: true })).toBeVisible()
  await logsPage.getByRole('menuitem', { name: 'Main Window', exact: true }).click()
  await expect
    .poll(() =>
      app!.evaluate(({ BrowserWindow }) => BrowserWindow.getFocusedWindow()?.getTitle() ?? null)
    )
    .toBe('Main Window')

  // Renaming Review updates its name in all windows and its system window title.
  const reviewName = reviewPage.getByRole('textbox', { name: 'Name', exact: true })
  await reviewName.fill('Review renamed')
  await reviewName.blur()
  await expect
    .poll(() =>
      app!.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().map((window) => window.getTitle())
      )
    )
    .toContain('Review renamed')
  await openWindowMenu(page)
  await expect(page.getByRole('menuitem', { name: 'Review renamed', exact: true })).toBeVisible()
  // Escape from inside the menu: focus may not have moved off the Window button yet.
  await page.getByRole('menuitem', { name: 'Review renamed', exact: true }).press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)

  // Closing Logs removes it from the Window menu in remaining windows.
  await app!.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((window) => window.getTitle() === 'Logs')!
      .close()
  )
  await expect.poll(() => app!.windows().length).toBe(2)
  await openWindowMenu(page)
  await expect(page.getByRole('menuitem', { name: 'Logs', exact: true })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: 'Review renamed', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')

  // Save Review 20 px inside the right edge of the rightmost screen, quit and restart:
  // Review returns with reachable controls while Logs stays closed.
  const workArea = await app!.evaluate(({ screen }) =>
    screen
      .getAllDisplays()
      .map((display) => display.workArea)
      .reduce((rightmost, candidate) =>
        candidate.x + candidate.width > rightmost.x + rightmost.width ? candidate : rightmost
      )
  )
  await app!.evaluate(
    ({ BrowserWindow }, rect) => {
      const review = BrowserWindow.getAllWindows().find(
        (window) => window.getTitle() === 'Review renamed'
      )!
      review.setBounds(rect)
    },
    { x: workArea.x + workArea.width - 20, y: workArea.y + 100, width: 900, height: 670 }
  )
  await app!.close()
  await launchApp()

  await expect.poll(() => app!.windows().length).toBe(2)
  await expect
    .poll(() =>
      app!.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().map((window) => window.getTitle())
      )
    )
    .toEqual(expect.arrayContaining(['Main Window', 'Review renamed']))
  const restoredBounds = await app!.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .find((window) => window.getTitle() === 'Review renamed')!
      .getBounds()
  )
  expect(restoredBounds.x + restoredBounds.width).toBeLessThanOrEqual(
    workArea.x + workArea.width + 8
  )
  expect(restoredBounds.x).toBeGreaterThanOrEqual(workArea.x)
  expect(restoredBounds.y).toBeGreaterThanOrEqual(workArea.y)
})

test('focus commands cycle visible regions and hiding a focused sidebar returns to the editor', async () => {
  test.setTimeout(90000)
  await page.setViewportSize({ width: 1870, height: 984 })
  await createAndOpenProject(await createRepository())
  const focusedRegion = (): Promise<string | null> =>
    page
      .locator('[data-window-region]:focus-within')
      .getAttribute('data-window-region', { timeout: 1000 })
  await page.keyboard.press('Control+0')
  await expect.poll(focusedRegion).toBe('navigation')
  await page.keyboard.press('Control+b')
  await expect.poll(focusedRegion).toBe('editor')
  await page.keyboard.press('F6')
  await expect.poll(focusedRegion).toBe('support')
  await page.keyboard.press('F6')
  await expect.poll(focusedRegion).toBe('editor')
  await page.keyboard.press('Shift+F6')
  await expect.poll(focusedRegion).toBe('support')
  await page.keyboard.press('Control+0')
  await expect.poll(focusedRegion).toBe('navigation')
  await topMenuAction('Go', 'Focus Terminal')
  await expect(page.locator('.xterm-helper-textarea')).toBeFocused()
  await page.keyboard.press('F6')
  await expect.poll(focusedRegion).toBe('navigation')
  await page.keyboard.press('Shift+F6')
  await expect(page.locator('.xterm-helper-textarea')).toBeFocused()
  await topMenuAction('Terminal', 'New Terminal')
  await expect(page.locator('.xterm-helper-textarea')).toHaveCount(2)
  await topMenuAction('Terminal', 'Previous Terminal')
  await expect(page.locator('.xterm:visible .xterm-helper-textarea')).toBeFocused()
  await topMenuAction('Go', 'Focus Active Editor')
  await expect.poll(focusedRegion).toBe('editor')
  const divider = page.getByRole('separator', { name: 'Resize left side bar' })
  await divider.press('ArrowRight')
  await expect(divider).toBeFocused()
})

test('file previews return to their row and hiding the sidebar restores the message caret', async () => {
  test.setTimeout(90000)
  await page.setViewportSize({ width: 1870, height: 984 })
  const repository = await createRepository({ 'note.txt': 'Example' })
  await createAndOpenProject(repository)
  await topMenuAction('File', 'New Conversation')
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  const right = page.getByRole('complementary', { name: 'Supporting panel' })
  await right.getByRole('tab', { name: 'Files', exact: true }).click()
  const row = right.getByRole('button', { name: 'note.txt', exact: true })
  await row.click()
  await right.getByRole('button', { name: 'Close preview' }).click()
  await expect(row).toBeFocused()
  await message.fill('ac')
  await message.press('End')
  await message.press('ArrowLeft')
  await row.click()
  await page.keyboard.press('Control+Alt+b')
  await expect(message).toBeFocused()
  await page.keyboard.type('b')
  await expect(message).toContainText('abc')
  await page.keyboard.press('Control+,')
  await expect(page.getByRole('dialog', { name: 'Settings', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(message).toBeFocused()
  await page.keyboard.press('Control+j')
  await expect(page.locator('.xterm:visible')).toBeVisible()
  await expect(message).toBeFocused()
  await topMenuAction('Go', 'Focus Terminal')
  await expect(page.locator('.xterm-helper-textarea')).toBeFocused()
  await page.keyboard.press('Control+j')
  await expect(message).toBeFocused()
  await topMenuAction('Go', 'Focus Right Sidebar')
  await unlink(join(repository, 'note.txt'))
  await right.getByRole('tab', { name: 'Files', exact: true }).click()
  await right.getByRole('button', { name: 'Refresh files' }).click()
  await expect(right.getByText('This folder is empty.')).toBeVisible()
  await right.getByRole('tab', { name: 'note.txt', exact: true }).click()
  await right.getByRole('button', { name: 'Close preview' }).click()
  await expect(message).toBeFocused()
})

test('agent updates, menu toggles and mouse resizing preserve a draft', async () => {
  await page.setViewportSize({ width: 1400, height: 850 })
  await createAndOpenProject(await createRepository())
  await topMenuAction('File', 'New Conversation')
  await page.getByRole('combobox', { name: 'Model Target' }).click()
  await page.getByRole('option', { name: /Fake Model/ }).click()
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  await message.fill('MENU_WAIT')
  await message.press('Enter')
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
  await message.fill('ac')
  await message.press('End')
  await message.press('ArrowLeft')
  await expect(page.getByText('Retained response')).toBeVisible()
  await expect(message).toBeFocused()
  await topMenuAction('View', 'Right Sidebar')
  await expect(message).toBeFocused()
  await page.getByRole('button', { name: /Show right side bar/ }).click()
  await expect(message).toBeFocused()
  const handle = page.getByRole('separator', { name: 'Resize left side bar' })
  await handle.hover()
  await page.mouse.down()
  const box = (await handle.boundingBox())!
  await page.mouse.move(box.x + 40, box.y + 30)
  await page.mouse.up()
  await expect(message).toBeFocused()
  await page.keyboard.type('b')
  await expect(message).toContainText('abc')
})
