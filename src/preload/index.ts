import { contextBridge, ipcRenderer } from 'electron'
import { z } from 'zod'
import type { AppApi } from '../shared/appApi'
import { appUpdateRequestSchema, appUpdateStateSchema } from '../shared/appUpdates'
import {
  conversationEventSchema,
  conversationReplySchema,
  conversationRequestSchema,
  conversationSkillsEventSchema
} from '../shared/conversations'
import { diagnosticReplySchema, diagnosticRequestSchema } from '../shared/diagnostics'
import { editingRequestSchema, textContextMenuSchema } from '../shared/editing'
import { ideaReplySchema, ideaRequestSchema } from '../shared/ideas'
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
import { providerReplySchema, providerRequestSchema } from '../shared/providers'
import { settingsReplySchema, settingsRequestSchema } from '../shared/settings'
import { terminalEventSchema, terminalReplySchema, terminalRequestSchema } from '../shared/terminal'
import {
  workspaceWindowReplySchema,
  workspaceWindowRequestSchema
} from '../shared/workspaceWindows'
import { workspaceToolReplySchema, workspaceToolRequestSchema } from '../shared/workspaceTools'

/** Calls a channel that answers with its current state even when the request failed. */
async function invoke<Reply>(
  channel: string,
  request: z.ZodType,
  reply: z.ZodType<Reply>,
  input: unknown
): Promise<Reply> {
  return reply.parse(await ipcRenderer.invoke(channel, request.parse(input)))
}

/** Calls a channel that reports failures in its reply, so an invalid request does too. */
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
    request: (request) =>
      invoke('app-updates:request', appUpdateRequestSchema, appUpdateStateSchema, request),
    onState: (listener) => listen('app-updates:state', appUpdateStateSchema, listener)
  },
  diagnostics: {
    request: (request) =>
      invoke('diagnostics:request', diagnosticRequestSchema, diagnosticReplySchema, request)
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
    request: (request) =>
      invoke('settings:request', settingsRequestSchema, settingsReplySchema, request),
    onChanged: (listener) => listen('settings:changed', settingsReplySchema, listener)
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
        workspaceWindowRequestSchema,
        workspaceWindowReplySchema,
        request
      ),
    close: async () =>
      workspaceWindowReplySchema.parse(await ipcRenderer.invoke('workspace:close-window')),
    onCloseRequested: (listener) =>
      listen('workspace:close-requested', signalSchema, () => listener()),
    onProjectsChanged: (listener) =>
      listen('workspace:projects-changed', projectReplySchema({ action: 'state' }), listener)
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
        .parse(await ipcRenderer.invoke('projects:select-repository'))
  },
  providers: {
    request: (request) =>
      invoke('providers:request', providerRequestSchema, providerReplySchema, request)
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
