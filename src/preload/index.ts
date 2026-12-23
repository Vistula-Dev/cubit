import { contextBridge, ipcRenderer } from 'electron'
import { z } from 'zod'
import type { AppApi } from '../shared/appApi'
import { appUpdateReplySchema, appUpdateStateSchema } from '../shared/appUpdates'
import {
  conversationEventSchema,
  conversationStreamEventSchema,
  conversationReplySchema,
  conversationRequestSchema,
  conversationSkillsEventSchema
} from '../shared/conversations'
import { diagnosticReplySchema } from '../shared/diagnostics'
import { editingRequestSchema, textContextMenuSchema } from '../shared/editing'
import { ideaReplySchema, ideaRequestSchema } from '../shared/ideas/ideas'
import {
  clickUpReplySchema,
  clickUpRequestSchema,
  type ClickUpAPI,
  type ClickUpRequest
} from '../shared/integrations/clickup/contracts'
import { githubReplySchema, githubRequestSchema } from '../shared/integrations/github/contracts'
import {
  githubIssuesReplySchema,
  githubIssuesRequestSchema,
  type GitHubIssuesAPI,
  type GitHubIssuesRequest
} from '../shared/integrations/github/issues'
import { projectReplySchema, projectRequestSchema } from '../shared/projects'
import { performanceReplySchema } from '../shared/performance'
import { providerReplySchema } from '../shared/providers'
import { settingsReplySchema } from '../shared/settings'
import { terminalEventSchema, terminalReplySchema, terminalRequestSchema } from '../shared/terminal'
import {
  workbenchWindowReplySchema,
  workbenchWindowRequestSchema
} from '../shared/workbenchWindows'
import { workspaceToolReplySchema, workspaceToolRequestSchema } from '../shared/workspaceTools'

/** Calls a channel that answers every request, even an invalid one, with its current state. */
async function invoke<Reply>(
  channel: string,
  reply: z.ZodType<Reply>,
  input: unknown
): Promise<Reply> {
  return reply.parse(await ipcRenderer.invoke(channel, input))
}

/** Calls a channel that has no state to answer with, so an invalid request never reaches it. */
async function ask<Reply>(
  channel: string,
  subject: string,
  request: z.ZodType,
  reply: z.ZodType<Reply>,
  input: unknown
): Promise<Reply> {
  const parsed = request.safeParse(input)
  if (!parsed.success)
    return reply.parse({
      ok: false,
      error: `Invalid ${subject} request. Fully restart Cubit to reload its controls, then retry.`
    })
  return reply.parse(await ipcRenderer.invoke(channel, parsed.data))
}

/** Passes each valid event of a channel to the listener until the returned function is called. */
function listen<Event>(
  channel: string,
  schema: z.ZodType<Event>,
  listener: (event: Event) => void
): () => void {
  const receive = (_event: Electron.IpcRendererEvent, input: unknown): void => {
    const result = schema.safeParse(input)
    if (result.success) listener(result.data)
  }
  ipcRenderer.on(channel, receive)
  return () => ipcRenderer.removeListener(channel, receive)
}

const signalSchema = z.unknown()

const api: AppApi = {
  appUpdates: {
    request: (request) => invoke('app-updates:request', appUpdateReplySchema, request),
    onState: (listener) => listen('app-updates:state', appUpdateStateSchema, listener)
  },
  diagnostics: {
    request: (request) => invoke('diagnostics:request', diagnosticReplySchema, request)
  },
  editing: {
    execute: async (request) =>
      ipcRenderer.invoke('editing:execute', editingRequestSchema.parse(request)),
    onContextMenu: (listener) =>
      listen('editing:context-menu', textContextMenuSchema.nullable(), listener)
  },
  ideas: {
    request: (request) =>
      ask('ideas:request', 'Idea', ideaRequestSchema, ideaReplySchema(request), request),
    onChanged: (listener) => listen('ideas:changed', ideaReplySchema({ action: 'state' }), listener)
  },
  integrations: {
    githubIssues: {
      request: ((request: GitHubIssuesRequest) =>
        ask(
          'integrations:github-issues',
          'GitHub Issues',
          githubIssuesRequestSchema,
          githubIssuesReplySchema(request),
          request
        )) as GitHubIssuesAPI['request'],
      onChanged: (listener) =>
        listen('integrations:github-issues-changed', signalSchema, () => listener())
    },
    clickup: {
      request: ((request: ClickUpRequest) =>
        ask(
          'integrations:clickup',
          'ClickUp',
          clickUpRequestSchema,
          clickUpReplySchema(request),
          request
        )) as ClickUpAPI['request'],
      onChanged: (listener) =>
        listen('integrations:clickup-changed', signalSchema, () => listener())
    },
    github: {
      request: (request) =>
        ask(
          'integrations:github',
          'GitHub',
          githubRequestSchema,
          githubReplySchema(request),
          request
        ),
      onChanged: (listener) => listen('integrations:github-changed', signalSchema, () => listener())
    }
  },
  settings: {
    request: (request) => invoke('settings:request', settingsReplySchema, request),
    onChanged: (listener) => listen('settings:changed', settingsReplySchema, listener)
  },
  performance: {
    request: (request) => invoke('performance:request', performanceReplySchema, request)
  },
  workspaceTools: {
    request: (request) =>
      ask(
        'workspace-tools:request',
        'Workspace',
        workspaceToolRequestSchema,
        workspaceToolReplySchema(request),
        request
      )
  },
  workspace: {
    open: (request) =>
      ask(
        'workspace:open-window',
        'Workspace window',
        workbenchWindowRequestSchema,
        workbenchWindowReplySchema,
        request
      ),
    close: async () =>
      workbenchWindowReplySchema.parse(await ipcRenderer.invoke('workspace:close-window')),
    onCloseRequested: (listener) =>
      listen('workspace:close-requested', signalSchema, () => listener())
  },
  projects: {
    request: (request) =>
      ask(
        'projects:request',
        'Project',
        projectRequestSchema,
        projectReplySchema(request),
        request
      ),
    selectRepository: async () =>
      z
        .string()
        .nullable()
        .parse(await ipcRenderer.invoke('projects:select-repository')),
    onChanged: (listener) =>
      listen('projects:changed', projectReplySchema({ action: 'state' }), listener)
  },
  providers: {
    request: (request) => invoke('providers:request', providerReplySchema, request)
  },
  conversations: {
    request: (request) =>
      ask(
        'conversations:request',
        'Conversation',
        conversationRequestSchema,
        conversationReplySchema(request),
        request
      ),
    onEvent: (listener) => listen('conversations:event', conversationEventSchema, listener),
    onStream: (listener) => listen('conversations:stream', conversationStreamEventSchema, listener),
    onSkills: (listener) => listen('conversations:skills', conversationSkillsEventSchema, listener)
  },
  terminal: {
    request: (request) =>
      ask(
        'terminal:request',
        'Terminal',
        terminalRequestSchema,
        terminalReplySchema(request),
        request
      ),
    onEvent: (listener) => listen('terminal:event', terminalEventSchema, listener)
  }
}

contextBridge.exposeInMainWorld('api', api)
