import { basename, isAbsolute, relative, resolve } from 'node:path'
import type { AcpPermissionRequest, AcpToolCallUpdate } from './antigravityProtocol.ts'

export type AntigravityItemStatus = 'inProgress' | 'completed' | 'failed' | 'declined'
export type AntigravitySandbox = 'read-only' | 'workspace-write' | 'danger-full-access'

export interface TrackedAcpToolCall {
  toolCallId: string
  title: string
  kind: string
  status: AntigravityItemStatus
  rawInput?: Record<string, unknown>
  rawOutput?: unknown
  locations: string[]
  content?: unknown[]
  isMcp: boolean
}

const outputMax = 100_000
const commandMax = 10_000

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function firstString(record: Record<string, unknown> | undefined, keys: readonly string[]): string {
  if (!record) return ''
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string' && value.trim()) return value
  }
  return ''
}

function firstInt(
  record: Record<string, unknown> | undefined,
  keys: readonly string[]
): number | null {
  if (!record) return null
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'number' && Number.isInteger(value)) return value
  }
  return null
}

function clip(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value
}

export function isInsideWorkspace(cwd: string, targetPath: string): boolean {
  const fromRoot = relative(resolve(cwd), resolve(cwd, targetPath))
  return !fromRoot.startsWith('..') && !isAbsolute(fromRoot)
}

export function mapAcpToolStatus(
  status: string | undefined,
  declined: boolean
): AntigravityItemStatus {
  if (declined) return 'declined'
  if (status === 'completed') return 'completed'
  if (status === 'failed' || status === 'cancelled' || status === 'error') return 'failed'
  return 'inProgress'
}

function extractPaths(
  locations: AcpToolCallUpdate['locations'],
  rawInput: Record<string, unknown> | undefined
): string[] {
  const paths: string[] = []
  for (const location of locations ?? []) {
    if (location.path) paths.push(location.path)
  }
  for (const key of ['TargetFile', 'file_path', 'AbsolutePath', 'Path', 'path', 'DirectoryPath']) {
    const value = rawInput?.[key]
    if (typeof value === 'string' && value.trim() && !paths.includes(value)) paths.push(value)
  }
  return paths
}

export function mergeAcpToolCall(
  previous: TrackedAcpToolCall | undefined,
  update: AcpToolCallUpdate,
  declined: boolean
): TrackedAcpToolCall {
  const rawInput = asRecord(update.rawInput) ?? previous?.rawInput
  const locations = extractPaths(update.locations, rawInput)
  const mergedLocations = locations.length ? locations : (previous?.locations ?? [])
  const title = update.title?.trim() || previous?.title || update.toolCallId
  const kind = update.kind || previous?.kind || 'other'
  const isMcp =
    previous?.isMcp ||
    update._meta?.is_mcp_tool_call === true ||
    /^Run mcp_/i.test(title) ||
    /^MCP Tool /i.test(title)
  return {
    toolCallId: update.toolCallId,
    title,
    kind,
    status: mapAcpToolStatus(update.status, declined),
    rawInput,
    rawOutput: update.rawOutput !== undefined ? update.rawOutput : previous?.rawOutput,
    locations: mergedLocations,
    content: update.content ?? previous?.content,
    isMcp
  }
}

export function extractCommandLine(tool: TrackedAcpToolCall): string {
  const command = firstString(tool.rawInput, [
    'CommandLine',
    'command',
    'commandLine',
    'command_line'
  ])
  if (command) return clip(command, commandMax)
  const path = tool.locations[0]
  return clip(path ? `${tool.title} ${path}` : tool.title, commandMax)
}

export function extractCommandActions(tool: TrackedAcpToolCall): object[] {
  const command = extractCommandLine(tool)
  const path = tool.locations[0] ?? ''
  if (tool.kind === 'read' && path) return [{ type: 'read', command, name: basename(path), path }]
  if (tool.kind === 'search') {
    const query = firstString(tool.rawInput, ['Query', 'query', 'pattern', 'Pattern']) || null
    return [{ type: 'search', command, path: path || null, query }]
  }
  return [{ type: 'unknown', command }]
}

function extractOutputText(tool: TrackedAcpToolCall): string | undefined {
  if (typeof tool.rawOutput === 'string') return clip(tool.rawOutput, outputMax)
  const record = asRecord(tool.rawOutput)
  const combined = firstString(record, ['combinedOutput', 'combined_output', 'formatted_output'])
  if (combined) return clip(combined, outputMax)
  if (tool.content?.length) {
    const parts: string[] = []
    for (const block of tool.content) {
      const entry = asRecord(block)
      if (!entry) continue
      const inner = asRecord(entry.content)
      if (entry.type === 'content' && inner?.type === 'text' && typeof inner.text === 'string')
        parts.push(inner.text)
      else if (entry.type === 'text' && typeof entry.text === 'string') parts.push(entry.text)
    }
    if (parts.length) return clip(parts.join('\n'), outputMax)
  }
  return undefined
}

function extractFileChanges(
  tool: TrackedAcpToolCall
): Array<{ path: string; kind: string; diff?: string }> {
  const changes: Array<{ path: string; kind: string; diff?: string }> = []
  for (const block of tool.content ?? []) {
    const entry = asRecord(block)
    if (entry?.type !== 'diff' || typeof entry.path !== 'string') continue
    const oldText = typeof entry.oldText === 'string' ? entry.oldText : ''
    const newText = typeof entry.newText === 'string' ? entry.newText : ''
    const lines = (value: string, prefix: string): string[] =>
      value ? value.split('\n').map((line) => `${prefix}${line}`) : []
    const diff = clip([...lines(oldText, '-'), ...lines(newText, '+')].join('\n'), outputMax)
    changes.push({
      path: entry.path,
      kind: oldText ? 'update' : 'add',
      ...(diff ? { diff } : {})
    })
  }
  if (changes.length) return changes
  const kind = tool.kind === 'delete' ? 'delete' : 'update'
  return (tool.locations.length ? tool.locations : [tool.title]).map((path) => ({ path, kind }))
}

/** Translates an ACP tool call into the matching Codex app-server Thread item. */
export function acpToolItem(tool: TrackedAcpToolCall, cwd: string): Record<string, unknown> {
  const output = extractOutputText(tool)
  const outputRecord = asRecord(tool.rawOutput)
  if (tool.kind === 'execute' || tool.kind === 'read' || tool.kind === 'search') {
    const toolCwd = firstString(tool.rawInput, ['Cwd', 'cwd', 'WorkingDirectory', 'workingDir'])
    return {
      id: tool.toolCallId,
      type: 'commandExecution',
      command: extractCommandLine(tool),
      cwd: toolCwd || cwd,
      status: tool.status,
      commandActions: extractCommandActions(tool),
      ...(output === undefined ? {} : { aggregatedOutput: output }),
      exitCode: firstInt(outputRecord, ['exitCode', 'exit_code'])
    }
  }
  if (tool.kind === 'edit' || tool.kind === 'delete' || tool.kind === 'move') {
    return {
      id: tool.toolCallId,
      type: 'fileChange',
      status: tool.status,
      changes: extractFileChanges(tool)
    }
  }
  if (tool.isMcp) {
    const server = firstString(tool.rawInput, ['ServerName', 'server']) || 'mcp'
    const name = firstString(tool.rawInput, ['ToolName', 'tool']) || tool.title
    return {
      id: tool.toolCallId,
      type: 'mcpToolCall',
      server: clip(server, 200),
      tool: clip(name, 200),
      status: tool.status,
      arguments: tool.rawInput ?? {},
      ...(output === undefined
        ? {}
        : tool.status === 'failed'
          ? { error: { message: clip(output, commandMax) } }
          : { result: output })
    }
  }
  return {
    id: tool.toolCallId,
    type: 'dynamicToolCall',
    namespace: 'antigravity',
    tool: clip(tool.title, 200),
    status: tool.status,
    arguments: tool.rawInput ?? {},
    ...(output === undefined ? {} : { contentItems: output, success: tool.status === 'completed' })
  }
}

export function isReadOnlyAcpKind(kind: string | undefined): boolean {
  return kind === 'read' || kind === 'search' || kind === 'think'
}

export function permissionPathsOutsideWorkspace(
  request: AcpPermissionRequest,
  cwd: string
): boolean {
  const paths = extractPaths(request.toolCall.locations, asRecord(request.toolCall.rawInput))
  return paths.some((targetPath) => !isInsideWorkspace(cwd, targetPath))
}

export function acpPermissionOutcome(
  request: AcpPermissionRequest,
  allow: boolean
): { outcome: { outcome: 'selected'; optionId: string } | { outcome: 'cancelled' } } {
  if (allow) {
    const option =
      request.options.find((entry) => entry.kind === 'allow_once') ??
      request.options.find((entry) => entry.kind === 'allow_always') ??
      request.options[0]
    if (option) return { outcome: { outcome: 'selected', optionId: option.optionId } }
  } else {
    const reject = request.options.find((entry) => entry.kind === 'reject_once')
    if (reject) return { outcome: { outcome: 'selected', optionId: reject.optionId } }
  }
  return { outcome: { outcome: 'cancelled' } }
}
