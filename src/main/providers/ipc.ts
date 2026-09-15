import { BrowserWindow, dialog, ipcMain, safeStorage } from 'electron'
import { open } from 'node:fs/promises'
import { z } from 'zod'
import {
  agentRunReplySchema,
  agentRunRequestSchema,
  agentRunSnapshotSchema
} from '../../shared/agentRuns.ts'
import {
  providerReplySchema,
  providerRequestSchema,
  providerIds,
  type ProviderId
} from '../../shared/providers.ts'
import { runEventSchema, runReplySchema, runRequestSchema } from '../../shared/runs.ts'
import { ProviderManager } from './ProviderManager.ts'
import { ProviderStore } from './ProviderStore.ts'

export async function registerProviders(
  directory: string,
  trusted: (window: BrowserWindow, url: string) => boolean
): Promise<ProviderManager> {
  const store = new ProviderStore(directory, safeStorage)
  const manager = new ProviderManager(store)
  let loadFailure: string | null = null
  try {
    await store.load()
  } catch {
    loadFailure =
      'Provider settings could not be loaded. Check providers.json in the application data directory.'
  }
  await Promise.all(providerIds.map((id) => manager.discover(id)))
  await Promise.all(providerIds.map((id) => manager.check(id, true)))
  manager.onAgentRun((snapshot) => {
    const event = agentRunSnapshotSchema.parse(snapshot)
    BrowserWindow.getAllWindows().forEach((window) => {
      if (!window.isDestroyed() && trusted(window, window.webContents.getURL()))
        window.webContents.send('agent-runs:event', event)
    })
  })
  const active = new Set<ProviderId>()
  ipcMain.handle('providers:request', async (event, input: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (
      !window ||
      event.senderFrame !== event.sender.mainFrame ||
      !trusted(window, event.senderFrame.url)
    )
      throw new Error('Untrusted provider request.')
    let error: string | null = loadFailure
    const request = providerRequestSchema.safeParse(input)
    if (!request.success) error = 'Invalid provider request.'
    else if (!loadFailure && request.data.action !== 'status') {
      const command = request.data
      const id = command.id
      if (active.has(id) && command.action !== 'stop')
        error = 'Provider is busy. Wait for it or stop the current operation.'
      else {
        const ownsLock = !active.has(id)
        if (ownsLock) active.add(id)
        try {
          switch (command.action) {
            case 'configure':
              await manager.configure(id, command.config)
              break
            case 'discover':
              await manager.discover(id)
              break
            case 'start':
              await manager.check(id, true)
              break
            case 'refresh':
              await manager.check(id, false)
              break
            case 'stop':
              await manager.stop(id)
              break
            case 'selectExecutable':
            case 'selectHome': {
              if (command.action === 'selectHome' && id !== 'codex') throw new Error()
              const selected = await dialog.showOpenDialog(window, {
                title:
                  command.action === 'selectHome' ? 'Choose Codex home' : `Choose ${id} executable`,
                properties: [command.action === 'selectHome' ? 'openDirectory' : 'openFile']
              })
              if (!selected.canceled && selected.filePaths[0])
                await manager.configure(id, {
                  ...store.config(id),
                  [command.action === 'selectHome' ? 'home' : 'executable']: selected.filePaths[0]
                })
              break
            }
            case 'importCredential': {
              if (id !== 'codex' || !store.secure) throw new Error()
              const selected = await dialog.showOpenDialog(window, {
                title: 'Import a text file containing only your Codex API key',
                properties: ['openFile']
              })
              if (selected.canceled || !selected.filePaths[0]) break
              const file = await open(selected.filePaths[0], 'r')
              let credential: string
              const buffer = Buffer.alloc(8193)
              try {
                const { bytesRead } = await file.read(buffer, 0, buffer.length, 0)
                credential = z
                  .string()
                  .min(16)
                  .max(8192)
                  .regex(/^\S+$/)
                  .parse(buffer.subarray(0, bytesRead).toString('utf8').trim())
                if (bytesRead > 8192) throw new Error()
              } finally {
                buffer.fill(0)
                await file.close()
              }
              await manager.stop(id)
              await store.setCredential(credential)
              break
            }
            case 'clearCredential':
              if (id !== 'codex') throw new Error()
              await manager.stop(id)
              await store.setCredential(null)
              break
          }
        } catch {
          // Never serialize provider, filesystem, Zod, or credential exception payloads.
          error =
            'Provider operation failed. Check the selected paths, model options, and OS credential storage.'
        } finally {
          if (ownsLock) active.delete(id)
        }
      }
    }
    return providerReplySchema.parse({ statuses: manager.statuses(), error })
  })
  ipcMain.handle('runs:request', async (event, input: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (
      !window ||
      event.senderFrame !== event.sender.mainFrame ||
      !trusted(window, event.senderFrame.url)
    )
      throw new Error('Untrusted Run request.')
    const request = runRequestSchema.safeParse(input)
    if (!request.success)
      return runReplySchema.parse({ accepted: false, error: 'Invalid Run request.' })
    try {
      if (request.data.action === 'start')
        await manager.startRun(request.data, (runEvent) => {
          if (!event.sender.isDestroyed())
            event.sender.send('runs:event', runEventSchema.parse(runEvent))
        })
      else await manager.cancelRun(request.data.runId)
      return runReplySchema.parse({ accepted: true, error: null })
    } catch (error) {
      // Temporary diagnostic logging; remove after investigating run failures.
      console.error('Raw run startup error:', error)
      return runReplySchema.parse({
        accepted: false,
        error:
          error instanceof Error
            ? error.message.slice(0, 300)
            : 'Run could not start. Check Codex, the local model, and the project directory.'
      })
    }
  })
  ipcMain.handle('agent-runs:request', async (event, input: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (
      !window ||
      event.senderFrame !== event.sender.mainFrame ||
      !trusted(window, event.senderFrame.url)
    )
      throw new Error('Untrusted Agent Run request.')
    const request = agentRunRequestSchema.safeParse(input)
    if (!request.success)
      return agentRunReplySchema.parse({
        accepted: false,
        error: 'Invalid Agent Run request.',
        runs: manager.agentRunSnapshots()
      })
    try {
      if (request.data.action === 'startExecutionProposal')
        await manager.startExecutionProposal(request.data)
      else if (request.data.action === 'cancel') await manager.cancelAgentRun(request.data.runId)
      else if (request.data.action === 'discard')
        await manager.discardAgentRuns(request.data.workItemId)
      return agentRunReplySchema.parse({
        accepted: true,
        error: null,
        runs: manager.agentRunSnapshots()
      })
    } catch (error) {
      return agentRunReplySchema.parse({
        accepted: false,
        error: error instanceof Error ? error.message.slice(0, 300) : 'Agent Run could not start.',
        runs: manager.agentRunSnapshots()
      })
    }
  })
  return manager
}
