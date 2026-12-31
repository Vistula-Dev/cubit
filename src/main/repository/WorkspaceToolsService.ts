import { answerRequest } from '../answerRequest.ts'
import { reportUnexpectedError, UserFacingError } from '../UserFacingError.ts'
import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { isInsideWorkspace } from './isInsideWorkspace.ts'
import { gitFailureCause, ScopedChanges, type ChangesLocation } from './ScopedChanges.ts'
import {
  workspaceToolRequestSchema,
  type DiffScope,
  type WorkspaceFile,
  type WorkspaceToolReply,
  type WorkspaceToolRequest
} from '../../shared/workspaceTools.ts'

const maximumFileSize = 2_000_000
interface WorkspaceLocation {
  path: string
  baseCommit?: string
}

type RequestOf<Action extends WorkspaceToolRequest['action']> = Extract<
  WorkspaceToolRequest,
  { action: Action }
>

/** Says what failed and why. The error itself was already reported. */
function explained(failure: string, error: unknown): UserFacingError {
  return new UserFacingError(
    error instanceof UserFacingError ? error.message : `${failure} ${gitFailureCause(error)}`
  )
}

export class WorkspaceToolsService {
  private readonly locate: (
    projectId: string,
    workItemId: string | null
  ) => Promise<WorkspaceLocation>
  private readonly scopedChanges = new ScopedChanges()
  /** The scopes that keep failing in each Workspace, whose first failure is already reported. */
  private readonly failing = new Map<string, Set<DiffScope>>()

  constructor(
    locate: (projectId: string, workItemId: string | null) => Promise<WorkspaceLocation>
  ) {
    this.locate = locate
  }

  request<Request extends WorkspaceToolRequest>(
    input: Request
  ): Promise<WorkspaceToolReply<Request['action']>>
  request(input: unknown): Promise<WorkspaceToolReply>
  async request(input: unknown): Promise<WorkspaceToolReply> {
    return answerRequest(
      workspaceToolRequestSchema,
      input,
      { invalid: 'Invalid workspace request.', failed: 'Workspace operation failed.' },
      (request) => this.execute(request)
    )
  }

  private async execute(request: WorkspaceToolRequest): Promise<WorkspaceToolReply> {
    switch (request.action) {
      case 'files':
        return {
          ok: true,
          files: await this.files((await this.location(request)).root, request.path)
        }
      case 'read':
        return {
          ok: true,
          text: await this.text((await this.location(request)).root, request.path)
        }
      case 'changes':
        return this.changes(request)
      case 'fileDiff':
        return this.fileDiff(request)
    }
  }

  private async location({
    projectId,
    workItemId
  }: WorkspaceToolRequest): Promise<ChangesLocation> {
    const { path, baseCommit } = await this.locate(projectId, workItemId)
    return { root: await realpath(path), baseCommit }
  }

  /** The interface repeats this check, so a failure that lasts is reported only once. */
  private async changes(request: RequestOf<'changes'>): Promise<WorkspaceToolReply<'changes'>> {
    const { projectId, workItemId, scope } = request
    const key = JSON.stringify([projectId, workItemId])
    if (request.retry) this.failing.delete(key)
    try {
      const subject = { ...(await this.location(request)), scope }
      const listed = await this.scopedChanges.list(subject, request.retry)
      const failing = this.failing.get(key)
      failing?.delete(scope)
      if (!failing?.size) this.failing.delete(key)
      return { ok: true, ...listed, readAt: new Date().toISOString() }
    } catch (error) {
      const failing = this.failing.get(key)
      if (failing) failing.add(scope)
      else {
        this.failing.set(key, new Set([scope]))
        reportUnexpectedError(error)
      }
      throw explained('Changes could not be checked.', error)
    }
  }

  private async fileDiff(request: RequestOf<'fileDiff'>): Promise<WorkspaceToolReply<'fileDiff'>> {
    const { scope, path, previousPath } = request
    try {
      const subject = { ...(await this.location(request)), scope }
      return {
        ok: true,
        content: await this.scopedChanges.fileContent(subject, path, previousPath)
      }
    } catch (error) {
      reportUnexpectedError(error)
      throw explained('This diff could not be read.', error)
    }
  }

  private async files(root: string, input: string): Promise<WorkspaceFile[]> {
    const path = await this.containedPath(root, input)
    const entries = await readdir(path, { withFileTypes: true })
    return entries
      .filter((entry) => entry.name !== '.git' && !entry.isSymbolicLink())
      .map((entry) => ({
        name: entry.name,
        path: relative(root, resolve(path, entry.name)).split(sep).join('/'),
        directory: entry.isDirectory()
      }))
      .sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name))
  }

  private async text(root: string, input: string): Promise<string> {
    const path = await this.containedPath(root, input)
    const info = await stat(path)
    if (!info.isFile() || info.size > maximumFileSize)
      throw new UserFacingError('Preview supports text files up to 2 MB.')
    const buffer = await readFile(path)
    if (buffer.includes(0)) throw new UserFacingError('Binary files cannot be previewed as text.')
    return buffer.toString('utf8')
  }

  private async containedPath(root: string, input: string): Promise<string> {
    if (isAbsolute(input) || input.split(/[\\/]/).includes('.git'))
      throw new UserFacingError('Choose a workspace file.')
    const path = await realpath(resolve(root, input))
    if (!isInsideWorkspace(root, path)) throw new UserFacingError('Path is outside the workspace.')
    return path
  }
}
