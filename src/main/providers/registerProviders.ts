import { snapshotPublisher } from '../snapshotPublisher.ts'
import { dialog, safeStorage, shell, type BrowserWindow } from 'electron'
import { open } from 'node:fs/promises'
import { z } from 'zod'
import {
  hasProviderHome,
  providerHomeDescriptions,
  providerIds,
  providerRequestSchema,
  providerReplySchema,
  type ProviderId,
  type ProviderReply,
  type ProviderRequest
} from '../../shared/providers.ts'
import type { ActiveWorkRegistry } from '../activeWork/ActiveWorkRegistry.ts'
import type { AgentRunSlot } from '../AgentRunSlot.ts'
import type { PerformanceTracker } from '../performance/PerformanceTracker.ts'
import type { SettingsStore } from '../settings/SettingsStore.ts'
import type { TrustedIpc } from '../TrustedIpc.ts'
import { UserFacingError, userMessage } from '../UserFacingError.ts'
import { ProviderManager } from './ProviderManager.ts'
import { ProviderStore } from './ProviderStore.ts'

const maxCredentialBytes = 8192
const updateLookupIntervalMs = 12 * 60 * 60 * 1000
const credentialSchema = z.string().min(16).max(maxCredentialBytes).regex(/^\S+$/)

type ProviderCommand = Exclude<ProviderRequest, { action: 'state' | 'usage' }>

export async function registerProviders(
  ipc: TrustedIpc,
  directory: string,
  settings: SettingsStore,
  runs: AgentRunSlot,
  activeWork: ActiveWorkRegistry,
  performance?: PerformanceTracker
): Promise<ProviderManager> {
  const store = new ProviderStore(directory, safeStorage, settings)
  const manager = new ProviderManager(store, runs, performance)
  let loadFailure: string | null = null
  try {
    await store.load()
  } catch (error) {
    loadFailure = userMessage(error, 'Provider settings could not be loaded.')
  }
  const active = new Set<ProviderId>()
  const reply = (error?: string): ProviderReply => {
    const state = {
      statuses: manager.statuses(),
      defaultTarget: manager.defaultConversationTarget()
    }
    return error ? { ok: false, error, ...state } : { ok: true, ...state }
  }

  const publishStatuses = snapshotPublisher(
    () => reply(loadFailure ?? undefined),
    providerReplySchema,
    (value) => ipc.broadcast('providers:changed', value)
  )
  manager.onChanged = () => {
    publishStatuses()
    activeWork.changed()
  }
  activeWork.addSource(() => manager.activeWork())
  ipc.handle('providers:request', async (input, window) => {
    const request = providerRequestSchema.safeParse(input)
    if (!request.success) return reply('Invalid provider request.')
    if (loadFailure) return reply(loadFailure)
    const command = request.data
    if (command.action === 'state') return reply()
    if (command.action === 'usage') {
      await manager.refreshAllowances()
      return reply()
    }

    const ownsLock = !active.has(command.id)
    if (!ownsLock && command.action !== 'stop')
      return reply('Provider is busy. Wait for it or stop the current operation.')
    active.add(command.id)
    try {
      await runProviderCommand(command, manager, store, window)
      return reply()
    } catch (error) {
      return reply(
        userMessage(
          error,
          'Provider operation failed. Check the selected paths, model options, and OS credential storage.'
        )
      )
    } finally {
      if (ownsLock) active.delete(command.id)
      manager.onChanged()
    }
  })
  return manager
}

async function runProviderCommand(
  command: ProviderCommand,
  manager: ProviderManager,
  store: ProviderStore,
  window: BrowserWindow
): Promise<void> {
  const { id } = command
  switch (command.action) {
    case 'configure':
      return store.configure(id, command.config)
    case 'discover':
      return manager.discover(id)
    case 'start':
      return manager.check(id)
    case 'refresh':
      await manager.check(id)
      void manager.findUpdate(id)
      return
    case 'login':
      requireCodex(id)
      return shell.openExternal(await manager.login())
    case 'stop':
      return manager.stop(id)
    case 'update':
      return manager.update(id)
    case 'selectExecutable': {
      const executable = await selectPath(window, `Choose ${id} executable`, 'openFile')
      if (executable) await store.configure(id, { ...store.config(id), executable })
      return
    }
    case 'selectHome': {
      if (!hasProviderHome(id))
        throw new UserFacingError('This provider has no home directory to choose.')
      const home = await selectPath(
        window,
        `Choose ${providerHomeDescriptions[id]}`,
        'openDirectory'
      )
      if (home) await store.configure(id, { ...store.config(id), home })
      return
    }
    case 'importCredential': {
      requireCodex(id)
      if (!store.secure)
        throw new UserFacingError(
          'OS credential encryption is unavailable. Unlock your OS keychain and retry.'
        )
      const title = 'Import a text file containing only your Codex API key'
      const path = await selectPath(window, title, 'openFile')
      if (!path) return
      const credential = await readCredentialFile(path)
      await manager.stop(id)
      return store.setCredential(credential)
    }
    case 'clearCredential':
      requireCodex(id)
      await manager.stop(id)
      return store.setCredential(null)
  }
}

function requireCodex(id: ProviderId): void {
  if (id !== 'codex') throw new UserFacingError('Only Codex signs in through Cubit.')
}

async function selectPath(
  window: BrowserWindow,
  title: string,
  property: 'openFile' | 'openDirectory'
): Promise<string | undefined> {
  const { canceled, filePaths } = await dialog.showOpenDialog(window, {
    title,
    properties: [property]
  })
  return canceled ? undefined : filePaths[0]
}

/** Reads an API key from a small text file and wipes the read buffer. */
async function readCredentialFile(path: string): Promise<string> {
  const file = await open(path, 'r')
  const buffer = Buffer.alloc(maxCredentialBytes + 1)
  try {
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0)
    const credential = credentialSchema.safeParse(
      buffer.subarray(0, bytesRead).toString('utf8').trim()
    )
    if (bytesRead > maxCredentialBytes || !credential.success)
      throw new UserFacingError('Choose a text file that contains only an API key.')
    return credential.data
  } finally {
    buffer.fill(0)
    await file.close()
  }
}

/**
 * Finds and connects every enabled provider, then looks for CLI updates now and from time to time.
 */
export async function connectProviders(manager: ProviderManager): Promise<void> {
  await Promise.all(providerIds.map((id) => manager.discover(id)))
  await Promise.all(providerIds.map((id) => manager.check(id)))
  const findUpdates = (): void => providerIds.forEach((id) => void manager.findUpdate(id))
  findUpdates()
  setInterval(findUpdates, updateLookupIntervalMs).unref()
}
