import { randomUUID } from 'node:crypto'
import { stripVTControlCharacters } from 'node:util'
import { expect, type Locator, type Page } from '@playwright/test'

interface TerminalRetentionOutput {
  terminalRetentionOutput: Record<string, string>
}

export interface RetainedTerminal {
  pane: Locator
  sessionId: string
}

async function probeTerminalSession(page: Page, pane: Locator): Promise<string> {
  const token = `RETAIN_${randomUUID().slice(0, 8)}`
  const input = pane.locator('.xterm-helper-textarea')
  await input.pressSequentially(`echo ${token}`)
  await input.press('Enter')
  let sessionId = ''
  await expect
    .poll(async () => {
      const outputs = await page.evaluate(() => {
        const state = window as unknown as TerminalRetentionOutput
        return state.terminalRetentionOutput
      })
      sessionId =
        Object.entries(outputs).find(([, output]) =>
          stripVTControlCharacters(output).includes(token)
        )?.[0] ?? ''
      return sessionId
    })
    .not.toBe('')
  return sessionId
}

export async function rememberTerminal(page: Page, panel: Locator): Promise<RetainedTerminal> {
  const paneId = await panel.locator('[data-terminal-id]').getAttribute('data-terminal-id')
  if (!paneId) throw new Error('The terminal pane must have an instance ID.')
  const pane = panel.locator(`[data-terminal-id="${paneId}"]`)
  await page.evaluate(() => {
    const state = window as unknown as TerminalRetentionOutput
    state.terminalRetentionOutput = {}
    window.api.terminal.onEvent(({ sessionId, data }) => {
      state.terminalRetentionOutput[sessionId] =
        (state.terminalRetentionOutput[sessionId] ?? '') + data
    })
  })
  return { pane, sessionId: await probeTerminalSession(page, pane) }
}

export async function expectTerminalRetained(
  page: Page,
  retained: RetainedTerminal
): Promise<void> {
  await expect(retained.pane, 'The original terminal instance must remain visible.').toBeVisible()
  expect(
    await probeTerminalSession(page, retained.pane),
    'The native shell session must survive.'
  ).toBe(retained.sessionId)
}
