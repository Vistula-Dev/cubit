import { BrowserWindow, dialog, ipcMain, safeStorage, shell } from 'electron'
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
import {
  conversationEventSchema,
  conversationReplySchema,
  conversationSkillsEventSchema
} from '../../shared/conversations.ts'
import { IdeaService } from '../ideas/IdeaService.ts'
import { ideaReplySchema } from '../../shared/ideas.ts'
import { ConversationService } from '../conversations/ConversationService.ts'
import type { PersistenceService } from '../persistence/PersistenceService.ts'
import type { ProjectService } from '../projects/ProjectService.ts'
import { ProviderManager } from './ProviderManager.ts'
import { ProviderStore } from './ProviderStore.ts'
import type { SettingsStore } from '../settings/SettingsStore.ts'

export async function registerProviders(
  directory: string,
  trusted: (window: BrowserWindow, url: string) => boolean,
  projects: ProjectService,
  persistence: PersistenceService,
  settings?: SettingsStore
): Promise<ProviderManager> {
  const store = new ProviderStore(directory, safeStorage, settings)
  const manager = new ProviderManager(store)
  const conversations = new ConversationService(
    (projectId) => projects.executionDirectory(projectId),
    (signal, target) => manager.connectConversation(signal, target),
    (conversationEvent) => {
      const safeEvent = conversationEventSchema.parse(conversationEvent)
      for (const window of BrowserWindow.getAllWindows())
        if (!window.webContents.isDestroyed())
          window.webContents.send('conversations:event', safeEvent)
    },
    persistence,
    () => manager.conversationTargets(),
    () => manager.defaultConversationTarget(),
    (skillsEvent) => {
      const safeEvent = conversationSkillsEventSchema.parse(skillsEvent)
      for (const window of BrowserWindow.getAllWindows())
        if (!window.webContents.isDestroyed())
          window.webContents.send('conversations:skills', safeEvent)
    },
    (runId) => manager.claimImplementationRun(runId),
    (runId) => manager.releaseImplementationRun(runId),
    (workItemId) => projects.workItemExecutionDirectory(workItemId),
    (workItemId) => projects.prepareWorkItemExecutionDirectory(workItemId),
    (input, signal) => manager.estimateDifficulty(input, signal),
    (workItemId) => projects.beforeWorkItemExecution(workItemId),
    (key) => settings?.snapshot().settings[key] ?? null
  )
  const ideas = new IdeaService(persistence, projects, conversations)
  ipcMain.handle('ideas:request', async (event, input: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (
      !window ||
      event.senderFrame !== event.sender.mainFrame ||
      !trusted(window, event.senderFrame.url)
    )
      throw new Error('Untrusted Idea request.')
    const reply = ideaReplySchema.parse(await ideas.request(input))
    if (
      reply.ok &&
      typeof input === 'object' &&
      input !== null &&
      'action' in input &&
      (input.action === 'createBatch' || input.action === 'adoptSpecification')
    ) {
      const projectsReply = await projects.request({ action: 'state' })
      for (const other of BrowserWindow.getAllWindows())
        if (!other.webContents.isDestroyed() && trusted(other, other.webContents.getURL()))
          other.webContents.send('workspace:projects-changed', projectsReply)
    }
    if (
      reply.ok &&
      typeof input === 'object' &&
      input !== null &&
      'action' in input &&
      input.action !== 'state' &&
      input.action !== 'generate' &&
      input.action !== 'projectDefaults' &&
      input.action !== 'extract'
    )
      for (const other of BrowserWindow.getAllWindows())
        if (!other.webContents.isDestroyed() && trusted(other, other.webContents.getURL()))
          other.webContents.send('ideas:changed', reply)
    return reply
  })
  manager.setBeforeShutdown(() => conversations.flush())
  manager.setConversationActivity(() => conversations.hasActiveTurn())
  projects.setConversationActivity(
    (projectId) => conversations.hasActiveTurn(projectId) || manager.governedRunActive
  )
  projects.setProjectDeleted((projectId) => conversations.deleteProject(projectId))
  projects.setWorkItemDeleted((workItemId) => conversations.deleteWorkItem(workItemId))
  await conversations.load()
  manager.onCodexExit(() => void conversations.processStopped())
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
    void projects
      .recordAgentRun(event)
      .then(() => {
        BrowserWindow.getAllWindows().forEach((window) => {
          if (!window.isDestroyed() && trusted(window, window.webContents.getURL()))
            window.webContents.send('agent-runs:event', event)
        })
      })
      .catch(() => undefined)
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
    else if (!loadFailure && request.data.action === 'usage') await manager.refreshAllowances()
    else if (!loadFailure && request.data.action !== 'status' && request.data.action !== 'usage') {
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
            case 'login':
              if (id !== 'codex') throw new Error()
              await shell.openExternal(await manager.login())
              break
            case 'stop':
              await manager.stop(id)
              break
            case 'update':
              await manager.update(id)
              break
            case 'selectExecutable':
            case 'selectHome': {
              if (
                command.action === 'selectHome' &&
                id !== 'codex' &&
                id !== 'claude' &&
                id !== 'antigravity'
              )
                throw new Error()
              const selected = await dialog.showOpenDialog(window, {
                title:
                  command.action === 'selectHome'
                    ? `Choose ${
                        id === 'codex'
                          ? 'Codex home'
                          : id === 'claude'
                            ? 'Claude Code configuration directory'
                            : 'Antigravity home directory'
                      }`
                    : `Choose ${id} executable`,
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
      if (
        request.data.action === 'startDifficultyEstimate' ||
        request.data.action === 'startImplementationPlan'
      )
        throw new Error('Start planning from the Work Item to choose both stage models.')
      if (request.data.action === 'cancel') await manager.cancelAgentRun(request.data.runId)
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
  ipcMain.handle('conversations:request', async (event, input: unknown) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (
      !window ||
      event.senderFrame !== event.sender.mainFrame ||
      !trusted(window, event.senderFrame.url)
    )
      throw new Error('Untrusted Conversation request.')
    return conversationReplySchema.parse(await conversations.request(input))
  })
  return manager
}
