import { readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { join } from 'node:path'
import { expect, type Locator, type Page } from '@playwright/test'
import { restoreProjectConversation } from './support/restoreProjectConversation'
import { app, closeApp, launchApp, page, test, userData } from './support/app'
import { openPlace } from './support/openPlace'
import {
  createAndOpenProject,
  createIdea,
  createProject,
  openProjectSection
} from './support/steps'

test('Codex search citations resolve, persist, and recover from retained thread history', async () => {
  const iconRequests: string[] = []
  const iconServer = createServer(async (request, response) => {
    iconRequests.push(request.url ?? '')
    response.writeHead(200, { 'content-type': 'image/png' })
    response.end(await readFile(join(process.cwd(), 'resources', 'favicon.png')))
  }).listen(0, '127.0.0.1')
  await once(iconServer, 'listening')
  const origin = `http://127.0.0.1:${(iconServer.address() as { port: number }).port}`
  await writeFile(join(userData, 'citation-icon-origin'), origin)
  try {
    await createIdea('Verify source links', 'Citation check')
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill('WEB_CITATIONS')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    const messages = page.getByRole('region', { name: 'Conversation messages' })
    const firstSource = messages.getByRole('link', {
      name: 'First source with a very long title that should be truncated in the citation pill',
      exact: true
    })
    const secondSource = messages.getByRole('link', { name: 'Second source', exact: true })
    await expect(firstSource.locator('img')).toHaveAttribute('src', `${origin}/favicon.ico`)
    await expect
      .poll(() =>
        firstSource.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)
      )
      .toBeGreaterThan(0)
    expect(
      await page.evaluate(
        (url) =>
          new Promise((resolve) => {
            const image = new Image()
            image.onload = () => resolve('loaded')
            image.onerror = () => resolve('blocked')
            image.src = url
          }),
        `${origin}/tracking.png`
      )
    ).toBe('blocked')
    expect(iconRequests).not.toContain('/tracking.png')
    await expect(secondSource.locator('svg')).toBeVisible()
    await expect(firstSource).toBeVisible()
    await expect
      .poll(() =>
        firstSource.locator('span').evaluate((element) => element.scrollWidth > element.clientWidth)
      )
      .toBe(true)
    const sourceTooltip = page.getByRole('tooltip', {
      name: 'First source with a very long title that should be truncated in the citation pill',
      exact: true
    })
    await firstSource.hover()
    await expect(sourceTooltip).toBeVisible()
    await page.mouse.move(0, 0)
    await firstSource.focus()
    await expect(firstSource).toBeFocused()
    await expect(sourceTooltip).toBeVisible()
    await page.screenshot({ path: join(process.cwd(), 'output/playwright/search-citations.png') })
    await expect(
      messages.getByRole('link', {
        name: 'First source with a very long title that should be truncated in the citation pill',
        exact: true
      })
    ).toHaveAttribute('href', `${origin}/first`)
    await expect(
      messages.getByRole('link', {
        name: 'First source with a very long title that should be truncated in the citation pill',
        exact: true
      })
    ).toHaveAttribute('target', '_blank')
    await expect(
      messages.getByRole('link', { name: 'Second source', exact: true })
    ).toHaveAttribute('href', 'http://127.0.0.1:1/second')
    await expect(messages.getByText('Source unavailable', { exact: false })).toBeVisible()
    await expect(messages.getByRole('link', { name: 'Unsafe source', exact: true })).toHaveCount(0)
    await expect(messages.locator('code')).toHaveText(
      '\uE200cite\uE202turn0search0\uE202turn0search1\uE201'
    )
    await closeApp()
    const path = join(userData, 'persistence', 'app-state.json')
    const state = JSON.parse(await readFile(path, 'utf8'))
    const turn = state.conversations.find(
      (conversation: { id: string }) => conversation.id === state.ideas[0].conversationIds[0]
    ).turns[0]
    expect(turn.citations).toEqual([
      {
        refId: 'turn0search0',
        title: 'First source with a very long title that should be truncated in the citation pill',
        url: `${origin}/first`
      },
      { refId: 'turn0search1', title: 'Second source', url: 'http://127.0.0.1:1/second' }
    ])
    delete turn.citations
    await writeFile(path, JSON.stringify(state))
    await launchApp()
    await page.getByRole('tab', { name: 'Citation check', exact: true }).click()
    await expect(
      page.getByRole('link', {
        name: 'First source with a very long title that should be truncated in the citation pill',
        exact: true
      })
    ).toHaveAttribute('href', `${origin}/first`)
    await expect(page.getByRole('link', { name: 'Second source', exact: true })).toHaveAttribute(
      'href',
      'http://127.0.0.1:1/second'
    )
    await closeApp()
    const restored = JSON.parse(await readFile(path, 'utf8'))
    const citations = restored.conversations.find(
      (conversation: { id: string }) => conversation.id === restored.ideas[0].conversationIds[0]
    ).turns[0].citations
    expect(citations).toEqual([
      {
        refId: 'turn0search0',
        title: 'First source with a very long title that should be truncated in the citation pill',
        url: `${origin}/first`
      },
      { refId: 'turn0search1', title: 'Second source', url: 'http://127.0.0.1:1/second' }
    ])
  } finally {
    await new Promise<void>((resolve, reject) =>
      iconServer.close((error) => (error ? reject(error) : resolve()))
    )
  }
})

test('built app restores the Project Conversation without renderer execution authority', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()

  await restoreProjectConversation(page)

  await expect(page.getByRole('heading', { name: 'New Conversation' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible()
  const send = page.getByRole('button', { name: 'Send' })
  await expect(send).toBeVisible()
  await expect(send).toBeDisabled()
})

test('Conversation displays streamed text before completion and formats the final response', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await restoreProjectConversation(page)
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const count = document.querySelectorAll('.streaming-token-fade').length
      if (count) document.body.dataset.streamingFadeSeen = 'yes'
      document.body.dataset.streamingFadeMax = String(
        Math.max(Number(document.body.dataset.streamingFadeMax ?? 0), count)
      )
    })
    observer.observe(document.body, { childList: true, subtree: true })
  })
  const composer = page.getByRole('textbox', { name: 'Message', exact: true })
  await composer.fill('STREAM_PROBE')
  await composer.press('Enter')
  await expect(page.locator('.assistant-markdown strong').getByText('First')).toBeVisible({
    timeout: 1500
  })
  await expect(page.locator('.assistant-markdown em').getByText('paragraph')).toBeVisible({
    timeout: 1500
  })
  await expect(page.getByText('The agent is streaming a response.', { exact: true })).toBeAttached()
  await expect.poll(() => page.locator('body').getAttribute('data-streaming-fade-seen')).toBe('yes')
  await expect(page.locator('.streaming-token-fade')).toHaveCount(0, { timeout: 1500 })
  expect(
    Number(await page.locator('body').getAttribute('data-streaming-fade-max'))
  ).toBeLessThanOrEqual(8)
  await expect(page.locator('.assistant-markdown strong').getByText('First')).toBeVisible({
    timeout: 5000
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const reducedMotionAnimation = await page.evaluate(() => {
    const element = document.createElement('span')
    element.className = 'streaming-token-fade'
    document.body.append(element)
    const animation = getComputedStyle(element).animationName
    element.remove()
    return animation
  })
  expect(reducedMotionAnimation).toBe('none')
})

test('code blocks copy their exact code while a response streams', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 1200))
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await restoreProjectConversation(page)
  const composer = page.getByRole('textbox', { name: 'Message', exact: true })
  await composer.fill('CODE_BLOCK MENU_WAIT')
  await composer.press('Enter')
  const messages = page.getByRole('region', { name: 'Conversation messages' })
  const code = messages.locator('pre')
  // One button for the block and none for the inline code.
  const copy = messages.getByRole('button', { name: 'Copy code', exact: true })
  await expect(messages.locator('code')).toHaveCount(2)
  await expect(copy).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()

  await expect(copy).toHaveCSS('opacity', '0')
  await code.hover()
  await expect(copy).toHaveCSS('opacity', '1')
  const before = (await copy.boundingBox())!
  const codeBox = (await code.boundingBox())!
  expect(before.x).toBeGreaterThanOrEqual(codeBox.x + codeBox.width)
  expect(
    await code.evaluate((element) => {
      element.scrollLeft = 200
      return element.scrollLeft
    })
  ).toBe(200)
  expect(await copy.boundingBox()).toEqual(before)

  const source = `if (ready) {\n    start()\n\n\tlog('${'long '.repeat(80)}')\n}`
  const clipboard = (): Promise<string> =>
    app!.evaluate(({ clipboard }) => clipboard.readText().replaceAll('\r\n', '\n'))
  await copy.click()
  await expect.poll(clipboard).toBe(source)

  await app!.evaluate(({ clipboard }) => clipboard.clear())
  await composer.focus()
  await page.mouse.move(0, 0)
  await expect(copy).toHaveCSS('opacity', '0')
  await copy.focus()
  await expect(copy).toHaveCSS('opacity', '1')
  await page.screenshot({ path: join(process.cwd(), 'output/playwright/copy-code.png') })
  await copy.press('Enter')
  await expect.poll(clipboard).toBe(source)
})

test('Conversation sends with the keyboard', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await restoreProjectConversation(page)
  const target = page.getByRole('combobox', { name: 'Model Target' })
  await expect(target).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await target.hover()
  await expect(target).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await target.click()
  const readTriggerAppearance = (element: HTMLElement): Record<string, string> => {
    const style = getComputedStyle(element)
    return {
      backgroundColor: style.backgroundColor,
      borderRadius: style.borderRadius,
      fontWeight: style.fontWeight,
      boxShadow: style.boxShadow
    }
  }
  const modelOpenAppearance = await target.evaluate(readTriggerAppearance)
  expect(modelOpenAppearance.backgroundColor).toBe(
    await page.locator('body').evaluate((element) => getComputedStyle(element).backgroundColor)
  )
  expect(await target.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe(
    'rgba(0, 0, 0, 0)'
  )
  const search = page.getByRole('textbox', { name: 'Search models' })
  await expect(search).toBeFocused()
  const providerHeader = page
    .getByRole('group', { name: 'Codex', exact: true })
    .getByRole('button', { name: 'Codex', exact: true })
  expect(
    await providerHeader.evaluate((element) => Number(getComputedStyle(element).fontWeight))
  ).toBeGreaterThanOrEqual(600)
  expect(
    await providerHeader.evaluate((element) => getComputedStyle(element).backgroundColor)
  ).not.toBe('rgba(0, 0, 0, 0)')
  await expect(
    page
      .getByRole('group', { name: 'Codex', exact: true })
      .getByRole('option', { name: /Fake Model/ })
  ).toBeVisible()
  await search.fill('no matching model')
  await expect(page.getByText('No models found')).toBeVisible()
  await expect(page.getByRole('group', { name: 'Codex', exact: true })).toHaveCount(0)
  await search.fill('Fake Model')
  await page.getByRole('option', { name: /Fake Model/ }).click()
  await target.click()
  await expect(search).toHaveValue('')
  await expect(page.getByRole('option', { name: /Fake Model/ })).toHaveAttribute(
    'data-combobox-active',
    'true'
  )
  await expect(page.getByRole('option', { name: /Fake Model/ })).toHaveAttribute(
    'data-combobox-selected',
    'true'
  )
  await search.press('Escape')
  await expect(target).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  const effort = page.getByRole('combobox', { name: 'Reasoning effort' })
  await effort.click()
  expect(await effort.evaluate(readTriggerAppearance)).toEqual(modelOpenAppearance)
  await page.getByRole('option', { name: 'High', exact: true }).click()
  await expect(effort).toHaveValue('High')
  await target.click()
  await page.getByRole('option', { name: /Fake Model/ }).click()
  await expect(effort).toHaveValue('High')
  const permission = page.getByRole('combobox', { name: 'Permission level' })
  await page.mouse.move(0, 0)
  const idleBackground = await permission.evaluate(
    (element) => getComputedStyle(element).backgroundColor
  )
  await permission.hover()
  expect(await permission.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(
    idleBackground
  )
  await permission.click()
  expect(await permission.evaluate(readTriggerAppearance)).toEqual(modelOpenAppearance)
  await permission.press('Escape')

  const composer = page.getByRole('textbox', { name: 'Message', exact: true })
  await composer.fill('Inspect this')
  await composer.press('Enter')
  await expect(page.getByText('Retained response')).toBeVisible({ timeout: 15_000 })
})

test('the chosen key sends the message in every open window', async () => {
  test.setTimeout(60_000)
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1200, 800))
  await createAndOpenProject()
  await restoreProjectConversation(page)
  const messageIn = (target: Page): Locator =>
    target.getByRole('textbox', { name: 'Message', exact: true })
  const expectSendKey = async (target: Page, key: string): Promise<void> => {
    await target.mouse.move(0, 0)
    await target.getByRole('button', { name: 'Send', exact: true }).hover()
    await expect(target.getByRole('tooltip', { name: `Send (${key})`, exact: true })).toBeVisible()
  }
  const chooseSendKey = async (label: string): Promise<void> => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
    await settings.getByRole('tab', { name: 'Agents', exact: true }).click()
    await settings.getByLabel('Send messages with', { exact: true }).click()
    await page.getByRole('option', { name: label, exact: true }).click()
    await settings.getByRole('button', { name: 'Save', exact: true }).click()
    const save = settings.getByRole('button', { name: 'Save', exact: true })
    await expect(save).toBeDisabled()
    // Settings stay open while they are being saved, when the button is disabled too.
    await expect(save).not.toHaveAttribute('data-loading')
    await page.keyboard.press('Escape')
    await expect(settings).toHaveCount(0)
  }
  const mac = process.platform === 'darwin'
  const modifiedLabel = mac ? 'Cmd+Enter' : 'Ctrl+Enter'
  const modifiedKey = mac ? '⌘Enter' : 'Ctrl+Enter'
  const composer = messageIn(page)

  await composer.fill('Draft')
  await expectSendKey(page, 'Enter')
  await page.getByRole('tab', { selected: true }).first().click({ button: 'right' })
  const opened = app!.waitForEvent('window')
  await page.getByRole('menuitem', { name: 'Copy into New Window', exact: true }).click()
  const floating = await opened
  await messageIn(floating).fill('Other draft')
  await expectSendKey(floating, 'Enter')

  await chooseSendKey(`${modifiedLabel} always`)
  await expectSendKey(page, modifiedKey)
  await expectSendKey(floating, modifiedKey)
  await messageIn(floating).press('Enter')
  await expect(messageIn(floating).locator(':scope > p')).toHaveCount(2)
  await floating.close()

  await composer.fill('$rev')
  await expect(page.getByRole('option', { name: /\$review/ })).toBeVisible()
  await composer.press('Enter')
  await expect(composer.locator('[data-skill="review"]')).toBeVisible()
  await expect(composer.locator(':scope > p')).toHaveCount(1)

  await composer.fill('')
  await composer.pressSequentially('- First')
  await composer.press('Enter')
  await composer.pressSequentially('Second')
  await expect(composer.locator('ul > li')).toHaveCount(2)
  await composer.press('Enter')
  await composer.press('Enter')
  await expect(composer.locator('ul > li')).toHaveCount(2)
  await composer.pressSequentially('```')
  await composer.pressSequentially('const a = 1')
  await composer.press('Enter')
  await composer.pressSequentially('const b = 2')
  await expect(composer.locator('pre')).toHaveText('const a = 1\nconst b = 2')
  await composer.press('ControlOrMeta+Enter')
  await expect(composer).toHaveText('')
  await expect(page.getByText('Retained response')).toBeVisible({ timeout: 15_000 })

  await chooseSendKey(`${modifiedLabel} for multiline messages`)
  await composer.fill('')
  await composer.pressSequentially('- One item')
  await expect(composer.locator('ul > li')).toHaveCount(1)
  await expectSendKey(page, 'Enter')
  await composer.press('Shift+Enter')
  await composer.pressSequentially('Another')
  await expectSendKey(page, modifiedKey)
  await composer.press('Enter')
  await expect(composer.locator('ul > li')).toHaveCount(3)
  await composer.fill('')
  await composer.pressSequentially('```const a = 1')
  await expectSendKey(page, 'Enter')
  await composer.fill('One line')
  await expectSendKey(page, 'Enter')
  await composer.press('Shift+Enter')
  await composer.pressSequentially('Two lines')
  await expectSendKey(page, modifiedKey)
  await page.reload()
  await expect(composer).toContainText('Two lines')
  await expectSendKey(page, modifiedKey)
  await composer.press('Enter')
  await expect(composer).toContainText('Two lines')
  await composer.press('ControlOrMeta+Enter')
  await expect(composer).toHaveText('')
  await expect(page.getByText('Retained response')).toHaveCount(2, { timeout: 15_000 })
  await composer.fill('Short')
  await composer.press('Enter')
  await expect(composer).toHaveText('')
  await expect(page.getByText('Retained response')).toHaveCount(3, { timeout: 15_000 })
})

test('Project preset inspection and replacement persist and dispatch the selected installed method', async () => {
  await createAndOpenProject()
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  await openProjectSection('Skills')
  const flow = page.getByRole('region', { name: 'Prescribed skill flow' })
  await expect(flow).toContainText('Planning → Implementation → Review remains fixed')
  await flow.getByRole('button', { name: /^Cubit adaptations/ }).click()
  const planningDetails = flow.getByRole('article', { name: 'planning step' })
  await planningDetails.getByRole('button', { name: 'Inputs & approval', exact: true }).click()
  await expect(planningDetails.getByText('Existing Planning acceptance')).toBeVisible()
  await expect(planningDetails.getByText('to-spec', { exact: true })).toBeVisible()
  await expect(flow.getByText(/Agents never commit/)).toBeVisible()
  await flow.getByRole('button', { name: /^Cubit adaptations/ }).click()
  const planning = flow.getByRole('combobox', { name: 'planning skill', exact: true })
  await planning.click()
  await page.getByRole('option', { name: /^docs · repo/ }).click()
  await expect(flow).toContainText('Revision 1')
  await planning.click()
  await page.getByRole('option', { name: /^review · repo/ }).click()
  await expect(flow).toContainText('Revision 2')
  await page.reload()
  await openProjectSection('Skills')
  await expect(flow.getByRole('combobox', { name: 'planning skill', exact: true })).toHaveValue(
    /^review · repo/
  )
  const selection = await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const preset = state.projects[0].skillPreset!
    const method = preset.selections.planning!
    const result = await window.api.conversations.request({
      action: 'send',
      projectId: state.projects[0].id,
      prompt: `$${method.name}@${method.id} inspect this`
    })
    if (!result.ok) throw new Error(result.error)
    return { conversationId: result.conversation!.id, skillId: method.id }
  })
  await expect
    .poll(async () =>
      page.evaluate(async ({ conversationId }) => {
        const reply = await window.api.conversations.request({ action: 'read', conversationId })
        return reply.ok ? reply.conversation?.turns.at(-1)?.method?.dispatched : []
      }, selection)
    )
    .toEqual([selection.skillId])
  await page.screenshot({
    path: join(process.cwd(), 'output/playwright/prescribed-skill-flow.png'),
    fullPage: true
  })
})

test('Matt and Superpowers presets can be selected and survive reload', async () => {
  await createAndOpenProject()
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  await openProjectSection('Skills')
  const flow = page.getByRole('region', { name: 'Prescribed skill flow' })
  const presets = flow.getByRole('combobox', { name: 'Workflow preset' })
  await expect(presets).toHaveValue('Matt')
  await presets.click()
  await page.getByRole('option', { name: 'Matt', exact: true }).click()
  await expect(flow).toContainText('Revision 1')
  await presets.click()
  await page.getByRole('option', { name: 'Superpowers', exact: true }).click()
  await expect(flow).toContainText('Superpowers v1')
  await expect(flow).toContainText('Revision 2')
  const planning = flow.getByRole('article', { name: 'planning step' })
  await planning.getByRole('button', { name: 'Inputs & approval', exact: true }).click()
  await expect(planning.getByText('superpowers:writing-plans', { exact: true })).toBeVisible()
  await page.reload()
  await openProjectSection('Skills')
  await expect(presets).toHaveValue('Superpowers')
  await presets.click()
  await page.getByRole('option', { name: 'Matt', exact: true }).click()
  await expect(flow).toContainText('Matt v1')
  await expect(flow).toContainText('Revision 3')
})

test('preset diagnostics stay collapsed, filter by status, and reveal individual package details', async () => {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1450, 1000))
  await createAndOpenProject()
  await page.getByRole('button', { name: 'Edit project', exact: true }).click()
  await openProjectSection('Skills')
  const flow = page.getByRole('region', { name: 'Prescribed skill flow' })
  await expect(flow.getByRole('article')).toHaveCount(6)
  await expect(flow.getByRole('textbox', { name: 'Search installed skills' })).not.toBeVisible()
  await expect(flow.getByText(/requires unsupported runtime tools/)).not.toBeVisible()
  await flow.scrollIntoViewIfNeeded()
  await page.screenshot({
    path: join(process.cwd(), 'output/playwright/prescribed-flow-readable.png')
  })
  const diagnostics = flow.getByRole('button', { name: /^Installed skill diagnostics/ })
  await expect(diagnostics).toContainText('4 installed · 2 ready · 1 blocked')
  await diagnostics.click()
  await flow.getByRole('button', { name: 'Blocked (1)', exact: true }).click()
  const blocked = flow.getByRole('button', { name: /template-with-a-long-skill-name/ })
  await expect(blocked).toBeVisible()
  await expect(flow.getByRole('button', { name: /^docs repo/ })).not.toBeVisible()
  await blocked.click()
  await expect(flow.getByText(/requires unsupported runtime tools: delegation/)).toBeVisible()
  await expect(flow.getByText(/skills[\\/]blocked[\\/]SKILL.md/)).toBeVisible()
  const search = flow.getByRole('textbox', { name: 'Search installed skills' })
  await search.fill('not-an-installed-skill')
  await expect(flow.getByText('No matching skills.', { exact: true })).toBeVisible()
  await search.fill('template')
  await expect(blocked).toBeVisible()
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 700))
  await blocked.scrollIntoViewIfNeeded()
  const width = await blocked.evaluate((element) => ({
    element: element.getBoundingClientRect().width,
    parent: element.parentElement!.getBoundingClientRect().width
  }))
  expect(width.element).toBeLessThanOrEqual(width.parent)
  await page.screenshot({
    path: join(process.cwd(), 'output/playwright/prescribed-diagnostics-narrow.png')
  })
})

test('chat skill autocomplete inserts a chip and invokes the skill natively', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await restoreProjectConversation(page)
  const composer = page.getByRole('textbox', { name: 'Message', exact: true })
  await composer.fill('$no-such-skill')
  await expect(page.getByText('No matching skills.', { exact: true })).toBeVisible()
  await composer.press('Escape')
  await expect(page.getByRole('listbox', { name: 'Skills' })).toHaveCount(0)
  await composer.fill('$rev')
  const option = page.getByRole('option', { name: /\$review/ })
  await expect(option).toBeVisible()
  await expect(option).toContainText('Review this change')
  await composer.press('ArrowDown')
  await composer.press('Enter')
  await expect(composer.locator('[data-skill="review"]')).toHaveText('$review · repo')
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)
  await composer.fill('/')
  await expect(option).toBeVisible()
  await composer.pressSequentially('rev')
  await expect(option).toBeVisible()
  await expect(page.getByRole('option', { name: /\$docs/ })).toHaveCount(0)
  await composer.press('Enter')
  await expect(composer.locator('[data-skill="review"]')).toHaveText('$review · repo')
  await composer.fill('/skill:rev')
  await expect(option).toBeVisible()
  await composer.press('Tab')
  await expect(composer.locator('[data-skill="review"]')).toBeVisible()
  await composer.press('Backspace')
  await composer.press('Backspace')
  await expect(composer.locator('[data-skill="review"]')).toHaveCount(0)
  await composer.fill('$')
  await option.click()
  await composer.pressSequentially('inspect this $doc')
  await page.getByRole('option', { name: /\$docs/ }).click()
  await expect(composer.locator('[data-skill="docs"]')).toHaveText('$docs · repo')
  await composer.press('Enter')
  await expect(page.getByText('Retained response')).toBeVisible({ timeout: 15_000 })
  await expect(composer).toHaveText('')
})

test('composer handles repeated letter and deletion keydowns without losing text', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .dblclick()
  await restoreProjectConversation(page)
  const composer = page.getByRole('textbox', { name: 'Message', exact: true })
  await expect(page.getByText('Ask the agent...', { exact: true })).toBeVisible()
  await composer.click()
  for (let count = 1; count <= 60; count++) {
    await page.keyboard.down('a')
    if (count % 10 === 0) await expect(composer).toHaveText('a'.repeat(count))
  }
  await page.keyboard.up('a')
  for (let count = 59; count >= 0; count--) {
    await page.keyboard.down('Backspace')
    if (count % 10 === 0) await expect(composer).toHaveText('a'.repeat(count))
  }
  await page.keyboard.up('Backspace')
  await expect(page.getByText('Ask the agent...', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled()
  await composer.pressSequentially('word '.repeat(30))
  await page.keyboard.down(process.platform === 'darwin' ? 'Alt' : 'Control')
  for (let count = 0; count < 30; count++) await page.keyboard.down('Backspace')
  await page.keyboard.up('Backspace')
  await page.keyboard.up(process.platform === 'darwin' ? 'Alt' : 'Control')
  await expect(composer).toHaveText('')
  await expect(page.getByText('Ask the agent...', { exact: true })).toBeVisible()
})

test('message lists hide the placeholder and Shift+Enter continues or exits the list', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .dblclick()
  await restoreProjectConversation(page)
  const composer = page.getByRole('textbox', { name: 'Message', exact: true })
  const placeholder = page.getByText('Ask the agent...', { exact: true })
  for (const [marker, tag] of [
    ['- ', 'ul'],
    ['1. ', 'ol']
  ]) {
    await composer.press('ControlOrMeta+a')
    await composer.press('Backspace')
    await expect(placeholder).toBeVisible()
    await composer.pressSequentially(marker)
    await expect(composer.locator(`${tag} > li`)).toHaveCount(1)
    await expect(placeholder).toBeHidden()
    await composer.press('Shift+Enter')
    await expect(composer.locator(tag)).toHaveCount(0)
    await expect(placeholder).toBeVisible()
    await composer.pressSequentially(marker)
    await composer.pressSequentially('First item')
    await composer.press('Shift+Enter')
    await expect(composer.locator(`${tag} > li`)).toHaveCount(2)
    await composer.pressSequentially('Second item')
    await composer.press('Shift+Enter')
    await expect(composer.locator(`${tag} > li`)).toHaveCount(3)
    await composer.press('Shift+Enter')
    await expect(composer.locator(`${tag} > li`)).toHaveCount(2)
    await composer.pressSequentially('Outside the list')
    await expect(composer.locator(':scope > p').first()).toHaveText('Outside the list')
    await composer.press('Shift+Enter')
    await expect(composer.locator(':scope > p').first().locator('br')).toHaveCount(2)
  }
})

test('a place opens its request or message once per call and leaves the view to the user', async () => {
  await createAndOpenProject()
  const ids = await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw Error(state.error)
    const reply = await window.api.conversations.request({
      action: 'send',
      projectId: state.projects[0].id,
      newConversationId: crypto.randomUUID(),
      prompt: 'PERMISSION_STREAM',
      permission: 'alwaysAsk'
    })
    if (!reply.ok) throw Error(reply.error)
    return { conversationId: reply.conversation.id, turnId: reply.conversation.turns[0].id }
  })
  const readTurn = (): Promise<{ activityId?: string; messageId?: string }> =>
    page.evaluate(async ({ conversationId }) => {
      const reply = await window.api.conversations.request({ action: 'read', conversationId })
      const turn = reply.ok ? reply.conversation?.turns[0] : undefined
      return {
        activityId: turn?.activities.find(({ type }) => type === 'permission')?.id,
        messageId: turn?.messages.find(({ role }) => role === 'user')?.id
      }
    }, ids)
  await expect.poll(async () => (await readTurn()).activityId).toBeTruthy()
  const { activityId, messageId } = await readTurn()
  await expect(page.getByRole('region', { name: 'Conversation messages' })).toHaveCount(0)

  const requestPlace = { kind: 'request', ...ids, activityId: activityId! } as const
  expect(await openPlace(page, requestPlace)).toBe('opened')
  const messages = page.getByRole('region', { name: 'Conversation messages' })
  const request = messages.locator('details:focus')
  await expect(request.getByRole('button', { name: 'Allow once' })).toBeInViewport()
  await expect(request).toHaveAttribute('data-place-highlight')

  const scrollTop = (): Promise<number> => messages.evaluate((node) => node.scrollTop)
  const height = (): Promise<number> => messages.evaluate((node) => node.scrollHeight)
  await messages.hover()
  await page.mouse.wheel(0, 700)
  await expect.poll(scrollTop).toBeGreaterThan(400)
  await expect(page.locator('[data-place-highlight]')).toHaveCount(0, { timeout: 5000 })
  const left = await scrollTop()
  const before = await height()
  await expect.poll(height).toBeGreaterThan(before + 100)
  expect(await scrollTop()).toBe(left)
  await expect(page.locator('[data-place-highlight]')).toHaveCount(0)

  const message = { kind: 'message', ...ids, messageId: messageId! } as const
  const prompt = messages.locator('div:focus', { hasText: 'PERMISSION_STREAM' })
  for (let time = 0; time < 2; time++) {
    expect(await openPlace(page, message)).toBe('opened')
    await expect(prompt).toBeInViewport()
    await messages.hover()
    await page.mouse.wheel(0, 700)
    await expect(prompt).not.toBeInViewport()
  }

  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  await expect(messages.getByText(/^Stopped after/)).toBeAttached()
  await expect(messages.getByText('Activity', { exact: true })).toHaveCount(0)
  expect(await openPlace(page, requestPlace)).toBe('opened')
  await expect(messages.locator('details:focus')).toBeInViewport()

  expect(await openPlace(page, { ...message, messageId: crypto.randomUUID() })).toBe('missing')
  await expect(page.getByRole('status').getByText('This place no longer exists.')).toBeVisible()
  await expect(messages).toBeVisible()
})

test('permission requests show the real command, files with proposed change, and missing details', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await restoreProjectConversation(page)

  const permissionPicker = page.getByRole('combobox', { name: 'Permission level' })
  await permissionPicker.click()
  await page.getByRole('option', { name: 'Always ask', exact: true }).click()

  const composer = page.getByRole('textbox', { name: 'Message', exact: true })
  const messages = page.getByRole('region', { name: 'Conversation messages' })

  // 1. Command request shows exact command, directory, and explanation; Allow once runs once and next command asks again.
  const projectDirectory = await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    return state.projects[0].repositoryLocation
  })
  await composer.fill('PERMISSION_COMMAND')
  await composer.press('Enter')
  const firstCard = messages.locator('details[open]', { hasText: 'Run command' })
  await expect(firstCard).toBeVisible()
  await expect(firstCard.getByText('pnpm test -- first-launch', { exact: true })).toBeVisible()
  await expect(firstCard.getByText(projectDirectory, { exact: true })).toBeVisible()
  await expect(firstCard.getByText("Agent's explanation", { exact: true })).toBeVisible()
  await expect(firstCard.getByText('Run the unit tests', { exact: true })).toBeVisible()

  await firstCard.getByRole('button', { name: 'Allow once', exact: true }).click()

  const secondCard = messages.locator('details[open]', { hasText: 'Re-run the unit tests' })
  await expect(secondCard).toBeVisible()
  await expect(secondCard.getByText('pnpm test -- first-launch', { exact: true })).toBeVisible()
  await secondCard.getByRole('button', { name: 'Deny', exact: true }).click()

  await expect(messages.getByText('Commands finished', { exact: true })).toBeVisible()
  await messages
    .getByText(/^Worked for/)
    .first()
    .click()
  const historyCard = messages.locator('details details', { hasText: 'Allowed once' })
  await expect(historyCard).toContainText('Run command')
  await historyCard.locator('summary').click()
  await expect(historyCard.getByText('pnpm test -- first-launch', { exact: true })).toBeVisible()

  // 2. File change of two files shows both paths and opens the proposed change diff.
  await composer.fill('PERMISSION_FILES')
  await composer.press('Enter')
  const filesCard = messages.locator('details[open]', { hasText: 'Change files' })
  await expect(filesCard).toBeVisible()
  await expect(filesCard.getByRole('button', { name: 'src/first.ts', exact: true })).toBeVisible()
  await expect(filesCard.getByRole('button', { name: 'src/second.ts', exact: true })).toBeVisible()
  await expect(filesCard.getByText('Update both modules', { exact: true })).toBeVisible()
  await filesCard.getByRole('button', { name: 'View proposed change', exact: true }).click()
  await expect(page.getByText('export const first = 2')).toBeVisible()
  await expect(page.getByText('export const second = 2')).toBeVisible()
  await filesCard.getByRole('button', { name: 'Allow once', exact: true }).click()
  await expect(messages.getByText('Files updated', { exact: true })).toBeVisible()

  // 3. Request without details says so and still shows the explanation as such.
  await composer.fill('PERMISSION_NO_DETAILS')
  await composer.press('Enter')
  const emptyCard = messages.locator('details[open]', { hasText: 'Details are not available' })
  await expect(emptyCard).toBeVisible()
  await expect(emptyCard.getByText("Agent's explanation", { exact: true })).toBeVisible()
  await expect(emptyCard.getByText('Check system health', { exact: true })).toBeVisible()
  await emptyCard.getByRole('button', { name: 'Deny', exact: true }).click()
  await expect(messages.getByText('Health check handled', { exact: true })).toBeVisible()
})
