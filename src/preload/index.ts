import { contextBridge, ipcRenderer } from 'electron'
import { providerReplySchema, providerRequestSchema, type ProviderAPI } from '../shared/providers'
import {
  conversationEventSchema,
  conversationReplySchema,
  conversationRequestSchema,
  type ConversationAPI
} from '../shared/conversations'
import type {
  PersistedAppState,
  PersistenceResult,
  RendererAppState
} from '../main/persistence/PersistenceService'
import { projectReplySchema, projectRequestSchema, type ProjectAPI } from '../shared/projects'

interface AppApi {
  persistence: {
    load: () => Promise<PersistenceResult<PersistedAppState>>
    save: (state: RendererAppState) => Promise<PersistenceResult<void>>
  }
  projects: ProjectAPI
  providers: ProviderAPI
  conversations: ConversationAPI
}

// Custom APIs for renderer
const api: AppApi = {
  persistence: {
    load: () => ipcRenderer.invoke('persistence:load'),
    save: (state) => ipcRenderer.invoke('persistence:save', state)
  },
  projects: {
    request: async (request) => {
      const input = projectRequestSchema.parse(request)
      return projectReplySchema.parse(await ipcRenderer.invoke('projects:request', input))
    }
  },
  providers: {
    request: async (request) => {
      const input = providerRequestSchema.parse(request)
      return providerReplySchema.parse(await ipcRenderer.invoke('providers:request', input))
    }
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
