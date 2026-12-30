import { basename } from 'node:path'
import type {
  EmittedActivityItem,
  RuntimeCommandAction,
  RuntimeItemStatus
} from '../runtimeMessages.ts'
import type { AcpToolCall } from './openCodeProtocol.ts'

export type OpenCodeToolKind = 'command' | 'fileChange' | 'other'

/** What Cubit knows about one OpenCode tool call, merged from its ACP updates. */
export interface OpenCodeTool {
  id: string
  // OpenCode's tool name (`read`, `bash`, …): the first title, before it turns into a path.
  name: string
  kind: string
  input: Record<string, unknown>
  output: string
  locations: string[]
  // OpenCode lists a directory when `read` is given one.
  directory: boolean
}

const commandTools = new Set(['bash', 'read', 'glob', 'grep', 'list'])
const fileChangeKinds = new Set(['edit', 'delete', 'move'])
const outputMax = 100_000
const commandMax = 10_000

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function clip(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value
}

export function toolKind(tool: Pick<OpenCodeTool, 'name' | 'kind'>): OpenCodeToolKind {
  if (fileChangeKinds.has(tool.kind)) return 'fileChange'
  return commandTools.has(tool.name) || tool.kind === 'execute' ? 'command' : 'other'
}

/** Every path a tool names; a call and its permission request may name them differently. */
export function toolFilePaths({
  input,
  locations
}: Pick<OpenCodeTool, 'input' | 'locations'>): string[] {
  const paths = [text(input.filePath), text(input.filepath), ...locations].filter(Boolean)
  return [...new Set(paths)]
}

/** Every path that a tool only reads. A search names a folder or a single file. */
export function readFilePaths(tool: OpenCodeTool): string[] {
  if (toolKind(tool) === 'fileChange' || (tool.name !== 'read' && tool.name !== 'grep')) return []
  return [...toolFilePaths(tool), text(tool.input.path)].filter(Boolean)
}

function toolFilePath(tool: OpenCodeTool): string {
  return toolFilePaths(tool)[0] ?? ''
}

function outputText(update: AcpToolCall): string {
  const parts = (update.content ?? []).flatMap((part) => {
    const content = (part as { content?: { text?: unknown } }).content
    return typeof content?.text === 'string' ? [content.text] : []
  })
  if (parts.length) return parts.join('\n')
  return text((update.rawOutput as { output?: unknown } | undefined)?.output)
}

/** Folds one ACP `tool_call` or `tool_call_update` into the tool it describes. */
export function mergeTool(tool: OpenCodeTool | undefined, update: AcpToolCall): OpenCodeTool {
  const next: OpenCodeTool = tool ?? {
    id: update.toolCallId,
    name: update.title ?? '',
    kind: '',
    input: {},
    output: '',
    locations: [],
    directory: false
  }
  const display = (update.rawOutput as { metadata?: { display?: { type?: unknown } } } | undefined)
    ?.metadata?.display
  if (display?.type === 'directory') next.directory = true
  if (update.kind) next.kind = update.kind
  // Permission requests carry a different input shape than the tool call, so both are kept.
  if (update.rawInput) next.input = { ...next.input, ...update.rawInput }
  if (update.locations?.length) next.locations = update.locations.map(({ path }) => path)
  const output = outputText(update)
  if (output) next.output = clip(output, outputMax)
  return next
}

function commandTitle(tool: OpenCodeTool): string {
  const { name, input } = tool
  if (name === 'bash' || tool.kind === 'execute') return clip(text(input.command), commandMax)
  const detail =
    name === 'read'
      ? toolFilePath(tool)
      : `${text(input.pattern)}${text(input.path) ? ` in ${text(input.path)}` : ''}`
  return clip(`${name} ${detail}`.trim(), commandMax)
}

/** Codex `commandActions` for a command-like OpenCode tool, used for permission decisions. */
export function commandActions(tool: OpenCodeTool): RuntimeCommandAction[] {
  const command = commandTitle(tool)
  const path = text(tool.input.path) || null
  if (tool.name === 'read' && tool.directory)
    return [{ type: 'listFiles', command, path: toolFilePath(tool) }]
  if (tool.name === 'read') {
    const file = toolFilePath(tool)
    return [{ type: 'read', command, name: basename(file), path: file }]
  }
  if (tool.name === 'glob' || tool.name === 'list') return [{ type: 'listFiles', command, path }]
  if (tool.name === 'grep')
    return [{ type: 'search', command, path, query: text(tool.input.pattern) || null }]
  return [{ type: 'unknown', command }]
}

function fileChangeDiff({ input }: OpenCodeTool): string {
  const lines = (value: string, prefix: string): string[] =>
    value ? value.split('\n').map((line) => `${prefix}${line}`) : []
  return clip(
    [
      ...lines(text(input.oldString), '-'),
      ...lines(text(input.newString) || text(input.content), '+')
    ].join('\n'),
    outputMax
  )
}

/** Translates an OpenCode tool call into the matching Codex app-server Thread item. */
export function toolItem(
  tool: OpenCodeTool,
  cwd: string,
  status: RuntimeItemStatus
): EmittedActivityItem {
  const output = status === 'inProgress' ? undefined : tool.output
  const kind = toolKind(tool)
  if (kind === 'command')
    return {
      id: tool.id,
      type: 'commandExecution',
      command: commandTitle(tool),
      cwd,
      status,
      commandActions: commandActions(tool),
      ...(output === undefined ? {} : { aggregatedOutput: output }),
      exitCode: null
    }
  if (kind === 'fileChange')
    return {
      id: tool.id,
      type: 'fileChange',
      status,
      // Without a known path Cubit asks the user, because it cannot judge the change.
      changes: toolFilePaths(tool).map((path) => ({
        path,
        kind: {
          type: tool.name === 'write' ? 'add' : tool.kind === 'delete' ? 'delete' : 'update'
        },
        diff: fileChangeDiff(tool)
      }))
    }
  return {
    id: tool.id,
    type: 'dynamicToolCall',
    namespace: 'opencode',
    tool: clip(tool.name || 'tool', 200),
    status,
    arguments: tool.input,
    ...(output === undefined ? {} : { contentItems: output, success: status === 'completed' })
  }
}
