import { basename } from 'node:path'
import { isInsideWorkspace, type RuntimeSandbox } from '../runtimeProtocol.ts'
import type { AcpPermissionRequest, AcpToolCallUpdate } from './antigravityProtocol.ts'

export type AntigravityItemStatus = 'inProgress' | 'completed' | 'failed' | 'declined'
export type AntigravitySandbox = RuntimeSandbox
export { isInsideWorkspace }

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

export function mapAcpToolStatus(
  status: string | undefined,
  declined: boolean
): AntigravityItemStatus {
  if (declined) return 'declined'
  if (status === 'completed') return 'completed'
  if (status === 'failed' || status === 'cancelled' || status === 'error') return 'failed'
  return 'inProgress'
}

const pathInputKeys = [
  'TargetFile',
  'file_path',
  'AbsolutePath',
  'Path',
  'path',
  'DirectoryPath',
  'SearchDirectory',
  'SearchPath',
  'Cwd',
  'cwd',
  'WorkingDirectory',
  'workingDir'
] as const

const fileInputKeys = ['TargetFile', 'file_path', 'AbsolutePath', 'Path', 'path'] as const
const listFilesTitlePattern =
  /\b(?:list_dir|list\s+dir(?:ectory)?|list\s+files|find_by_name|find\s+files|glob)\b/i

function extractPaths(
  locations: AcpToolCallUpdate['locations'],
  rawInput: Record<string, unknown> | undefined
): string[] {
  const paths: string[] = []
  for (const location of locations ?? []) {
    if (location.path) paths.push(location.path)
  }
  for (const key of pathInputKeys) {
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
  const query = firstString(tool.rawInput, ['Query', 'query', 'pattern', 'Pattern']) || null
  const isDirectoryListing =
    listFilesTitlePattern.test(tool.title) ||
    (tool.kind === 'search' && !query) ||
    (tool.kind === 'read' &&
      Boolean(firstString(tool.rawInput, ['DirectoryPath', 'SearchDirectory'])) &&
      !firstString(tool.rawInput, fileInputKeys))
  if (isDirectoryListing && (tool.kind === 'search' || tool.kind === 'read')) {
    return [{ type: 'listFiles', command, path: path || null }]
  }
  if (tool.kind === 'read' && path) return [{ type: 'read', command, name: basename(path), path }]
  if (tool.kind === 'search') {
    return [{ type: 'search', command, path: path || null, query }]
  }
  return [{ type: 'unknown', command }]
}

/** Builds a tracked tool snapshot for a permission request, merging any prior tool_call metadata. */
export function permissionToolCall(
  previous: TrackedAcpToolCall | undefined,
  request: AcpPermissionRequest
): TrackedAcpToolCall {
  return mergeAcpToolCall(
    previous,
    {
      sessionUpdate: 'tool_call_update',
      toolCallId: request.toolCall.toolCallId,
      title: request.toolCall.title,
      kind: request.toolCall.kind,
      status: request.toolCall.status,
      rawInput: request.toolCall.rawInput,
      locations: request.toolCall.locations
    },
    false
  )
}

export function extractToolCwd(tool: TrackedAcpToolCall, fallbackCwd: string): string {
  return firstString(tool.rawInput, ['Cwd', 'cwd', 'WorkingDirectory', 'workingDir']) || fallbackCwd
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
    return {
      id: tool.toolCallId,
      type: 'commandExecution',
      command: extractCommandLine(tool),
      cwd: extractToolCwd(tool, cwd),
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
  cwd: string,
  previous?: TrackedAcpToolCall
): boolean {
  const paths = extractPaths(request.toolCall.locations, asRecord(request.toolCall.rawInput))
  return [...(previous?.locations ?? []), ...paths].some(
    (targetPath) => !isInsideWorkspace(cwd, targetPath)
  )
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
