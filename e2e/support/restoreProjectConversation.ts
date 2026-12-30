import { randomUUID } from 'node:crypto'
import { expect, type Page } from '@playwright/test'
import {
  activeTabId,
  openTab,
  restoreWorkbench,
  type WorkbenchSession
} from '../../src/renderer/src/models/workbenchTabs'

async function openConversation(page: Page): Promise<WorkbenchSession> {
  const saved = await page.evaluate(async () => {
    // Writes what the app still holds back, which would otherwise replace the injected session on reload.
    window.dispatchEvent(new Event('pagehide'))
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    try {
      return await new Promise<unknown>((resolve, reject) => {
        const request = database.transaction('session').objectStore('session').get('current')
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
    } finally {
      database.close()
    }
  })
  const session = restoreWorkbench(saved)
  const source = session.tabs.find(({ id }) => id === activeTabId(session))
  if (source?.content.kind !== 'project')
    throw new Error('Open a project before restoring its Conversation')
  return openTab(
    session,
    { kind: 'conversation', entityId: null, projectId: source.content.entityId },
    randomUUID(),
    { sourceId: source.id }
  )
}

export async function restoreProjectConversation(page: Page): Promise<void> {
  let next: WorkbenchSession | undefined
  // The app saves an opened tab just after showing it.
  await expect(async () => {
    next = await openConversation(page)
  }).toPass({ timeout: 5_000 })
  await restoreSession(page, next!)
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible()
}

export async function restoreSession(page: Page, next: WorkbenchSession): Promise<void> {
  await page.evaluate(async (session) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('workspace')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction('session', 'readwrite')
        transaction.objectStore('session').put(session, 'current')
        transaction.oncomplete = () => resolve()
        transaction.onerror = () => reject(transaction.error)
        transaction.onabort = () => reject(transaction.error)
      })
    } finally {
      database.close()
    }
  }, next)
  await page.reload()
}
