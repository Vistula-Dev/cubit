import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import type { PersistedAppState, PersistenceResult } from '../main/persistence/PersistenceService'

// Custom APIs for renderer
const api = {
  persistence: {
    load: (): Promise<PersistenceResult<PersistedAppState>> =>
      ipcRenderer.invoke('persistence:load'),
    save: (state: PersistedAppState): Promise<PersistenceResult<void>> =>
      ipcRenderer.invoke('persistence:save', state)
  }
}

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = api
}
