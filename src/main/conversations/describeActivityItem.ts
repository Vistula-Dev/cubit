import { isAbsolute, relative, resolve } from 'node:path'
import type { z } from 'zod'
import { conversationTextMax, type ConversationActivity } from '../../shared/conversations.ts'
import type {
  PermissionOperation,
  PermissionOperationPath
} from '../../shared/permissionOperation.ts'
import type { RuntimeActivityItem, runtimeMessageSchema } from '../providers/runtimeMessages.ts'
import { isInsideWorkspace } from '../repository/isInsideWorkspace.ts'

export type ActivityDescription = Pick<
  ConversationActivity,
  'type' | 'status' | 'title' | 'detail' | 'exitCode' | 'permissionOperation' | 'permissionDecision'
>

export type PermissionApprovalRequest = Extract<
  z.infer<typeof runtimeMessageSchema>,
  { id: string | number; params: { turnId: string } }
>

export interface AnnouncedActivityItem {
  item: RuntimeActivityItem
  activityId: string | null
}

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
    path: path.slice(0, 10_000),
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
  return sections.join('\n').slice(0, conversationTextMax)
}

/** Builds a structured permission operation from the request and its announced item. */
export function describePermissionOperation(
  workspace: string,
  request: PermissionApprovalRequest,
  announced?: AnnouncedActivityItem
): PermissionOperation {
  const { method, params } = request
  const explanation = params.reason?.trim().slice(0, 10_000) || undefined

  if (method === 'item/commandExecution/requestApproval') {
    const announcedCommand =
      announced?.item.type === 'commandExecution' ? announced.item : undefined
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
          actions.flatMap((action) =>
            action.path?.trim() ? [toOperationPath(workspace, baseDir, action.path.trim())] : []
          )
        )
      : []
    if (readOnlyActions && readPaths.some((entry) => entry.outsideWorkspace)) {
      return {
        kind: 'readOutsideWorkspace',
        ...(command ? { command: command.slice(0, 100_000) } : {}),
        directory: baseDir.slice(0, 4096),
        paths: readPaths.slice(0, 1000),
        ...(explanation ? { explanation } : {})
      }
    }
    const directory = command ? baseDir : resolvedCwd
    return {
      kind: 'command',
      ...(command ? { command: command.slice(0, 100_000) } : {}),
      ...(directory ? { directory: directory.slice(0, 4096) } : {}),
      ...(explanation ? { explanation } : {})
    }
  }

  if (method === 'item/fileChange/requestApproval') {
    const announcedFileChange = announced?.item.type === 'fileChange' ? announced.item : undefined
    const rawPaths =
      announcedFileChange?.changes.flatMap(({ path, kind }) =>
        [path.trim(), kind.move_path?.trim() ?? ''].filter(Boolean)
      ) ?? []
    const paths = dedupePaths(
      rawPaths.map((targetPath) => toOperationPath(workspace, workspace, targetPath))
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
    const proposedChange =
      paths.length && (diff || announced?.activityId)
        ? {
            ...(announced?.activityId ? { activityId: announced.activityId } : {}),
            ...(diff ? { diff } : {})
          }
        : undefined
    return {
      kind: 'fileChange',
      ...(paths.length ? { directory: resolve(workspace).slice(0, 4096) } : {}),
      ...(paths.length ? { paths: paths.slice(0, 1000) } : {}),
      ...(proposedChange ? { proposedChange } : {}),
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
      directory: resolve(workspace).slice(0, 4096),
      paths: paths.slice(0, 1000),
      ...(explanation ? { explanation } : {})
    }
  }
  if (readList.length) {
    const paths = dedupePaths(readList.map((p) => toOperationPath(workspace, workspace, p)))
    if (paths.some((p) => p.outsideWorkspace)) {
      return {
        kind: 'readOutsideWorkspace',
        directory: resolve(workspace).slice(0, 4096),
        paths: paths.slice(0, 1000),
        ...(explanation ? { explanation } : {})
      }
    }
  }
  const toolName =
    announced?.item.type === 'mcpToolCall'
      ? `${announced.item.server}: ${announced.item.tool}`.trim()
      : announced?.item.type === 'dynamicToolCall'
        ? announced.item.tool.trim()
        : undefined
  return {
    kind: 'tool',
    ...(toolName ? { toolName: toolName.slice(0, 500) } : {}),
    ...(toolName ? { directory: resolve(workspace).slice(0, 4096) } : {}),
    ...(explanation ? { explanation } : {})
  }
}
