import { planningConversation } from '../tests/support/planningConversation'
import type { ConversationModelTarget } from '../src/shared/modelTargets'
import { implementationPlanSections } from '../src/shared/workItems/implementationPlan'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { PERSISTENCE_SCHEMA_VERSION } from '../src/main/persistence/schemas'
import { createWorkItemTimelineEntry } from '../src/shared/workItems/workItemTimeline'
import { restoreProjectConversation } from './support/restoreProjectConversation'
import type {
  Conversation,
  ConversationRecord,
  ConversationMessage,
  ConversationTurnRecord
} from '../src/shared/conversations'
import { app, closeApp, launchApp, page, test, userData } from './support/app'
import { createRepository } from './support/repository'
import {
  createAndOpenProject,
  createProject,
  createWorkItem,
  openIdeas,
  openProjectSection
} from './support/steps'

async function expectTabIcon(name: string): Promise<void> {
  const tab = page.getByRole('tab', { name, exact: true })
  await expect(tab.locator('svg')).toHaveCount(1)
}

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
    await openIdeas()
    await page.getByRole('textbox', { name: 'Idea title', exact: true }).fill('Citation check')
    await page.getByRole('textbox', { name: 'Objective', exact: true }).fill('Verify source links')
    await page.getByRole('button', { name: 'Create Idea', exact: true }).click()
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
    await firstSource.hover()
    await expect(page.getByRole('tooltip')).toHaveText(
      'First source with a very long title that should be truncated in the citation pill'
    )
    await page.mouse.move(0, 0)
    await firstSource.focus()
    await expect(firstSource).toBeFocused()
    await expect(page.getByRole('tooltip')).toHaveText(
      'First source with a very long title that should be truncated in the citation pill'
    )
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

test('chat composer stays at the panel bottom while messages scroll and the terminal opens', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await restoreProjectConversation(page)
  const main = page.getByRole('main')
  const composer = page.getByRole('region', { name: 'Message composer', exact: true })
  const messages = page.getByRole('region', { name: 'Conversation messages', exact: true })
  const expectAtBottom = async (): Promise<void> => {
    const mainBox = (await main.boundingBox())!
    const composerBox = (await composer.boundingBox())!
    expect(Math.abs(mainBox.y + mainBox.height - composerBox.y - composerBox.height)).toBeLessThan(
      2
    )
    await expect(page.getByRole('combobox', { name: 'Model Target' })).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeInViewport({
      ratio: 1
    })
  }
  await expectAtBottom()
  const input = page.getByRole('textbox', { name: 'Message', exact: true })
  await input.fill('A long conversation line.\n'.repeat(80))
  await expectAtBottom()
  await input.press('Enter')
  await expect(page.getByText('Retained response')).toBeVisible({ timeout: 15_000 })
  expect(await messages.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
    true
  )
  await messages.evaluate((element) => {
    element.scrollTop = element.scrollHeight
  })
  await expectAtBottom()
  await messages.evaluate((element) => {
    element.scrollTop = 0
  })
  await expectAtBottom()
  await page.getByRole('button', { name: 'Show terminal panel (Ctrl+`)' }).click()
  await expectAtBottom()
  const composerBox = (await composer.boundingBox())!
  const terminalBox = (await page.getByRole('region', { name: 'Terminal panel' }).boundingBox())!
  expect(composerBox.y + composerBox.height).toBeLessThan(terminalBox.y)
  const savedOffset = 160
  await messages.evaluate((element, offset) => {
    element.scrollTop = offset
  }, savedOffset)
  await expect(page.getByRole('button', { name: 'Scroll to latest message' })).toBeVisible()
  await expect.poll(() => messages.evaluate((element) => element.scrollTop)).toBe(savedOffset)
  await app!.close()
  await launchApp()
  await expect(page.getByText('Retained response')).toBeVisible()
  // Chromium can round the restored offset by one CSS pixel after layout.
  await expect
    .poll(() =>
      page
        .getByRole('region', { name: 'Conversation messages', exact: true })
        .evaluate((element, offset) => Math.abs(element.scrollTop - offset), savedOffset)
    )
    .toBeLessThanOrEqual(1)
})

test('a long conversation keeps its reading position across a restart', async () => {
  await closeApp()
  const projectId = randomUUID()
  const now = new Date().toISOString()
  const persistence = join(userData, 'persistence')
  await mkdir(persistence, { recursive: true })
  await writeFile(
    join(persistence, 'app-state.json'),
    JSON.stringify({
      schemaVersion: PERSISTENCE_SCHEMA_VERSION,
      ideas: [],
      projects: [
        {
          id: projectId,
          name: 'Long project',
          description: '',
          color: 'var(--color-foreground)',
          repositoryLocation: process.cwd()
        }
      ],
      workItems: [],
      conversations: [
        {
          id: randomUUID(),
          projectId,
          title: 'Long history',
          titleIsCustom: false,
          turns: Array.from({ length: 10 }, (_, index) => {
            const id = randomUUID()
            return {
              id,
              messages: [
                { id: randomUUID(), role: 'user', content: `Question ${index}`, createdAt: now },
                {
                  id: randomUUID(),
                  role: 'assistant',
                  content: `Answer ${index}\n\n`.repeat(60),
                  createdAt: now
                }
              ],
              activities: [],
              attachmentNames: [],
              attachmentMimeTypes: [],
              status: 'completed',
              error: null,
              createdAt: now,
              updatedAt: now
            }
          }),
          selectedTurnId: null,
          status: 'completed',
          error: null,
          createdAt: now,
          updatedAt: now,
          provider: { threadId: 'thread', turnId: 'turn' }
        }
      ]
    })
  )
  await launchApp()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'Long project', exact: true })
    .click()
  await restoreProjectConversation(page)
  await page.getByRole('button', { name: 'Recent conversations' }).click()
  await page.locator('[data-sidebar-row]').filter({ hasText: 'Long history' }).click()
  const messages = (): Locator =>
    page.getByRole('region', { name: 'Conversation messages', exact: true })
  const top = (): Promise<number> => messages().evaluate((element) => element.scrollTop)
  await expect(messages().locator('.measured-turns')).toBeAttached()
  const offset = await messages().evaluate(
    (element) => (element.scrollTop = Math.round(element.scrollHeight * 0.7))
  )
  expect(offset).toBeGreaterThan(5000)
  await expect(page.getByRole('button', { name: 'Scroll to latest message' })).toBeVisible()
  await expect.poll(top).toBe(offset)
  await app!.close()
  await launchApp()
  await expect(messages().locator('.measured-turns')).toBeAttached()
  await expect.poll(async () => Math.abs((await top()) - offset)).toBeLessThanOrEqual(1)
})

test('pasted Markdown is in the composer before the next key press', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await restoreProjectConversation(page)
  const composer = page.getByRole('textbox', { name: 'Message', exact: true })
  await composer.click()
  const paste = (): Promise<string> =>
    composer.evaluate((element) => {
      const clipboardData = new DataTransfer()
      clipboardData.setData('text/plain', '# Plan\n\n- step')
      element.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })
      )
      return element.innerHTML
    })
  // A paste before the converter has loaded stays plain text, but is never delayed.
  expect(await paste()).toContain('step')
  await expect.poll(paste).toMatch(/<h1>Plan<\/h1>.*<li>/s)
})

test('file drag overlays only the composer input without shifting controls or reaching the editor', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await restoreProjectConversation(page)
  const composer = page.getByRole('region', { name: 'Message composer', exact: true })
  const input = page.getByRole('textbox', { name: 'Message', exact: true })
  const model = page.getByRole('combobox', { name: 'Model Target' })
  const worktree = page.getByRole('combobox', { name: 'Worktree' })
  await expect(worktree).not.toHaveValue('')
  await input.fill('Keep this draft in place.')
  await input.evaluate((element) => {
    element.setAttribute('data-file-drag-events', '0')
    for (const type of ['dragover', 'drop'])
      element.addEventListener(type, () => {
        element.setAttribute(
          'data-file-drag-events',
          String(Number(element.getAttribute('data-file-drag-events')) + 1)
        )
      })
  })
  const boxes = await Promise.all(
    [composer, input, model, worktree].map((element) => element.boundingBox())
  )
  const transfer = await page.evaluateHandle(() => {
    const data = new DataTransfer()
    data.items.add(new File(['A dropped note'], 'drag-note.txt', { type: 'text/plain' }))
    return data
  })
  await input.dispatchEvent('dragenter', { dataTransfer: transfer })
  await input.dispatchEvent('dragover', { dataTransfer: transfer })
  await expect(page.getByText('Drop to attach', { exact: true })).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Drop to attach' })).toHaveText(
    'Drop to attach'
  )
  const overlayBox = await page
    .getByRole('status')
    .filter({ hasText: 'Drop to attach' })
    .boundingBox()
  const modelBox = await model.boundingBox()
  const worktreeBox = await worktree.boundingBox()
  if (!overlayBox || !modelBox || !worktreeBox) throw new Error('Missing composer bounds')
  expect(overlayBox.y + overlayBox.height).toBeLessThanOrEqual(modelBox.y)
  expect(overlayBox.y + overlayBox.height).toBeLessThanOrEqual(worktreeBox.y)
  await expect(input).toHaveCSS('pointer-events', 'none')
  expect(
    await Promise.all([composer, input, model, worktree].map((element) => element.boundingBox()))
  ).toEqual(boxes)
  await expect(input).toHaveText('Keep this draft in place.')
  await expect(input).toHaveAttribute('data-file-drag-events', '0')
  await model.dispatchEvent('dragenter', { dataTransfer: transfer })
  await input.dispatchEvent('dragleave', { dataTransfer: transfer })
  await expect(page.getByText('Drop to attach', { exact: true })).toBeVisible()
  await model.dispatchEvent('dragleave', { dataTransfer: transfer })
  await expect(page.getByText('Drop to attach', { exact: true })).toHaveCount(0)
  await expect(input).toHaveCSS('pointer-events', 'auto')
  await worktree.dispatchEvent('dragenter', { dataTransfer: transfer })
  await worktree.dispatchEvent('drop', { dataTransfer: transfer })
  await expect(page.getByText('Drop to attach', { exact: true })).toHaveCount(0)
  await expect(page.getByText('drag-note.txt', { exact: true })).toBeVisible()
  await expect(page.getByText('Ready to send', { exact: true })).toBeVisible()
  await expect(input).toHaveText('Keep this draft in place.')
  await transfer.dispose()
})

test('model changes retain attachments and enforce capabilities in the UI and backend', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await restoreProjectConversation(page)
  await page.locator('input[type="file"]').setInputFiles({
    name: 'diagram.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',
      'base64'
    )
  })
  await expect(page.getByText('Ready to send', { exact: true })).toBeVisible()
  const send = page.getByRole('button', { name: 'Send', exact: true })
  await expect(send).toBeEnabled()
  const picker = page.getByRole('combobox', { name: 'Model Target' })
  await picker.click()
  await page.getByRole('option', { name: /Text Only/ }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'does not support images' })).toBeVisible()
  await expect(send).toBeDisabled()
  await expect(page.getByText('diagram.png', { exact: true })).toBeVisible()
  const rejected = await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    const project = state.ok ? state.projects[0] : undefined
    if (!project) throw new Error('Missing test project')
    return window.api.conversations.request({
      action: 'send',
      projectId: project.id,
      target: { providerId: 'codex', modelId: 'text-model', effort: null },
      prompt: 'Inspect image',
      attachments: [{ name: 'diagram.png', mimeType: 'image/png', data: 'YQ==' }]
    })
  })
  expect(rejected).toMatchObject({
    ok: false,
    error: expect.stringContaining('does not support images')
  })
  await picker.click()
  await page.getByRole('option', { name: /Fake Model/ }).click()
  await expect(page.getByText('Ready to send', { exact: true })).toBeVisible()
  await expect(page.getByText('diagram.png', { exact: true })).toBeVisible()
  await expect(send).toBeEnabled()
})

test('providers without image or filesystem capabilities disable attachments and reject file drops', async () => {
  // Every current provider can read files, so this one is described to the renderer by hand.
  const state = await page.evaluate(() => window.api.providers.request({ action: 'state' }))
  const model = {
    id: 'no-files',
    name: 'No Attachments',
    efforts: null,
    defaultEffort: null,
    thinking: null,
    capabilities: {
      images: false,
      fileReferences: false,
      maxContextTokens: null,
      configuredContextTokens: null
    }
  }
  const statuses = state.statuses.map((status) =>
    status.id === 'opencode'
      ? { ...status, health: 'healthy', available: true, models: [model] }
      : status
  )
  await app!.evaluate(
    ({ ipcMain }, reply) => {
      ipcMain.removeHandler('providers:request')
      ipcMain.handle('providers:request', () => reply)
    },
    { ok: true, statuses }
  )
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await restoreProjectConversation(page)
  await page.getByRole('combobox', { name: 'Model Target' }).click()
  await page.getByRole('option', { name: /No Attachments/ }).click()
  await expect(page.getByRole('button', { name: 'Attach files' })).toBeDisabled()
  const transfer = await page.evaluateHandle(() => {
    const data = new DataTransfer()
    data.items.add(new File(['Test file'], 'note.txt', { type: 'text/plain' }))
    return data
  })
  const input = page.getByRole('textbox', { name: 'Message', exact: true })
  await input.dispatchEvent('dragenter', { dataTransfer: transfer })
  await expect(page.getByText('Attachments unavailable for this model')).toBeVisible()
  await input.dispatchEvent('drop', { dataTransfer: transfer })
  await expect(page.getByRole('alert')).toContainText('filesystem tools')
  await transfer.dispose()
})

test('app attachment limits apply without provider limits and accepted files survive restart', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await restoreProjectConversation(page)
  await page.locator('input[type="file"]').setInputFiles(
    Array.from({ length: 9 }, (_, index) => ({
      name: `note-${index}.txt`,
      mimeType: 'text/plain',
      buffer: Buffer.from('A note')
    }))
  )
  await expect(page.getByText('Attach at most 8 files.', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove note-0.txt' })).toHaveCount(0)
  const rejected = await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error('Missing project')
    return window.api.conversations.request({
      action: 'send',
      projectId: state.projects[0].id,
      prompt: 'Inspect files',
      attachments: Array.from({ length: 9 }, (_, index) => ({
        name: `note-${index}.txt`,
        mimeType: 'text/plain',
        data: 'YQ=='
      }))
    })
  })
  expect(rejected).toMatchObject({
    ok: false,
    error: expect.stringContaining('Invalid Conversation request.')
  })
  await page.locator('input[type="file"]').setInputFiles(
    Array.from({ length: 8 }, (_, index) => ({
      name: `note-${index}.txt`,
      mimeType: 'text/plain',
      buffer: Buffer.from('A note')
    }))
  )
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled()
  await expect(page.getByText('Ready to send', { exact: true })).toHaveCount(8)
  const grid = page.locator('[data-attachment-grid]')
  const originalWidth = await grid.evaluate((element) => {
    const container = element.parentElement!
    const previous = container.style.width
    container.style.width = '1040px'
    return previous
  })
  await expect
    .poll(() =>
      grid.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ').length)
    )
    .toBe(4)
  const cardRows = await grid
    .locator(':scope > *')
    .evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().top))
  expect(new Set(cardRows).size).toBe(2)
  await grid.evaluate((element) => {
    element.parentElement!.style.width = '680px'
  })
  await expect
    .poll(() =>
      grid.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ').length)
    )
    .toBe(2)
  await grid.evaluate((element, width) => {
    element.parentElement!.style.width = width
  }, originalWidth)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByText('Retained response')).toBeVisible({ timeout: 15000 })
  await expect(page.getByRole('button', { name: 'Remove note-0.txt' })).toHaveCount(0)
  await app!.close()
  await launchApp()
  const restored = await page.evaluate(async () => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error('Missing project')
    const listed = await window.api.conversations.request({
      action: 'list',
      projectId: state.projects[0].id
    })
    if (!listed.ok) throw new Error(listed.error)
    const detail = await window.api.conversations.request({
      action: 'read',
      conversationId: listed.conversations[0].id
    })
    if (!detail.ok) throw new Error(detail.error)
    const conversation = detail.conversation
    if (!conversation) throw new Error('Missing conversation')
    return window.api.conversations.request({
      action: 'readAttachment',
      conversationId: conversation.id,
      turnId: conversation.turns[0].id,
      index: 7
    })
  })
  expect(restored).toMatchObject({
    ok: true,
    attachment: { name: 'note-7.txt', data: Buffer.from('A note').toString('base64') }
  })
})

test('slash skills stay visible while typing a hyphenated name', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  await restoreProjectConversation(page)
  const composer = page.getByRole('textbox', { name: 'Message', exact: true })
  await composer.focus()
  const option = page.getByRole('option', { name: /\$ask-matt/ })
  for (const character of '/ask-matt') {
    await composer.pressSequentially(character)
    await expect(option).toBeVisible()
    await expect(option).toBeInViewport({ ratio: 1 })
    await expect(composer).toBeFocused()
  }
  await composer.press('Enter')
  await expect(composer.locator('[data-skill="ask-matt"]')).toHaveText('$ask-matt · repo')
})

test('model provider collapse preferences survive an application restart', async () => {
  await createProject()
  const openModels = async (): Promise<void> => {
    await page
      .getByRole('region', { name: 'Projects', exact: true })
      .getByRole('button', { name: 'E2E project', exact: true })
      .click()
    await restoreProjectConversation(page)
    await page.getByRole('combobox', { name: 'Model Target' }).click()
  }
  await openModels()
  const header = (): ReturnType<Page['getByRole']> =>
    page.getByRole('button', { name: 'Codex', exact: true })
  await expect(header()).toHaveAttribute('aria-expanded', 'true')
  await header().click()
  await expect(header()).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('option', { name: /Fake Model/ })).toHaveCount(0)
  await page.getByRole('textbox', { name: 'Search models' }).press('Escape')
  await page.getByRole('combobox', { name: 'Model Target' }).click()
  await expect(header()).toHaveAttribute('aria-expanded', 'false')
  await app!.close()
  await launchApp()
  await openModels()
  await expect(header()).toHaveAttribute('aria-expanded', 'false')
  await header().focus()
  await page.keyboard.press('Enter')
  await expect(header()).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('option', { name: /Fake Model/ })).toBeVisible()
  await app!.close()
  await launchApp()
  await openModels()
  await expect(header()).toHaveAttribute('aria-expanded', 'true')
})

test('Conversation renders safe GFM, activity, and a visible attachment preview', async () => {
  await closeApp()
  const projectId = randomUUID()
  const conversationId = randomUUID()
  const turnId = randomUUID()
  const now = new Date().toISOString()
  const persistence = join(userData, 'persistence')
  await mkdir(persistence, { recursive: true })
  const attachmentDirectory = join(userData, 'attachments', conversationId, turnId)
  await mkdir(attachmentDirectory, { recursive: true })
  await writeFile(join(attachmentDirectory, '0'), 'name,note\nAda,hello')
  await writeFile(
    join(persistence, 'app-state.json'),
    JSON.stringify({
      schemaVersion: PERSISTENCE_SCHEMA_VERSION,
      ideas: [],
      projects: [
        {
          id: projectId,
          name: 'Markdown project',
          description: '',
          color: 'var(--color-foreground)',
          repositoryLocation: process.cwd()
        }
      ],
      workItems: [],
      conversations: [
        {
          id: conversationId,
          projectId,
          title: 'Safe output',
          titleIsCustom: false,
          turns: [
            {
              id: turnId,
              messages: [
                { id: randomUUID(), role: 'user', content: 'Show Markdown', createdAt: now },
                {
                  id: randomUUID(),
                  role: 'assistant',
                  content:
                    '# Level one\n\n## Level two\n\n### Level three\n\n#### Level four\n\n##### Level five\n\n###### Level six\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n- [x] done\n\n[safe](https://example.com) [unsafe](javascript:alert(1)) [path](src/main.ts)\n\nInline <strong>HTML inline content</strong>\n\n<div onclick="alert(1)">HTML block content</div>\n\n<p><custom-tag>HTML custom tag content</custom-tag></p>\n\n<p><a href="javascript:alert(2)">HTML unsafe link</a></p>\n\n<script>alert(1)</script>' +
                    '\n\nMore conversation content.\n\n'.repeat(80),
                  createdAt: now
                }
              ],
              activities: [
                {
                  id: randomUUID(),
                  providerItemId: 'command',
                  type: 'command',
                  status: 'completed',
                  title: 'pnpm test',
                  detail: 'passing',
                  createdAt: now,
                  updatedAt: now
                }
              ],
              attachmentNames: ['notes.csv'],
              attachmentMimeTypes: ['text/csv'],
              status: 'completed',
              error: null,
              createdAt: now,
              updatedAt: now
            }
          ],
          selectedTurnId: turnId,
          status: 'completed',
          error: null,
          createdAt: now,
          updatedAt: now,
          provider: { threadId: 'thread', turnId: 'turn' }
        }
      ]
    })
  )
  await launchApp()
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1400, 1200))

  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'Markdown project', exact: true })
    .click()
  await restoreProjectConversation(page)
  await page.getByRole('button', { name: 'Recent conversations' }).click()
  await page.locator('[data-sidebar-row]').filter({ hasText: 'Safe output' }).click()
  await expect(page.getByRole('heading', { name: 'Safe output' })).toBeVisible()
  const messages = page.getByRole('region', { name: 'Conversation messages' })
  await expect
    .poll(() => messages.evaluate((node) => node.scrollHeight - node.clientHeight))
    .toBeGreaterThan(0)
  await expect
    .poll(() => messages.evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop))
    .toBeLessThan(5)
  await messages
    .locator('summary')
    .filter({ hasText: 'Worked for' })
    .evaluate((node) => {
      ;(node.parentElement as HTMLDetailsElement).open = true
    })
  await expect
    .poll(() => messages.evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop))
    .toBeLessThan(5)
  await messages
    .locator('summary')
    .filter({ hasText: 'Worked for' })
    .evaluate((node) => {
      ;(node.parentElement as HTMLDetailsElement).open = false
    })
  await messages.hover()
  await page.mouse.wheel(0, -10000)
  await expect(page.getByRole('button', { name: 'Scroll to latest message' })).toBeVisible()
  await page.getByRole('button', { name: 'Scroll to latest message' }).click()
  await expect
    .poll(() => messages.evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop))
    .toBeLessThan(5)
  const headings = messages.locator('.assistant-markdown :is(h1, h2, h3, h4, h5, h6)')
  await expect(headings).toHaveText([
    'Level one',
    'Level two',
    'Level three',
    'Level four',
    'Level five',
    'Level six'
  ])
  const sizes = await headings.evaluateAll((elements) =>
    elements.map((element) => parseFloat(getComputedStyle(element).fontSize))
  )
  expect(sizes.every((size, index) => index === 0 || size < sizes[index - 1])).toBe(true)
  await expect(page.getByRole('table')).toBeVisible()
  await expect(page.getByRole('checkbox')).toBeChecked()
  await expect(page.getByRole('link', { name: 'safe' })).toHaveAttribute(
    'href',
    'https://example.com'
  )
  await expect(page.locator('.assistant-markdown a')).toHaveCount(1)
  await expect(page.getByText(/unsafe path/)).toBeVisible()
  await expect(page.locator('.assistant-markdown script')).toHaveCount(0)
  await expect(messages.getByText('HTML block content', { exact: true })).toBeVisible()
  await expect(messages.locator('strong')).toHaveText('HTML inline content')
  await expect(messages.getByText('Inline HTML inline content', { exact: true })).toBeVisible()
  await expect(messages.getByText('HTML custom tag content', { exact: true })).toBeVisible()
  await expect(messages.getByText('HTML unsafe link', { exact: true })).toBeVisible()
  await expect(messages.locator('[onclick]')).toHaveCount(0)
  await expect(page.getByText('alert(1)')).toHaveCount(0)
  await page.getByRole('heading', { name: 'Level one', exact: true }).scrollIntoViewIfNeeded()
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'markdown-headings-html.png')
  })

  await expect(page.getByText('passing')).not.toBeVisible()
  await page.locator('summary').filter({ hasText: 'Worked for' }).click()
  await expect(page.getByText('pnpm test')).toBeVisible()
  await expect(page.getByText('passing')).not.toBeVisible()
  const conversationWidth = await page
    .getByRole('main')
    .locator(':scope > div')
    .first()
    .evaluate((element) => element.clientWidth)
  await page.getByRole('button', { name: 'notes.csv' }).click()
  const supportingPanel = page.getByRole('complementary', { name: 'Supporting panel' })
  await expect(supportingPanel).toContainText('notes.csv')
  await expect(supportingPanel.getByRole('cell', { name: 'Ada' })).toBeVisible()
  await expect(
    supportingPanel.getByRole('tab', { name: 'notes.csv', exact: true })
  ).toHaveAttribute('aria-selected', 'true')
  await supportingPanel.getByRole('button', { name: 'Close preview' }).click()
  await supportingPanel.getByRole('tab', { name: 'Files', exact: true }).click()
  await supportingPanel.getByRole('button', { name: 'notes.csv', exact: true }).click()
  await expect(supportingPanel.getByRole('cell', { name: 'Ada' })).toBeVisible()
  await supportingPanel.getByRole('tab', { name: 'Changes', exact: true }).click()
  await supportingPanel.getByText('Changes by turn', { exact: true }).click()
  await expect(supportingPanel.getByText('No recorded changes yet.', { exact: true })).toBeVisible()
  await supportingPanel.getByRole('tab', { name: 'Task context', exact: true }).click()
  await expect(supportingPanel).toContainText('Markdown project')
  await expect(
    supportingPanel.getByRole('button', { name: 'Open Work Item', exact: true })
  ).toHaveCount(0)
  expect(
    await page
      .getByRole('main')
      .locator(':scope > div')
      .first()
      .evaluate((element) => element.clientWidth)
  ).toBe(conversationWidth)
  await page
    .getByRole('complementary', { name: 'Main navigation' })
    .getByRole('button', { name: 'Markdown project', exact: true })
    .last()
    .click()
  await expect(supportingPanel.getByRole('tab', { name: 'Files', exact: true })).toHaveCount(0)
  await expect(supportingPanel.getByRole('tab', { name: 'Turn 1 diff', exact: true })).toHaveCount(
    0
  )
})

const planTarget = { providerId: 'codex', modelId: 'fake-model', effort: 'low' } as const
const planContent = implementationPlanSections
  .map(
    (heading) =>
      `## ${heading}\n\n${heading === 'Implementation steps' ? '1. Implement and verify the scoped change.\n'.repeat(40) : `Concrete ${heading} details.`}`
  )
  .join('\n\n')

/** Opens the planning Conversation of a Work Item, saved with this estimate and these Turns. */
async function restorePlanning(
  turns: Array<Pick<ConversationTurnRecord, 'status' | 'error' | 'implementationPlan'>>
): Promise<string> {
  const repository = await createRepository()
  await createWorkItem('Planning sidebar', repository)
  await expectTabIcon('E2E project')
  await expectTabIcon('Planning sidebar')
  await page.getByRole('switch', { name: 'Assistance mode' }).check()
  await expect
    .poll(async () => {
      const state = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
      return state.ok && state.workItems[0].assistanceMode
    })
    .toBe(true)
  await closeApp()
  const path = join(userData, 'persistence', 'app-state.json')
  const document = JSON.parse(await readFile(path, 'utf8'))
  const [workItem] = document.workItems
  const conversation = planningConversation(workItem)
  document.conversations = [conversation]
  const requestedAt = new Date(Date.now() - 2000).toISOString()
  const now = new Date().toISOString()
  const message = (role: ConversationMessage['role'], content: string): ConversationMessage => ({
    id: randomUUID(),
    role,
    content,
    createdAt: now
  })
  workItem.timeline.push(
    createWorkItemTimelineEntry(
      {
        type: 'planning_requested',
        description: 'Planning requested.',
        payload: { estimateTarget: planTarget, planningTarget: planTarget }
      },
      requestedAt
    ),
    createWorkItemTimelineEntry({
      type: 'planning_started',
      description: 'Planning started.',
      payload: {
        difficulty: 'easy',
        rationale: 'Scoped repository change.',
        modelCategory: 'balanced',
        reasoningEffort: 'low',
        uncertainty: 'low',
        missingContext: 'Ask about layout.',
        executionLimits: { wallClockMinutes: 30 }
      }
    }),
    createWorkItemTimelineEntry({
      type: 'implementation_plan_accepted',
      description: 'Previous plan accepted.',
      payload: {
        content: `${planContent}\nPrevious version.`,
        proposalId: randomUUID(),
        version: 1
      }
    })
  )
  conversation.turns = turns.map((turn) => ({
    id: randomUUID(),
    messages: [
      message('user', 'Refine this plan.'),
      ...(turn.implementationPlan ? [message('assistant', 'Implementation plan created.')] : [])
    ],
    activities: [],
    promptOrigin: 'user',
    attachmentNames: [],
    attachmentMimeTypes: [],
    createdAt: now,
    updatedAt: now,
    runId: null,
    ...turn
  }))
  const latest = conversation.turns.at(-1)
  conversation.selectedTurnId = latest?.id ?? null
  conversation.status = latest?.status ?? 'idle'
  conversation.target = planTarget
  document.projects[0].checks = [
    {
      id: randomUUID(),
      name: 'Review output',
      script: `node -e "console.log('review-check-output')"`
    },
    {
      id: randomUUID(),
      name: 'Review failure',
      script: `node -e "console.error('review-check-error'); process.exit(1)"`
    }
  ]
  await writeFile(path, JSON.stringify(document))
  await launchApp()
  await page.getByRole('button', { name: 'Recent conversations', exact: true }).click()
  await page.locator('[data-sidebar-row]').filter({ hasText: 'Planning sidebar' }).click()
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible()
  await expectTabIcon('Planning sidebar')
  return conversation.id
}

const proposedTurn = {
  status: 'completed',
  error: null,
  implementationPlan: planContent
} as const

const planActions = (): Locator =>
  page.getByRole('group', { name: 'Implementation plan actions', exact: true })
const implementationTab = (): Locator =>
  page.getByRole('tab', { name: 'Planning sidebar - Implementation', exact: true })

async function sendPlanResponse(conversationId: string, content: string): Promise<void> {
  const sent = await page.evaluate(
    (request) => window.api.conversations.request({ action: 'send', ...request }),
    { conversationId, prompt: `PLAN_RESPONSE:${content}` }
  )
  expect(sent.ok).toBe(true)
}

async function readConversation(
  purpose: ConversationRecord['purpose']
): Promise<Conversation | undefined> {
  return page.evaluate(async (purpose) => {
    const state = await window.api.projects.request({ action: 'state' })
    if (!state.ok) throw new Error(state.error)
    const reply = await window.api.conversations.request({
      action: 'list',
      projectId: state.projects[0].id
    })
    if (!reply.ok) throw new Error(reply.error)
    const summary = reply.conversations.find((conversation) => conversation.purpose === purpose)
    if (!summary) return undefined
    const detail = await window.api.conversations.request({
      action: 'read',
      conversationId: summary.id
    })
    if (!detail.ok) throw new Error(detail.error)
    return detail.conversation ?? undefined
  }, purpose)
}

test('planning proposals, estimate details and saved versions share the conversation sidebar', async () => {
  test.setTimeout(45_000)
  const conversationId = await restorePlanning([
    proposedTurn,
    {
      status: 'interrupted',
      error: 'Conversation Turn interrupted by application restart.'
    }
  ])
  const retry = page.getByRole('button', { name: 'Retry planning', exact: true })
  await expect(retry).toBeEnabled()
  await retry.click()
  await expect(retry).toHaveCount(0)
  await expect(page.getByText('Retained response', { exact: true })).toBeVisible()
  const estimateWidget = page.getByRole('region', { name: 'Difficulty estimate', exact: true })
  const messageViewport = page.getByRole('region', { name: 'Conversation messages', exact: true })
  const main = page.getByRole('main')
  const messagesHeight = await messageViewport.evaluate((element) => element.clientHeight)
  const mainHeight = await main.evaluate((element) => element.clientHeight)
  expect(messagesHeight).toBeGreaterThan(mainHeight * 0.4)
  await expect(estimateWidget.getByText('Difficulty', { exact: true })).toBeVisible()
  await expect(estimateWidget.getByText('Scoped repository change.', { exact: true })).toBeHidden()
  await estimateWidget.locator('summary').click()
  await expect(estimateWidget.getByText('Scoped repository change.', { exact: true })).toBeVisible()
  await expect(planActions().getByRole('button')).toHaveCount(2)
  await expect(
    page.getByRole('main').getByRole('heading', { name: 'Scope', exact: true })
  ).toHaveCount(0)
  await page.getByRole('button', { name: 'Open implementation plan', exact: true }).click()
  const supporting = page.getByRole('complementary', { name: 'Supporting panel', exact: true })
  const viewer = supporting.getByLabel('Implementation plan viewer', { exact: true })
  await expect(viewer.getByText('Proposal', { exact: true })).toBeVisible()
  await sendPlanResponse(conversationId, `${planContent}\n\nRegenerated implementation details.`)
  await expect(
    viewer.getByText('Regenerated implementation details.', { exact: true })
  ).toBeVisible()
  const listSpacing = await viewer.locator('ol').evaluate((list) => {
    const style = getComputedStyle(list)
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')!
    context.font = style.font
    return {
      padding: parseFloat(style.paddingInlineStart),
      markerWidth: context.measureText(`${list.children.length}. `).width
    }
  })
  expect(listSpacing.padding).toBeGreaterThanOrEqual(listSpacing.markerWidth)
  const accept = viewer.getByRole('button', { name: 'Accept implementation plan', exact: true })
  await expect(accept).toBeInViewport()
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'planning-proposal.png')
  })
  await accept.click()
  const implementationModal = page.getByRole('dialog', {
    name: 'Start implementation',
    exact: true
  })
  await expect(implementationModal).toBeVisible()
  await implementationModal.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(viewer.getByText('Proposal', { exact: true })).toBeVisible()
  await accept.click()
  await implementationModal
    .getByRole('button', { name: 'Accept plan and implement', exact: true })
    .click()
  await expect(implementationModal).toHaveCount(0)
  await expect(implementationTab()).toHaveAttribute('aria-selected', 'true')
  await expectTabIcon('Planning sidebar - Implementation')
  await page.getByRole('tab', { name: 'Planning sidebar', exact: true }).click()
  await expect(viewer.getByText('Version 2', { exact: true })).toBeVisible()
  await expect(
    viewer.getByRole('button', { name: 'Accept implementation plan', exact: true })
  ).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Open implementation plan', exact: true })
  ).toHaveCount(0)
  await supporting.getByRole('tab', { name: 'Implementation plans', exact: true }).click()
  const plans = supporting.getByRole('region', { name: 'Implementation plans', exact: true })
  await expect(plans.getByRole('button')).toHaveCount(2)
  await expect(plans.getByRole('button').first()).toContainText('Version 2')
  await expect(plans.getByRole('button').last()).toContainText('Version 1')
  await plans.getByRole('button').last().click()
  await expect(supporting.getByText('Version 1', { exact: true })).toBeVisible()
  const state = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
  expect(state.ok && state.workItems[0].implementationRuns).toHaveLength(1)
  // The app asks before it quits during a Run.
  await expect
    .poll(async () => (await readConversation('implementation'))!.status)
    .toBe('completed')
})

test('an accepted plan is implemented, reviewed with its checks and corrected in the same Conversations', async () => {
  test.setTimeout(60_000)
  const conversationId = await restorePlanning([proposedTurn])
  const reviewFinished = (turns: number): Promise<void> =>
    expect
      .poll(async () => {
        const review = await readConversation('review')
        return review?.status === 'completed' && review.turns.length
      })
      .toBe(turns)
  await planActions()
    .getByRole('button', { name: 'Accept implementation plan', exact: true })
    .click()
  await page
    .getByRole('dialog', { name: 'Start implementation', exact: true })
    .getByRole('button', { name: 'Accept plan and implement', exact: true })
    .click()
  await expect(implementationTab()).toHaveAttribute('aria-selected', 'true')
  await expect(
    page.getByRole('button', { name: 'Accept implementation', exact: true })
  ).toBeVisible()
  const viewChanges = page.getByRole('button', { name: 'View all changes', exact: true })
  await expect(viewChanges).toBeEnabled()
  const counts = (): Promise<{ status: number; diff: number; providers: number }> =>
    page.evaluate(async () => {
      const reply = await window.api.performance.request({ action: 'snapshot' })
      if (!reply.ok) throw new Error(reply.error)
      const { counters } = reply.snapshot.main
      return {
        status: counters['ipc.request.conversations:request.implementationStatus'] ?? 0,
        diff: counters['ipc.request.conversations:request.implementationChanges'] ?? 0,
        providers: counters['ipc.request.providers:request.state'] ?? 0
      }
    })
  await page.getByRole('tab', { name: 'Planning sidebar', exact: true }).click()
  await expect(viewChanges).toBeHidden()
  const hidden = await counts()
  expect(hidden.status).toBeGreaterThan(0)
  expect(hidden.diff).toBe(0)
  await page.waitForTimeout(3300)
  expect(await counts()).toEqual(hidden)
  await implementationTab().click()
  await expect.poll(async () => (await counts()).status).toBeGreaterThan(hidden.status)
  expect((await counts()).diff).toBe(0)
  await viewChanges.click()
  await expect.poll(async () => (await counts()).diff).toBe(1)
  await expect(page.getByRole('tab', { name: 'Worktree changes', exact: true })).toBeVisible()
  const permissions = page.getByRole('combobox', { name: 'Permission level', exact: true })
  await permissions.click()
  await expect(page.getByRole('option', { name: 'Restricted', exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Accept implementation', exact: true }).click()
  const reviewModal = page.getByRole('dialog', { name: 'Start review', exact: true })
  await expect(reviewModal).toBeVisible()
  await reviewModal.getByRole('button', { name: 'Accept and review', exact: true }).click()
  await expect
    .poll(async () => {
      const state = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
      return state.ok && state.workItems[0].implementationRuns.at(-1)?.status
    })
    .toBe('completed')
  await expect(
    page.getByRole('tab', { name: 'Planning sidebar - Review', exact: true })
  ).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('button', { name: 'Automated checks', exact: false })).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Accept and merge locally', exact: true })
  ).toBeEnabled()
  await expect(page.getByRole('combobox', { name: 'Model Target', exact: true })).toBeDisabled()
  await page
    .getByRole('textbox', { name: 'Message', exact: true })
    .fill('Continue the review conversation')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await reviewFinished(2)
  await expect(
    page.getByRole('button', { name: 'Accept and merge locally', exact: true })
  ).toBeEnabled()
  const checksWidget = page.getByRole('button', { name: 'Automated checks', exact: false })
  await expect(checksWidget).toContainText('1 successful')
  await expect(checksWidget).toContainText('1 failed')
  await expect(checksWidget.locator('.mantine-Loader-root')).toHaveCount(0)
  await checksWidget.click()
  await page.getByRole('button', { name: /Review output/ }).click()
  await expect(page.getByText('review-check-output', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /Review failure/ }).click()
  await expect(page.getByText('review-check-error', { exact: true })).toBeVisible()
  await checksWidget.scrollIntoViewIfNeeded()
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'review-conversation.png')
  })
  const updateReview = async (prompt: string, count: number): Promise<void> => {
    await page.getByRole('textbox', { name: 'Message', exact: true }).fill(prompt)
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await reviewFinished(count)
  }
  await updateReview('No implementation changes remain', 3)
  await page.getByRole('button', { name: 'Review options', exact: true }).click()
  await expect(
    page.getByRole('menuitem', { name: 'Generate implementation changes', exact: true })
  ).toHaveCount(0)
  await page.keyboard.press('Escape')
  await updateReview('Reopen the selected finding', 4)
  await page.getByRole('button', { name: 'Review options', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Generate implementation changes', exact: true }).click()
  const changeModal = page.getByRole('dialog', {
    name: 'Post-review implementation changes',
    exact: true
  })
  const changeDraft = changeModal.getByRole('textbox', {
    name: 'Implementation change prompt',
    exact: true
  })
  await expect(changeDraft).toBeEnabled()
  await expect(changeDraft).toHaveValue('Retained response')
  expect((await readConversation('implementation'))!.turns).toHaveLength(1)
  await changeDraft.fill('Post-review selected corrections: address only the selected finding.')
  await page.screenshot({
    path: join(process.cwd(), 'output', 'playwright', 'review-change-prompt.png')
  })
  await changeModal.getByRole('button', { name: 'Send to implementation', exact: true }).click()
  await expect(changeModal).toHaveCount(0)
  await expect(implementationTab()).toHaveAttribute('aria-selected', 'true')
  await expect
    .poll(async () => (await readConversation('implementation'))!.turns.at(-1))
    .toMatchObject({
      status: 'completed',
      prompt: 'Post-review selected corrections: address only the selected finding.'
    })
  expect((await readConversation('implementation'))!.turns).toHaveLength(2)
  await page.getByRole('tab', { name: 'Planning sidebar', exact: true }).click()
  await sendPlanResponse(conversationId, `${planContent}\n\nFollow-up changes.`)
  const followUpAccept = planActions().getByRole('button', {
    name: 'Accept implementation plan',
    exact: true
  })
  await expect(followUpAccept).toBeEnabled()
  await followUpAccept.click()
  await expect(implementationTab()).toHaveAttribute('aria-selected', 'true')
  await expect(implementationTab()).toHaveCount(1)
  await expect(page.getByRole('dialog', { name: 'Start implementation', exact: true })).toHaveCount(
    0
  )
  await expect
    .poll(async () => (await readConversation('implementation'))!.turns.at(-1)?.status)
    .toBe('completed')
})

test('method restart appears when planning is blocked by a changed skill', async () => {
  const repository = join(userData, 'method-repository')
  await mkdir(repository)
  execFileSync('git', ['init', '--initial-branch=main', repository])
  await createWorkItem('Method recovery', repository)
  await page.getByRole('switch', { name: 'Assistance mode' }).check()
  await expect
    .poll(async () => {
      const state = await page.evaluate(() => window.api.projects.request({ action: 'state' }))
      return state.ok && state.workItems[0].assistanceMode
    })
    .toBe(true)
  const path = join(userData, 'persistence', 'app-state.json')
  await closeApp()
  const document = JSON.parse(await readFile(path, 'utf8'))
  document.conversations = [planningConversation(document.workItems[0])]
  await writeFile(path, JSON.stringify(document))
  await launchApp()
  await page.getByRole('button', { name: 'Recent conversations', exact: true }).click()
  await page.locator('[data-sidebar-row]').filter({ hasText: 'Method recovery' }).click()
  await expect(page.getByRole('button', { name: 'Restart with current skills' })).toHaveCount(0)
  await closeApp()
  const target: ConversationModelTarget = {
    providerId: 'codex',
    modelId: 'fake-model',
    effort: 'low'
  }
  document.workItems[0].timeline.push(
    createWorkItemTimelineEntry({
      type: 'planning_requested',
      description: 'Planning requested.',
      payload: { estimateTarget: target, planningTarget: target }
    }),
    createWorkItemTimelineEntry({
      type: 'planning_failed',
      description: 'Planning could not complete.',
      payload: {
        message: 'Selected skill planning changed. Review the method and start a new attempt.',
        methodError: true
      }
    })
  )
  document.conversations[0].target = target
  await writeFile(path, JSON.stringify(document))
  await launchApp()
  await page.getByRole('button', { name: 'Recent conversations', exact: true }).click()
  await page.locator('[data-sidebar-row]').filter({ hasText: 'Method recovery' }).click()
  await expect(page.getByRole('button', { name: 'Restart with current skills' })).toBeVisible()
  await mkdir(join(process.cwd(), 'output', 'playwright'), { recursive: true })
  await page.screenshot({ path: join(process.cwd(), 'output', 'playwright', 'method-restart.png') })
})

test('a failed difficulty estimate can be retried with the same or with other models', async () => {
  await createWorkItem('Estimate recovery', await createRepository())
  await closeApp()
  const path = join(userData, 'persistence', 'app-state.json')
  const document = JSON.parse(await readFile(path, 'utf8'))
  const [workItem] = document.workItems
  workItem.assistanceMode = true
  workItem.timeline.push(
    createWorkItemTimelineEntry({
      type: 'planning_requested',
      description: 'Planning requested.',
      payload: { estimateTarget: planTarget, planningTarget: planTarget }
    }),
    createWorkItemTimelineEntry({
      type: 'planning_failed',
      description: 'Planning could not complete.',
      payload: { message: 'The estimate failed.' }
    })
  )
  document.conversations = [{ ...planningConversation(workItem), target: planTarget }]
  await writeFile(path, JSON.stringify(document))
  await launchApp()
  await page.getByRole('button', { name: 'Recent conversations', exact: true }).click()
  await page.locator('[data-sidebar-row]').filter({ hasText: 'Estimate recovery' }).click()
  const requests = (): Promise<unknown[]> =>
    page.evaluate(async () => {
      const state = await window.api.projects.request({ action: 'state' })
      if (!state.ok) return []
      return state.workItems[0].timeline.flatMap((entry) =>
        entry.type === 'planning_requested' ? [entry.payload] : []
      )
    })
  const sameModels = { estimateTarget: planTarget, planningTarget: planTarget }

  // The fake Codex does not answer estimates, so the retry fails as well.
  await page.getByRole('button', { name: 'Retry difficulty estimate', exact: true }).click()
  await expect.poll(requests).toEqual([sameModels, sameModels])

  await page.getByRole('button', { name: 'Retry with another model', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Start planning', exact: true })
  await modal.getByRole('combobox', { name: 'Model Target', exact: true }).first().click()
  await page.getByRole('option', { name: 'Text Only' }).click()
  await modal.getByRole('combobox', { name: 'Reasoning effort' }).click()
  await page.getByRole('option', { name: 'High', exact: true }).click()
  await modal.getByRole('button', { name: 'Start planning', exact: true }).click()
  await expect(modal).toHaveCount(0)
  await expect.poll(requests).toEqual([
    sameModels,
    sameModels,
    {
      estimateTarget: { providerId: 'codex', modelId: 'text-model', effort: null },
      planningTarget: { ...planTarget, effort: 'high' }
    }
  ])
  // Closing the app during an estimate asks first.
  await expect(
    page.getByRole('button', { name: 'Retry difficulty estimate', exact: true })
  ).toBeVisible()
})

test('switching to an unowned branch and deleting a Conversation ask first', async () => {
  const repository = join(userData, 'repository')
  await mkdir(repository)
  execFileSync('git', ['init', '--initial-branch=main', repository])
  execFileSync('git', ['config', 'user.name', 'E2E'], { cwd: repository })
  execFileSync('git', ['config', 'user.email', 'e2e@example.com'], { cwd: repository })
  execFileSync('git', ['commit', '--allow-empty', '-m', 'Initial commit'], { cwd: repository })
  execFileSync('git', ['branch', 'other'], { cwd: repository })
  // Without this commit the branch would contain all of main and count as owned.
  execFileSync('git', ['commit', '--allow-empty', '-m', 'Only on main'], { cwd: repository })
  const currentBranch = (): string =>
    execFileSync('git', ['branch', '--show-current'], { cwd: repository, encoding: 'utf8' }).trim()
  await createProject(repository)
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .dblclick()
  await restoreProjectConversation(page)

  await page.getByRole('combobox', { name: 'Permission level' }).click()
  await page.getByRole('option', { name: 'Allow all', exact: true }).click()
  await page.getByRole('combobox', { name: 'Branch', exact: true }).click()
  await page.getByRole('option', { name: 'other', exact: true }).click()
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  await message.fill('Work on the other branch')
  const send = page.getByRole('button', { name: 'Send', exact: true })
  await send.click()
  const confirmation = page.getByRole('dialog', { name: 'Switch branch', exact: true })
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(confirmation).toHaveCount(0)
  await expect(message).toHaveText('Work on the other branch')
  expect(currentBranch()).toBe('main')
  await send.click()
  await confirmation.getByRole('button', { name: 'Switch and send', exact: true }).click()
  await expect(message).toHaveText('')
  await expect.poll(currentBranch).toBe('other')
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0)

  await page.getByRole('button', { name: 'Recent conversations', exact: true }).click()
  const manage = page
    .getByRole('region', { name: 'Conversations', exact: true })
    .getByRole('button', { name: /^Manage / })
  await expect(manage).toHaveCount(1)
  const deletion = page.getByRole('dialog', { name: 'Delete Conversation', exact: true })
  await manage.click()
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click()
  await deletion.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(deletion).toHaveCount(0)
  await expect(manage).toHaveCount(1)
  await manage.click()
  await page.getByRole('menuitem', { name: 'Delete', exact: true }).click()
  await deletion.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(manage).toHaveCount(0)
})

const conversationAlerts = (): Locator => page.getByRole('main').getByRole('alert')
const composerAlert = (): Locator => page.locator('.conversation-composer').getByRole('alert')

/** Makes Git fail in the test repository until the returned function repairs it. */
async function breakRepository(): Promise<() => Promise<void>> {
  const head = join(userData, 'repository', '.git', 'HEAD')
  await rename(head, `${head}-moved`)
  return () => rename(`${head}-moved`, head)
}

test('a failed Turn shows its error on the Turn and a failed send shows it below the composer', async () => {
  await createProject(await createRepository())
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .dblclick()
  await restoreProjectConversation(page)
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  const send = page.getByRole('button', { name: 'Send', exact: true })
  await message.fill('Hello')
  await send.click()
  await expect(page.getByText('Retained response', { exact: true })).toBeVisible()
  await expect(page.getByText('The agent is not streaming.', { exact: true })).toBeAttached()

  await message.fill('FAIL_START')
  await send.click()
  await expect(send).toBeEnabled()
  await expect(conversationAlerts()).toHaveCount(1)
  await expect(composerAlert()).toHaveCount(0)
  await expect(message).toHaveText('FAIL_START')

  await message.fill('FAIL_TURN')
  await send.click()
  await expect(conversationAlerts()).toHaveCount(2)
  await expect(composerAlert()).toHaveCount(0)

  const repair = await breakRepository()
  await message.fill('Try again')
  await send.click()
  await expect(composerAlert()).toHaveCount(1)
  await expect(conversationAlerts()).toHaveCount(3)
  await expect(message).toHaveText('Try again')

  await repair()
  await send.click()
  await expect(message).toHaveText('')
  await expect(composerAlert()).toHaveCount(0)
  await expect(conversationAlerts()).toHaveCount(2)
})

test('a first message can be stopped while it starts, and a retry continues the same Conversation', async () => {
  await createAndOpenProject()
  await restoreProjectConversation(page)
  const conversations = (): Promise<number> =>
    page.evaluate(async () => {
      const reply = await window.api.conversations.request({ action: 'list' })
      return reply.ok ? reply.conversations.length : -1
    })
  const before = await conversations()
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  const send = page.getByRole('button', { name: 'Send', exact: true })
  await message.fill('SLOW_START 3000 THEN_FAIL')
  await send.click()
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
  await expect(page.getByText('Starting agent...', { exact: true })).toBeVisible()
  await expect(conversationAlerts()).toHaveCount(1)
  await expect(message).toHaveText('SLOW_START 3000 THEN_FAIL')
  expect(await conversations()).toBe(before + 1)

  await message.fill('Hello')
  await send.click()
  await expect(page.getByText('Retained response', { exact: true })).toBeVisible()
  expect(await conversations()).toBe(before + 1)
})

test('a failed stage action shows its error below the composer', async () => {
  test.setTimeout(45_000)
  const conversationId = await restorePlanning([proposedTurn])
  const accept = planActions().getByRole('button', {
    name: 'Accept implementation plan',
    exact: true
  })
  await accept.click()
  await page
    .getByRole('dialog', { name: 'Start implementation', exact: true })
    .getByRole('button', { name: 'Accept plan and implement', exact: true })
    .click()
  await expect(implementationTab()).toHaveAttribute('aria-selected', 'true')
  await expect
    .poll(async () => (await readConversation('implementation'))!.status)
    .toBe('completed')
  await page.getByRole('tab', { name: 'Planning sidebar', exact: true }).click()
  await sendPlanResponse(conversationId, `${planContent}\n\nFollow-up changes.`)
  await expect(accept).toBeEnabled()
  const repair = await breakRepository()
  await accept.click()
  await expect(composerAlert()).toHaveCount(1)
  await expect(conversationAlerts()).toHaveCount(1)
  await repair()
})

test('a stage button that starts a Turn clears the error below the composer', async () => {
  await restorePlanning([proposedTurn, { status: 'interrupted', error: null }])
  await page.locator('input[type="file"]').setInputFiles(
    Array.from({ length: 9 }, (_, index) => ({
      name: `note-${index}.txt`,
      mimeType: 'text/plain',
      buffer: Buffer.from('note')
    }))
  )
  await expect(composerAlert()).toHaveText('Attach at most 8 files.')
  await expect(conversationAlerts()).toHaveCount(1)

  await page.getByRole('button', { name: 'Retry planning', exact: true }).click()
  await expect(page.getByText('Retained response', { exact: true })).toBeVisible()
  await expect(conversationAlerts()).toHaveCount(0)
})

test('an unavailable provider shows one error until a Turn starts', async () => {
  await createProject()
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .click()
  const { statuses } = await page.evaluate(() => window.api.providers.request({ action: 'state' }))
  await app!.evaluate(({ ipcMain }, statuses) => {
    ipcMain.removeHandler('providers:request')
    ipcMain.handle('providers:request', (_event, request: { action: string }) =>
      request.action === 'refresh'
        ? { ok: false, error: 'Provider unavailable.', statuses }
        : { ok: true, statuses }
    )
  }, statuses)
  await restoreProjectConversation(page)
  await expect(composerAlert()).toHaveText('Provider unavailable.')
  await expect(conversationAlerts()).toHaveCount(1)
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('Hello')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByText('Retained response', { exact: true })).toBeVisible()
  await expect(conversationAlerts()).toHaveCount(0)
})

const agentStatus = (text: string): Locator => page.getByRole('status').getByText(text)
const sentMessage = (text: string): Locator =>
  page
    .getByRole('region', { name: 'Conversation messages' })
    .getByRole('paragraph')
    .getByText(text, { exact: true })

test('a sent message leaves the composer at once and shows that the agent is starting', async () => {
  test.setTimeout(60_000)
  await createAndOpenProject()
  await restoreProjectConversation(page)
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  await message.fill('SLOW_START 13000')
  await message.press('Enter')
  await expect(sentMessage('SLOW_START 13000')).toHaveCount(1)
  await expect(message).toHaveText('')
  await expect(page.getByText('Starting agent...', { exact: true })).toBeVisible()
  await expect(agentStatus('The agent is starting.')).toBeAttached()
  await message.fill('Next message')
  await expect(
    page.getByText('Still starting. This can take a while.', { exact: true })
  ).toBeVisible({ timeout: 13_000 })
  await expect(page.getByText(/^0min 1\ds$/)).toBeVisible()
  await expect(page.getByText('Retained response', { exact: true })).toBeVisible({
    timeout: 15_000
  })
  await expect(page.getByText(/^(Starting agent|Still starting)/)).toHaveCount(0)
  await expect(sentMessage('SLOW_START 13000')).toHaveCount(1)
  await expect(message).toHaveText('Next message')
  await expect(agentStatus('The agent is not streaming.')).toBeAttached()

  // The Turn of an existing Conversation arrives while the agent is still starting.
  await message.fill('SLOW_START 3000')
  await message.press('Enter')
  await expect(message).toHaveText('')
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
  await expect(page.getByText('Starting agent...', { exact: true })).toBeVisible()
  await expect(sentMessage('SLOW_START 3000')).toHaveCount(1)
  await expect(page.getByText('Retained response', { exact: true })).toHaveCount(2)
  await expect(sentMessage('SLOW_START 3000')).toHaveCount(1)
})

test('a message that could not be sent returns to the composer before newer text', async () => {
  await createProject(await createRepository())
  await page
    .getByRole('region', { name: 'Projects', exact: true })
    .getByRole('button', { name: 'E2E project', exact: true })
    .dblclick()
  await restoreProjectConversation(page)
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  const attachment = page.locator('.conversation-composer').getByText('note.txt')
  await page.locator('input[type="file"]').setInputFiles({
    name: 'note.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('note')
  })
  await expect(attachment).toBeVisible()

  const repair = await breakRepository()
  await message.fill('Before the Turn')
  await message.press('Enter')
  await expect(composerAlert()).toHaveCount(1)
  await expect(message).toHaveText('Before the Turn')
  await expect(attachment).toBeVisible()
  await expect(sentMessage('Before the Turn')).toHaveCount(0)
  await repair()

  // The attached file paths end the prompt, so this start fails only without them.
  await page.getByRole('button', { name: 'Remove note.txt', exact: true }).click()
  await page.locator('input[type="file"]').setInputFiles({
    name: 'pixel.png',
    mimeType: 'image/png',
    buffer: Buffer.from('image')
  })
  const image = page.locator('.conversation-composer').getByText('pixel.png')
  await expect(image).toBeVisible()
  await message.fill('SLOW_START 3000 THEN_FAIL')
  await message.press('Enter')
  await expect(message).toHaveText('')
  await expect(image).toHaveCount(0)
  await message.pressSequentially('Newer text')
  await expect(conversationAlerts()).toHaveCount(1, { timeout: 10_000 })
  await expect(composerAlert()).toHaveCount(0)
  await expect(message.locator('p')).toHaveText(['SLOW_START 3000 THEN_FAIL', 'Newer text'])
  await expect(image).toBeVisible()
  await message.pressSequentially(' continues')
  await expect(message.locator('p')).toHaveText([
    'SLOW_START 3000 THEN_FAIL',
    'Newer text continues'
  ])
})

test('an Idea discussion shows that the agent is starting', async () => {
  await openIdeas()
  await page.getByRole('textbox', { name: 'Idea title', exact: true }).fill('Slow idea')
  await page.getByRole('textbox', { name: 'Objective', exact: true }).fill('Check slow starts')
  await page.getByRole('button', { name: 'Create Idea', exact: true }).click()
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  await message.fill('SLOW_START 3000')
  await message.press('Enter')
  await expect(message).toHaveText('')
  await expect(sentMessage('SLOW_START 3000')).toHaveCount(1)
  await expect(page.getByText('Starting agent...', { exact: true })).toBeVisible()
  await expect(sentMessage('Retained response')).toBeVisible({ timeout: 10_000 })
  await expect(sentMessage('SLOW_START 3000')).toHaveCount(1)
})
