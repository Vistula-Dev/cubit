import { contextBridge, ipcRenderer } from 'electron'
import type { ClickUpRequest } from '../shared/integrations/clickup/contracts'
import type { GitHubIssuesRequest } from '../shared/integrations/github/issues'
import type { AppApi } from '../shared/appApi'

const ipc = ipcRenderer

function listen<Event>(channel: string, listener: (event: Event) => void): () => void {
  const receive = (_event: Electron.IpcRendererEvent, input: Event): void => listener(input)
  ipc.on(channel, receive)
  return () => ipc.removeListener(channel, receive)
}

const api: AppApi = {
  activeWork: {
    request: (request) => ipc.invoke('active-work:request', request),
    onChanged: (listener) => listen('active-work:changed', listener)
  },
  appUpdates: {
    request: (request) => ipc.invoke('app-updates:request', request),
    onState: (listener) => listen('app-updates:state', listener)
  },
  attention: {
    request: (request) => ipc.invoke('attention:request', request),
    onChanged: (listener) => listen('attention:changed', listener)
  },
  diagnostics: {
    onChanged: (listener) => listen('diagnostics:changed', listener),
    request: (request) => ipc.invoke('diagnostics:request', request)
  },
  drafts: {
    request: (request) => ipc.invoke('drafts:request', request),
    onChanged: (listener) => listen('drafts:changed', listener)
  },
  liveDrafts: {
    request: (request) => ipc.invoke('live-drafts:request', request),
    onChanged: (listener) => listen('live-drafts:changed', listener)
  },
  editing: {
    execute: (request) => ipc.invoke('editing:execute', request),
    onContextMenu: (listener) => listen('editing:context-menu', listener)
  },
  ideas: {
    request: (request) => ipc.invoke('ideas:request', request),
    onChanged: (listener) => listen('ideas:changed', listener)
  },
  integrations: {
    githubIssues: {
      request: (request: GitHubIssuesRequest) => ipc.invoke('integrations:github-issues', request),
      onChanged: (listener) => listen('integrations:github-issues-changed', () => listener())
    },
    clickup: {
      request: (request: ClickUpRequest) => ipc.invoke('integrations:clickup', request),
      onChanged: (listener) => listen('integrations:clickup-changed', () => listener())
    },
    github: {
      request: (request) => ipc.invoke('integrations:github', request),
      onChanged: (listener) => listen('integrations:github-changed', () => listener()),
      onPushesChanged: (listener) => listen('integrations:github-pushes', listener)
    }
  },
  operations: {
    request: (request) => ipc.invoke('operations:request', request),
    onChanged: (listener) => listen('operations:changed', listener)
  },
  settings: {
    colorScheme: () => ipc.invoke('settings:colorScheme'),
    onColorScheme: (listener) => listen('settings:colorSchemeChanged', listener),
    request: (request) => ipc.invoke('settings:request', request),
    onChanged: (listener) => listen('settings:changed', listener)
  },
  performance: {
    request: (request) => ipc.invoke('performance:request', request)
  },
  workspaceTools: {
    request: (request) => ipc.invoke('workspace-tools:request', request)
  },
  workspace: {
    transfer: (request) => ipc.invoke('workspace:transfer', request),
    confirmViews: (shown) => ipc.invoke('workspace:views-shown', shown),
    onViewsUpdated: (listener) => listen('workspace:views-updated', listener),
    close: () => ipc.invoke('workspace:close-window'),
    list: () => ipc.invoke('workspace:list-windows'),
    focus: (id) => ipc.invoke('workspace:focus-window', id),
    reportViews: (report) => ipc.invoke('workspace:report-views', report),
    onCloseRequested: (listener) => listen('workspace:close-requested', () => listener()),
    onWindowsChanged: (listener) => listen('workspace:windows-changed', listener)
  },
  projects: {
    request: (request) => ipc.invoke('projects:request', request),
    selectRepository: () => ipc.invoke('projects:select-repository'),
    onChanged: (listener) => listen('projects:changed', listener)
  },
  providers: {
    onChanged: (listener) => listen('providers:changed', listener),
    request: (request) => ipc.invoke('providers:request', request)
  },
  conversations: {
    request: (request) => ipc.invoke('conversations:request', request),
    subscribe: (conversationId) => {
      void ipc.invoke('conversations:subscription', { conversationId, subscribe: true })
      return () => {
        void ipc.invoke('conversations:subscription', { conversationId, subscribe: false })
      }
    },
    onSummary: (listener) => listen('conversations:summary', listener),
    onEvent: (listener) => listen('conversations:event', listener),
    onStream: (listener) => listen('conversations:stream', listener),
    onSkills: (listener) => listen('conversations:skills', listener)
  },
  terminal: {
    request: (request) => ipc.invoke('terminal:request', request),
    onSessions: (listener) => listen('terminal:sessions', listener),
    onEvent: (listener) => listen('terminal:event', listener)
  }
}

contextBridge.exposeInMainWorld('api', api)
