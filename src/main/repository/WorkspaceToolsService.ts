import { UserFacingError, userMessage } from '../UserFacingError.ts'
import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { git } from './git.ts'
import { isInsideWorkspace } from './isInsideWorkspace.ts'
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

export class WorkspaceToolsService {
  private readonly locate: (
    projectId: string,
    workItemId: string | null
  ) => Promise<WorkspaceLocation>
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
    const request = workspaceToolRequestSchema.safeParse(input)
    if (!request.success) return { ok: false, error: 'Invalid workspace request.' }
    try {
      return await this.execute(request.data)
    } catch (error) {
      return { ok: false, error: userMessage(error, 'Workspace operation failed.') }
    }
  }

  private async execute(request: WorkspaceToolRequest): Promise<WorkspaceToolReply> {
    const location = await this.locate(request.projectId, request.workItemId)
    const root = await realpath(location.path)
    switch (request.action) {
      case 'files':
        return { ok: true, files: await this.files(root, request.path) }
      case 'read':
        return { ok: true, text: await this.text(root, request.path) }
      case 'diff':
        return { ok: true, text: await this.diff(root, request.scope, location.baseCommit) }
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

  private diff(root: string, scope: DiffScope, baseCommit: string | undefined): Promise<string> {
    const args = ['-c', 'core.quotePath=false', 'diff', '--no-ext-diff', '--no-textconv']
    if (scope === 'staged') args.push('--cached')
    if (scope === 'branch') {
      if (!baseCommit)
        throw new UserFacingError(
          'Branch comparison needs a Work Item Workspace with a recorded base commit.'
        )
      args.push(`${baseCommit}...HEAD`)
    }
    return git(root, [...args, '--'], { timeout: 15_000, maxBuffer: 10_000_000 })
  }

  private async containedPath(root: string, input: string): Promise<string> {
    if (isAbsolute(input) || input.split(/[\\/]/).includes('.git'))
      throw new UserFacingError('Choose a workspace file.')
    const path = await realpath(resolve(root, input))
    if (!isInsideWorkspace(root, path)) throw new UserFacingError('Path is outside the workspace.')
    return path
  }
}
