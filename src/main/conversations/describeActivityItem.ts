import { isAbsolute, relative, resolve } from 'node:path'
import type { z } from 'zod'
import { conversationTextMax, type ConversationActivity } from '../../shared/conversations.ts'
import {
  permissionCommandMax,
  permissionDiffMax,
  permissionDirectoryMax,
  permissionExplanationMax,
  permissionPathMax,
  permissionPathsMax,
  permissionToolNameMax,
  type PermissionOperation,
  type PermissionOperationPath
} from '../../shared/permissionOperation.ts'
import type { RuntimeActivityItem, runtimeMessageSchema } from '../providers/runtimeMessages.ts'
import { isInsideWorkspace } from '../repository/isInsideWorkspace.ts'

export type ActivityDescription = Pick<
  ConversationActivity,
  'type' | 'status' | 'title' | 'detail' | 'exitCode' | 'permissionOperation' | 'permissionDecision'
>

export type ApprovalRequest = Extract<
  z.infer<typeof runtimeMessageSchema>,
  { id: string | number; params: { turnId: string } }
>

/** Words a runtime item for the user. `progress` is what a running tool reported so far. */
export function describeActivityItem(
  item: RuntimeActivityItem,
  completed: boolean,
  progress: string | undefined
): ActivityDescription {
  switch (item.type) {
    case 'commandExecution':
      return {
        type: 'command',
        status: item.status,
        title: item.command,
        detail: item.aggregatedOutput ?? '',
        ...(item.exitCode !== undefined ? { exitCode: item.exitCode } : {})
      }
    case 'fileChange':
      return {
        type: 'fileChange',
        status: item.status,
        title: 'File change',
        detail: item.changes
          .map(({ path, kind, diff }) => `${path} (${kind.type})${diff ? `\n${diff}` : ''}`)
          .join('\n')
      }
    case 'reasoning':
      return {
        type: 'reasoning',
        status: completed ? 'completed' : 'inProgress',
        title: 'Reasoning summary',
        detail: item.summary.join('\n')
      }
    case 'mcpToolCall': {
      const detail = item.error?.message ?? stringifyDetail(item.result ?? item.arguments)
      return {
        type: 'tool',
        status: item.status,
        title: `${item.server}: ${item.tool}`,
        detail: progress ? `${progress}\n${detail}` : detail
      }
    }
    default:
      return {
        type: 'tool',
        status: item.status,
        title: item.tool,
        detail: stringifyDetail(item.contentItems ?? item.arguments)
      }
  }
}

export function stringifyDetail(value: unknown): string {
  return value === undefined ? '' : JSON.stringify(value, null, 2).slice(0, conversationTextMax)
}

/** Extracts every target path (including move destinations) from a fileChange item. */
export function fileChangePaths(item: RuntimeActivityItem | undefined): string[] {
  if (item?.type !== 'fileChange') return []
  return item.changes.flatMap(({ path, kind }) =>
    [path.trim(), kind.move_path?.trim() ?? ''].filter(Boolean)
  )
}

function toOperationPath(
  workspace: string,
  baseDirectory: string,
  rawPath: string
): PermissionOperationPath {
  const resolvedTarget = resolve(baseDirectory, rawPath)
  const resolvedWorkspace = resolve(workspace)
  const rel = relative(resolvedWorkspace, resolvedTarget)
  const path = !rel ? '.' : isAbsolute(rel) ? rel : rel.replaceAll('\\', '/')
  return {
    path: path.slice(0, permissionPathMax),
    outsideWorkspace: !isInsideWorkspace(workspace, resolvedTarget)
  }
}

function dedupePaths(entries: PermissionOperationPath[]): PermissionOperationPath[] {
  const seen = new Map<string, PermissionOperationPath>()
  for (const entry of entries) {
    const existing = seen.get(entry.path)
    if (!existing) seen.set(entry.path, entry)
    else if (entry.outsideWorkspace && !existing.outsideWorkspace)
      seen.set(entry.path, { ...existing, outsideWorkspace: true })
  }
  return [...seen.values()]
}

function buildProposedChangeDiff(
  workspace: string,
  changes: Extract<RuntimeActivityItem, { type: 'fileChange' }>['changes']
): string | undefined {
  const sections: string[] = []
  for (const { path, diff } of changes) {
    const trimmed = diff?.trimEnd()
    if (!trimmed) continue
    if (trimmed.startsWith('diff --git ')) {
      sections.push(trimmed)
    } else {
      const display = path.trim() ? toOperationPath(workspace, workspace, path.trim()).path : 'file'
      sections.push(`diff --git a/${display} b/${display}\n${trimmed}`)
    }
  }
  if (!sections.length) return undefined
  return sections.join('\n').slice(0, permissionDiffMax)
}

/** Builds a structured permission operation from the request and its announced item. */
export function describePermissionOperation(
  workspace: string,
  request: ApprovalRequest,
  announced?: RuntimeActivityItem
): PermissionOperation {
  const { method, params } = request
  const explanation = params.reason?.trim().slice(0, permissionExplanationMax) || undefined

  if (method === 'item/commandExecution/requestApproval') {
    const announcedCommand = announced?.type === 'commandExecution' ? announced : undefined
    const actions = params.commandActions?.length
      ? params.commandActions
      : (announcedCommand?.commandActions ?? [])
    const rawCwd = params.cwd?.trim() || announcedCommand?.cwd?.trim() || undefined
    const resolvedCwd = rawCwd ? resolve(workspace, rawCwd) : undefined
    const actionCommands = [
      ...new Set(actions.map((action) => action.command.trim()).filter(Boolean))
    ]
    const command =
      params.command?.trim() ||
      announcedCommand?.command.trim() ||
      (actionCommands.length ? actionCommands.join(' && ') : undefined)
    const baseDir = resolvedCwd ?? resolve(workspace)
    const readOnlyActions =
      actions.length > 0 && actions.every((action) => action.type !== 'unknown')
    const readPaths = readOnlyActions
      ? dedupePaths(
          actions.map((action) => toOperationPath(workspace, baseDir, action.path?.trim() || '.'))
        )
      : []
    if (readOnlyActions && readPaths.some((entry) => entry.outsideWorkspace)) {
      return {
        kind: 'readOutsideWorkspace',
        ...(command ? { command: command.slice(0, permissionCommandMax) } : {}),
        directory: baseDir.slice(0, permissionDirectoryMax),
        paths: readPaths.slice(0, permissionPathsMax),
        ...(explanation ? { explanation } : {})
      }
    }
    const directory = command ? baseDir : resolvedCwd
    return {
      kind: 'command',
      ...(command ? { command: command.slice(0, permissionCommandMax) } : {}),
      ...(directory ? { directory: directory.slice(0, permissionDirectoryMax) } : {}),
      ...(explanation ? { explanation } : {})
    }
  }

  if (method === 'item/fileChange/requestApproval') {
    const announcedFileChange = announced?.type === 'fileChange' ? announced : undefined
    const paths = dedupePaths(
      fileChangePaths(announcedFileChange).map((targetPath) =>
        toOperationPath(workspace, workspace, targetPath)
      )
    )
    const grantRoot = params.grantRoot?.trim()
    if (grantRoot) {
      const grantEntry = toOperationPath(workspace, workspace, grantRoot)
      if (!paths.length || (grantEntry.outsideWorkspace && !paths.some((p) => p.outsideWorkspace)))
        paths.push(grantEntry)
    }
    const diff = announcedFileChange
      ? buildProposedChangeDiff(workspace, announcedFileChange.changes)
      : undefined
    return {
      kind: 'fileChange',
      ...(paths.length ? { directory: resolve(workspace).slice(0, permissionDirectoryMax) } : {}),
      ...(paths.length ? { paths: paths.slice(0, permissionPathsMax) } : {}),
      ...(paths.length && diff ? { proposedChange: { diff } } : {}),
      ...(explanation ? { explanation } : {})
    }
  }

  const fsPermissions = params.permissions?.fileSystem
  const readList = fsPermissions?.read?.map((p) => p.trim()).filter(Boolean) ?? []
  const writeList = fsPermissions?.write?.map((p) => p.trim()).filter(Boolean) ?? []
  if (writeList.length) {
    const paths = dedupePaths(writeList.map((p) => toOperationPath(workspace, workspace, p)))
    return {
      kind: 'fileChange',
      directory: resolve(workspace).slice(0, permissionDirectoryMax),
      paths: paths.slice(0, permissionPathsMax),
      ...(explanation ? { explanation } : {})
    }
  }
  if (readList.length) {
    const paths = dedupePaths(readList.map((p) => toOperationPath(workspace, workspace, p)))
    const outside = paths.some((p) => p.outsideWorkspace)
    return {
      kind: outside ? 'readOutsideWorkspace' : 'tool',
      ...(!outside ? { toolName: 'Read files' } : {}),
      directory: resolve(workspace).slice(0, permissionDirectoryMax),
      paths: paths.slice(0, permissionPathsMax),
      ...(explanation ? { explanation } : {})
    }
  }
  const toolName =
    announced?.type === 'mcpToolCall'
      ? `${announced.server}: ${announced.tool}`.trim()
      : announced?.type === 'dynamicToolCall'
        ? announced.tool.trim()
        : undefined
  return {
    kind: 'tool',
    ...(toolName ? { toolName: toolName.slice(0, permissionToolNameMax) } : {}),
    ...(toolName ? { directory: resolve(workspace).slice(0, permissionDirectoryMax) } : {}),
    ...(explanation ? { explanation } : {})
  }
}
