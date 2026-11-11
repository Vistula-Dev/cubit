import { basename, isAbsolute, relative, resolve } from 'node:path'
import type { ClaudeToolResultBlock, ClaudeToolUseBlock } from './claudeCodeProtocol.ts'

export type ClaudeItemStatus = 'inProgress' | 'completed' | 'failed' | 'declined'
export type ClaudeToolKind = 'command' | 'fileChange' | 'other'

const commandTools = new Set(['Bash', 'PowerShell', 'Read', 'Glob', 'Grep'])
const fileChangeTools = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit'])
// Internal plumbing of Claude Code that has no user-facing activity.
const hiddenTools = new Set(['StructuredOutput'])
const outputMax = 100_000
const commandMax = 10_000

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function clip(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value
}

export function toolKind(name: string): ClaudeToolKind {
  return commandTools.has(name) ? 'command' : fileChangeTools.has(name) ? 'fileChange' : 'other'
}

export function isHiddenTool(name: string): boolean {
  return hiddenTools.has(name)
}

export function toolFilePath(block: Pick<ClaudeToolUseBlock, 'input'>): string {
  return text(block.input.file_path) || text(block.input.notebook_path)
}

export function isInside(cwd: string, path: string): boolean {
  const fromRoot = relative(resolve(cwd), resolve(cwd, path))
  return !fromRoot.startsWith('..') && !isAbsolute(fromRoot)
}

/** Codex `commandActions` for a command-like Claude Code tool, used for permission decisions. */
export function commandActions(block: Pick<ClaudeToolUseBlock, 'name' | 'input'>): object[] {
  const command = commandTitle(block)
  if (block.name === 'Read') {
    const path = toolFilePath(block)
    return [{ type: 'read', command, name: basename(path), path }]
  }
  if (block.name === 'Glob')
    return [{ type: 'listFiles', command, path: text(block.input.path) || null }]
  if (block.name === 'Grep')
    return [
      {
        type: 'search',
        command,
        path: text(block.input.path) || null,
        query: text(block.input.pattern) || null
      }
    ]
  return [{ type: 'unknown', command }]
}

function commandTitle({ name, input }: Pick<ClaudeToolUseBlock, 'name' | 'input'>): string {
  const detail =
    name === 'Bash' || name === 'PowerShell'
      ? text(input.command)
      : name === 'Read'
        ? text(input.file_path)
        : `${text(input.pattern)}${text(input.path) ? ` in ${text(input.path)}` : ''}`
  return clip(name === 'Bash' || name === 'PowerShell' ? detail : `${name} ${detail}`, commandMax)
}

function fileChangeDiff({ name, input }: ClaudeToolUseBlock): string {
  const lines = (value: string, prefix: string): string[] =>
    value ? value.split('\n').map((line) => `${prefix}${line}`) : []
  if (name === 'Write') return clip(lines(text(input.content), '+').join('\n'), outputMax)
  if (name === 'NotebookEdit') return clip(lines(text(input.new_source), '+').join('\n'), outputMax)
  const edits =
    name === 'MultiEdit' && Array.isArray(input.edits)
      ? (input.edits as Array<Record<string, unknown>>)
      : [input]
  return clip(
    edits
      .flatMap((edit) => [
        ...lines(text(edit.old_string), '-'),
        ...lines(text(edit.new_string), '+')
      ])
      .join('\n'),
    outputMax
  )
}

export function toolResultText(result: ClaudeToolResultBlock | undefined): string {
  const content = result?.content
  const value =
    typeof content === 'string'
      ? content
      : (content ?? []).map((part) => part.text ?? '').join('\n')
  return clip(value, outputMax)
}

/** Translates a Claude Code tool use into the matching Codex app-server Thread item. */
export function toolItem(
  block: ClaudeToolUseBlock,
  cwd: string,
  status: ClaudeItemStatus,
  result?: ClaudeToolResultBlock
): Record<string, unknown> | null {
  if (isHiddenTool(block.name)) return null
  const output = result ? toolResultText(result) : undefined
  const kind = toolKind(block.name)
  if (kind === 'command')
    return {
      id: block.id,
      type: 'commandExecution',
      command: commandTitle(block),
      cwd,
      status,
      commandActions: commandActions(block),
      ...(output === undefined ? {} : { aggregatedOutput: output }),
      exitCode: null
    }
  if (kind === 'fileChange')
    return {
      id: block.id,
      type: 'fileChange',
      status,
      changes: [
        {
          path: toolFilePath(block),
          kind: block.name === 'Write' ? 'add' : 'update',
          diff: fileChangeDiff(block)
        }
      ]
    }
  const mcp = block.name.match(/^mcp__(.+?)__(.+)$/)
  if (mcp)
    return {
      id: block.id,
      type: 'mcpToolCall',
      server: clip(mcp[1], 200),
      tool: clip(mcp[2], 200),
      status,
      arguments: block.input,
      ...(output === undefined
        ? {}
        : status === 'failed'
          ? { error: { message: clip(output, commandMax) } }
          : { result: output })
    }
  return {
    id: block.id,
    type: 'dynamicToolCall',
    namespace: 'claude',
    tool: block.name,
    status,
    arguments: block.input,
    ...(output === undefined ? {} : { contentItems: output, success: status === 'completed' })
  }
}
