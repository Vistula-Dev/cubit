import { contextBridge, ipcRenderer } from 'electron'
import {
  agentRunReplySchema,
  agentRunRequestSchema,
  agentRunSnapshotSchema,
  type AgentRunAPI
} from '../shared/agentRuns'
import { providerReplySchema, providerRequestSchema, type ProviderAPI } from '../shared/providers'
import type { PersistedAppState, PersistenceResult } from '../main/persistence/PersistenceService'
import {
  conversationEventSchema,
  conversationReplySchema,
  conversationRequestSchema,
  type ConversationAPI
} from '../shared/conversations'
import { projectReplySchema, projectRequestSchema, type ProjectAPI } from '../shared/projects'

interface AppApi {
  persistence: {
    load: () => Promise<PersistenceResult<PersistedAppState>>
    save: (state: PersistedAppState) => Promise<PersistenceResult<void>>
  }
  repository: {
    select: () => Promise<string | null>
    validate: (location: string) => Promise<string | null>
  }
  providers: ProviderAPI
  agentRuns: AgentRunAPI
  projects: ProjectAPI
  conversations: ConversationAPI
}

// Custom APIs for renderer
const api: AppApi = {
  projects: {
    request: async (request) => {
      const input = projectRequestSchema.parse(request)
      return projectReplySchema.parse(await ipcRenderer.invoke('projects:request', input))
    },
    selectRepository: () => ipcRenderer.invoke('projects:selectRepository')
  },
  repository: {
    select: () => ipcRenderer.invoke('repository:select'),
    validate: (location) => ipcRenderer.invoke('repository:validate', location)
  },
  providers: {
    request: async (request) => {
      const input = providerRequestSchema.parse(request)
      return providerReplySchema.parse(await ipcRenderer.invoke('providers:request', input))
    }
  },
  agentRuns: {
    request: async (request) => {
      const input = agentRunRequestSchema.parse(request)
      return agentRunReplySchema.parse(await ipcRenderer.invoke('agent-runs:request', input))
    },
    onEvent: (listener) => {
      const receive = (_event: Electron.IpcRendererEvent, value: unknown): void => {
        const result = agentRunSnapshotSchema.safeParse(value)
        if (result.success) listener(result.data)
      }
      ipcRenderer.on('agent-runs:event', receive)
      return () => ipcRenderer.removeListener('agent-runs:event', receive)
  },
  conversations: {
    request: async (request) => {
      const input = conversationRequestSchema.parse(request)
      return conversationReplySchema.parse(await ipcRenderer.invoke('conversations:request', input))
    },
    onEvent: (listener) => {
      const receive = (_event: Electron.IpcRendererEvent, value: unknown): void => {
        const result = conversationEventSchema.safeParse(value)
        if (result.success) listener(result.data)
      }
      ipcRenderer.on('conversations:event', receive)
      return () => ipcRenderer.removeListener('conversations:event', receive)
    }
  }
}

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', { process: { versions: process.versions } })
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = { process: { versions: process.versions } }
  // @ts-ignore (define in dts)
  window.api = api
}
