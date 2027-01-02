import { contextBridge, ipcRenderer } from 'electron'
import type { ClickUpRequest } from '../shared/integrations/clickup/contracts'
import type { GitHubIssuesRequest } from '../shared/integrations/github/issues'
import type { AppApi } from '../shared/appApi'

function listen<Event>(channel: string, listener: (event: Event) => void): () => void {
  const receive = (_event: Electron.IpcRendererEvent, input: Event): void => listener(input)
  ipcRenderer.on(channel, receive)
  return () => ipcRenderer.removeListener(channel, receive)
}

const invoke = (channel: string) => (request: unknown) => ipcRenderer.invoke(channel, request)

const api: AppApi = {
  activeWork: {
    request: invoke('active-work:request'),
    onChanged: (listener) => listen('active-work:changed', listener)
  },
  appUpdates: {
    request: invoke('app-updates:request'),
    onState: (listener) => listen('app-updates:state', listener)
  },
  attention: {
    request: invoke('attention:request'),
    onChanged: (listener) => listen('attention:changed', listener)
  },
  diagnostics: {
    onChanged: (listener) => listen('diagnostics:changed', listener),
    request: invoke('diagnostics:request')
  },
  drafts: {
    request: invoke('drafts:request'),
    onChanged: (listener) => listen('drafts:changed', listener)
  },
  liveDrafts: {
    request: invoke('live-drafts:request'),
    onChanged: (listener) => listen('live-drafts:changed', listener)
  },
  editing: {
    execute: (request) => ipcRenderer.invoke('editing:execute', request),
    onContextMenu: (listener) => listen('editing:context-menu', listener)
  },
  ideas: {
    request: invoke('ideas:request'),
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
      request: invoke('integrations:github'),
      onChanged: (listener) => listen('integrations:github-changed', () => listener()),
      onPushesChanged: (listener) => listen('integrations:github-pushes', listener)
    }
  },
  operations: {
    request: invoke('operations:request'),
    onChanged: (listener) => listen('operations:changed', listener)
  },
  settings: {
    colorScheme: () => ipcRenderer.invoke('settings:colorScheme'),
    onColorScheme: (listener) => listen('settings:colorSchemeChanged', listener),
    request: invoke('settings:request'),
    onChanged: (listener) => listen('settings:changed', listener)
  },
  performance: {
    request: invoke('performance:request')
  },
  workspaceTools: {
    request: invoke('workspace-tools:request')
  },
  workspace: {
    transfer: (request) => ipcRenderer.invoke('workspace:transfer', request),
    confirmViews: (shown) => ipcRenderer.invoke('workspace:views-shown', shown),
    onViewsUpdated: (listener) => listen('workspace:views-updated', listener),
    requestClose: () => ipcRenderer.invoke('workspace:request-close'),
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
    request: invoke('projects:request'),
    selectRepository: () => ipcRenderer.invoke('projects:select-repository'),
    onChanged: (listener) => listen('projects:changed', listener)
  },
  providers: {
    onChanged: (listener) => listen('providers:changed', listener),
    request: invoke('providers:request')
  },
  conversations: {
    request: invoke('conversations:request'),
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
    request: invoke('terminal:request'),
    onSessions: (listener) => listen('terminal:sessions', listener),
    onEvent: (listener) => listen('terminal:event', listener)
  }
}

contextBridge.exposeInMainWorld('api', api)
