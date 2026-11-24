import {
  githubIssuesRequestSchema,
  githubIssuesReplySchema
} from '../shared/integrations/github/issues'
import { ideaRequestSchema, ideaReplySchema, type IdeaAPI } from '../shared/ideas'
import { contextBridge, ipcRenderer } from 'electron'
import {
  appUpdateRequestSchema,
  appUpdateStateSchema,
  type AppUpdatesAPI
} from '../shared/appUpdates'
import {
  diagnosticRequestSchema,
  diagnosticReplySchema,
  type DiagnosticAPI
} from '../shared/diagnostics'
import { editingRequestSchema, textContextMenuSchema, type EditingAPI } from '../shared/editing'
import { githubRequestSchema, githubReplySchema } from '../shared/integrations/github/contracts'
import type { IntegrationsAPI } from '../shared/integrations/contracts'
import { clickUpReplySchema, clickUpRequestSchema } from '../shared/integrations/clickup/contracts'
import { settingsRequestSchema, settingsReplySchema, type SettingsAPI } from '../shared/settings'
import { workspaceWindowRequestSchema, type WorkspaceWindowAPI } from '../shared/workspaceWindows'
import {
  workspaceToolRequestSchema,
  workspaceToolReplySchema,
  type WorkspaceToolsAPI
} from '../shared/workspaceTools'
import {
  agentRunReplySchema,
  agentRunRequestSchema,
  agentRunSnapshotSchema,
  type AgentRunAPI
} from '../shared/agentRuns'
import { providerReplySchema, providerRequestSchema, type ProviderAPI } from '../shared/providers'
import {
  conversationEventSchema,
  conversationReplySchema,
  conversationRequestSchema,
  conversationSkillsEventSchema,
  type ConversationAPI
} from '../shared/conversations'
import { projectReplySchema, projectRequestSchema, type ProjectAPI } from '../shared/projects'
import {
  terminalEventSchema,
  terminalReplySchema,
  terminalRequestSchema,
  type TerminalAPI
} from '../shared/terminal'

interface AppApi {
  appUpdates: AppUpdatesAPI
  diagnostics: DiagnosticAPI
  editing: EditingAPI
  ideas: IdeaAPI
  integrations: IntegrationsAPI
  settings: SettingsAPI
  providers: ProviderAPI
  agentRuns: AgentRunAPI
  projects: ProjectAPI
  conversations: ConversationAPI
  terminal: TerminalAPI
  workspaceTools: WorkspaceToolsAPI
  workspace: WorkspaceWindowAPI
}

// Custom APIs for renderer
const api: AppApi = {
  appUpdates: {
    request: async (request) =>
      appUpdateStateSchema.parse(
        await ipcRenderer.invoke('app-updates:request', appUpdateRequestSchema.parse(request))
      ),
    onState: (listener) => {
      const receive = (_event: Electron.IpcRendererEvent, input: unknown): void => {
        const result = appUpdateStateSchema.safeParse(input)
        if (result.success) listener(result.data)
      }
      ipcRenderer.on('app-updates:state', receive)
      return () => ipcRenderer.removeListener('app-updates:state', receive)
    }
  },
  diagnostics: {
    request: async (request) =>
      diagnosticReplySchema.parse(
        await ipcRenderer.invoke('diagnostics:request', diagnosticRequestSchema.parse(request))
      )
  },
  editing: {
    execute: async (action) =>
      ipcRenderer.invoke('editing:execute', editingRequestSchema.parse(action)),
    onContextMenu: (listener) => {
      const receive = (_event: Electron.IpcRendererEvent, input: unknown): void => {
        const result = textContextMenuSchema.nullable().safeParse(input)
        if (result.success) listener(result.data)
      }
      ipcRenderer.on('editing:context-menu', receive)
      return () => ipcRenderer.removeListener('editing:context-menu', receive)
    }
  },
  ideas: {
    request: async (input) =>
      ideaReplySchema.parse(
        await ipcRenderer.invoke('ideas:request', ideaRequestSchema.parse(input))
      ),
    onChanged: (listener) => {
      const receive = (_event: Electron.IpcRendererEvent, input: unknown): void => {
        const result = ideaReplySchema.safeParse(input)
        if (result.success) listener(result.data)
      }
      ipcRenderer.on('ideas:changed', receive)
      return () => ipcRenderer.removeListener('ideas:changed', receive)
    }
  },
  integrations: {
    githubIssues: {
      request: async (request) =>
        githubIssuesReplySchema.parse(
          await ipcRenderer.invoke(
            'integrations:github-issues',
            githubIssuesRequestSchema.parse(request)
          )
        ),
      onChanged: (listener) => {
        ipcRenderer.on('integrations:github-issues-changed', listener)
        return () => ipcRenderer.removeListener('integrations:github-issues-changed', listener)
      }
    },
    clickup: {
      request: async (request) =>
        clickUpReplySchema.parse(
          await ipcRenderer.invoke('integrations:clickup', clickUpRequestSchema.parse(request))
        ),
      onChanged: (listener) => {
        ipcRenderer.on('integrations:clickup-changed', listener)
        return () => ipcRenderer.removeListener('integrations:clickup-changed', listener)
      }
    },
    github: {
      request: async (request) => {
        const input = githubRequestSchema.safeParse(request)
        if (!input.success)
          return {
            ok: false,
            error: 'Invalid GitHub request. Fully restart Cubit to reload its controls, then retry.'
          }
        return githubReplySchema.parse(await ipcRenderer.invoke('integrations:github', input.data))
      }
    }
  },
  settings: {
    request: async (request) =>
      settingsReplySchema.parse(
        await ipcRenderer.invoke('settings:request', settingsRequestSchema.parse(request))
      ),
    onChanged: (listener) => {
      const receive = (_event: Electron.IpcRendererEvent, input: unknown): void => {
        const result = settingsReplySchema.safeParse(input)
        if (result.success) listener(result.data)
      }
      ipcRenderer.on('settings:changed', receive)
      return () => ipcRenderer.removeListener('settings:changed', receive)
    }
  },
  workspaceTools: {
    request: async (request) =>
      workspaceToolReplySchema.parse(
        await ipcRenderer.invoke(
          'workspace-tools:request',
          workspaceToolRequestSchema.parse(request)
        )
      )
  },
  workspace: {
    open: (request) =>
      ipcRenderer.invoke('workspace:open-window', workspaceWindowRequestSchema.parse(request)),
    close: () => ipcRenderer.invoke('workspace:close-window'),
    onCloseRequested: (listener) => {
      const receive = (): void => listener()
      ipcRenderer.on('workspace:close-requested', receive)
      return () => ipcRenderer.removeListener('workspace:close-requested', receive)
    },
    onProjectsChanged: (listener) => {
      const receive = (_event: Electron.IpcRendererEvent, value: unknown): void => {
        const result = projectReplySchema.safeParse(value)
        if (result.success) listener(result.data)
      }
      ipcRenderer.on('workspace:projects-changed', receive)
      return () => ipcRenderer.removeListener('workspace:projects-changed', receive)
    }
  },
  projects: {
    request: async (request) => {
      const input = projectRequestSchema.parse(request)
      return projectReplySchema.parse(await ipcRenderer.invoke('projects:request', input))
    },
    selectRepository: () => ipcRenderer.invoke('projects:selectRepository')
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
    }
  },
  conversations: {
    request: async (request) => {
      const input = conversationRequestSchema.safeParse(request)
      if (!input.success)
        return {
          ok: false,
          error:
            'Invalid Conversation request. Fully restart Cubit to reload its controls, then retry.'
        }
      return conversationReplySchema.parse(
        await ipcRenderer.invoke('conversations:request', input.data)
      )
    },
    onEvent: (listener) => {
      const receive = (_event: Electron.IpcRendererEvent, value: unknown): void => {
        const result = conversationEventSchema.safeParse(value)
        if (result.success) listener(result.data)
      }
      ipcRenderer.on('conversations:event', receive)
      return () => ipcRenderer.removeListener('conversations:event', receive)
    },
    onSkills: (listener) => {
      const receive = (_event: Electron.IpcRendererEvent, value: unknown): void => {
        const result = conversationSkillsEventSchema.safeParse(value)
        if (result.success) listener(result.data)
      }
      ipcRenderer.on('conversations:skills', receive)
      return () => ipcRenderer.removeListener('conversations:skills', receive)
    }
  },
  terminal: {
    request: async (request) => {
      const input = terminalRequestSchema.parse(request)
      return terminalReplySchema.parse(await ipcRenderer.invoke('terminal:request', input))
    },
    onEvent: (listener) => {
      const receive = (_event: Electron.IpcRendererEvent, value: unknown): void => {
        const result = terminalEventSchema.safeParse(value)
        if (result.success) listener(result.data)
      }
      ipcRenderer.on('terminal:event', receive)
      return () => ipcRenderer.removeListener('terminal:event', receive)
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
