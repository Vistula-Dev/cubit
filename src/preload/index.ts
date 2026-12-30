import { contextBridge, ipcRenderer } from 'electron'
import type { ClickUpRequest } from '../shared/integrations/clickup/contracts'
import type { GitHubIssuesRequest } from '../shared/integrations/github/issues'
import type { AppApi } from '../shared/appApi'

function listen<Event>(channel: string, listener: (event: Event) => void): () => void {
  const receive = (_event: Electron.IpcRendererEvent, input: Event): void => listener(input)
  ipcRenderer.on(channel, receive)
  return () => ipcRenderer.removeListener(channel, receive)
}

const api: AppApi = {
  activeWork: {
    request: (request) => ipcRenderer.invoke('active-work:request', request),
    onChanged: (listener) => listen('active-work:changed', listener)
  },
  appUpdates: {
    request: (request) => ipcRenderer.invoke('app-updates:request', request),
    onState: (listener) => listen('app-updates:state', listener)
  },
  attention: {
    request: (request) => ipcRenderer.invoke('attention:request', request),
    onChanged: (listener) => listen('attention:changed', listener)
  },
  diagnostics: {
    onChanged: (listener) => listen('diagnostics:changed', listener),
    request: (request) => ipcRenderer.invoke('diagnostics:request', request)
  },
  drafts: {
    request: (request) => ipcRenderer.invoke('drafts:request', request),
    onChanged: (listener) => listen('drafts:changed', listener)
  },
  liveDrafts: {
    request: (request) => ipcRenderer.invoke('live-drafts:request', request),
    onChanged: (listener) => listen('live-drafts:changed', listener)
  },
  editing: {
    execute: (request) => ipcRenderer.invoke('editing:execute', request),
    onContextMenu: (listener) => listen('editing:context-menu', listener)
  },
  ideas: {
    request: (request) => ipcRenderer.invoke('ideas:request', request),
    onChanged: (listener) => listen('ideas:changed', listener)
  },
  integrations: {
    githubIssues: {
      request: (request: GitHubIssuesRequest) =>
        ipcRenderer.invoke('integrations:github-issues', request),
      onChanged: (listener) => listen('integrations:github-issues-changed', () => listener())
    },
    clickup: {
      request: (request: ClickUpRequest) => ipcRenderer.invoke('integrations:clickup', request),
      onChanged: (listener) => listen('integrations:clickup-changed', () => listener())
    },
    github: {
      request: (request) => ipcRenderer.invoke('integrations:github', request),
      onChanged: (listener) => listen('integrations:github-changed', () => listener())
    }
  },
  operations: {
    request: (request) => ipcRenderer.invoke('operations:request', request),
    onChanged: (listener) => listen('operations:changed', listener)
  },
  settings: {
    request: (request) => ipcRenderer.invoke('settings:request', request),
    onChanged: (listener) => listen('settings:changed', listener)
  },
  performance: {
    request: (request) => ipcRenderer.invoke('performance:request', request)
  },
  workspaceTools: {
    request: (request) => ipcRenderer.invoke('workspace-tools:request', request)
  },
  workspace: {
    transfer: (request) => ipcRenderer.invoke('workspace:transfer', request),
    confirmViews: (shown) => ipcRenderer.invoke('workspace:views-shown', shown),
    onViewsUpdated: (listener) => listen('workspace:views-updated', listener),
    close: () => ipcRenderer.invoke('workspace:close-window'),
    list: () => ipcRenderer.invoke('workspace:list-windows'),
    focus: (id) => ipcRenderer.invoke('workspace:focus-window', id),
    reportViews: (report) => ipcRenderer.invoke('workspace:report-views', report),
    onCloseRequested: (listener) => listen('workspace:close-requested', () => listener()),
    onWindowsChanged: (listener) => listen('workspace:windows-changed', listener)
  },
  history: {
    scan: () => ipcRenderer.invoke('history:scan'),
    cancel: async () => {
      await ipcRenderer.invoke('history:cancel')
    },
    onProgress: (listener) => listen('history:progress', listener)
  },
  projects: {
    request: (request) => ipcRenderer.invoke('projects:request', request),
    selectRepository: () => ipcRenderer.invoke('projects:select-repository'),
    onChanged: (listener) => listen('projects:changed', listener)
  },
  providers: {
    onChanged: (listener) => listen('providers:changed', listener),
    request: (request) => ipcRenderer.invoke('providers:request', request)
  },
  conversations: {
    request: (request) => ipcRenderer.invoke('conversations:request', request),
    subscribe: (conversationId) => {
      void ipcRenderer.invoke('conversations:subscription', { conversationId, subscribe: true })
      return () => {
        void ipcRenderer.invoke('conversations:subscription', { conversationId, subscribe: false })
      }
    },
    onSummary: (listener) => listen('conversations:summary', listener),
    onEvent: (listener) => listen('conversations:event', listener),
    onStream: (listener) => listen('conversations:stream', listener),
    onSkills: (listener) => listen('conversations:skills', listener)
  },
  terminal: {
    request: (request) => ipcRenderer.invoke('terminal:request', request),
    onSessions: (listener) => listen('terminal:sessions', listener),
    onEvent: (listener) => listen('terminal:event', listener)
  }
}

contextBridge.exposeInMainWorld('api', api)
