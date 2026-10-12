import { execFile } from 'node:child_process'
import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import {
  workspaceToolRequestSchema,
  workspaceToolReplySchema,
  type WorkspaceToolReply
} from '../../shared/workspaceTools.ts'

const execute = promisify(execFile)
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

  async request(input: unknown): Promise<WorkspaceToolReply> {
    const parsed = workspaceToolRequestSchema.safeParse(input)
    if (!parsed.success) return { ok: false, error: 'Invalid workspace request.' }
    try {
      const request = parsed.data
      const location = await this.locate(request.projectId, request.workItemId)
      const root = await realpath(location.path)
      if (request.action === 'files' || request.action === 'read') {
        const path = await this.containedPath(root, request.path)
        if (request.action === 'files') {
          const entries = await readdir(path, { withFileTypes: true })
          const files = entries
            .filter((entry) => entry.name !== '.git' && !entry.isSymbolicLink())
            .map((entry) => ({
              name: entry.name,
              path: relative(root, resolve(path, entry.name)).split(sep).join('/'),
              directory: entry.isDirectory()
            }))
            .sort(
              (a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name)
            )
          return { ok: true, files }
        }
        const info = await stat(path)
        if (!info.isFile() || info.size > maximumFileSize)
          throw new Error('Preview supports text files up to 2 MB.')
        const buffer = await readFile(path)
        if (buffer.includes(0)) throw new Error('Binary files cannot be previewed as text.')
        return { ok: true, text: buffer.toString('utf8') }
      }
      if (request.action === 'pullRequest') {
        const { stdout } = await execute(
          'gh',
          ['pr', 'view', '--json', 'title,url,state,number,headRefName,baseRefName,isDraft'],
          { cwd: root, windowsHide: true, timeout: 15000, maxBuffer: maximumFileSize }
        )
        return workspaceToolReplySchema.parse({ ok: true, pullRequest: JSON.parse(stdout) })
      }
      const args = ['-c', 'core.quotePath=false', 'diff', '--no-ext-diff', '--no-textconv']
      if (request.scope === 'staged') args.push('--cached')
      if (request.scope === 'branch') {
        if (!location.baseCommit)
          throw new Error(
            'Branch comparison needs a Work Item Workspace with a recorded base commit.'
          )
        args.push(`${location.baseCommit}...HEAD`)
      }
      args.push('--')
      const { stdout } = await execute('git', args, {
        cwd: root,
        windowsHide: true,
        timeout: 15000,
        maxBuffer: 10_000_000
      })
      return { ok: true, text: stdout }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Workspace operation failed.'
      return { ok: false, error: message.slice(0, 500) }
    }
  }

  private async containedPath(root: string, input: string): Promise<string> {
    if (isAbsolute(input) || input.split(/[\\/]/).includes('.git'))
      throw new Error('Choose a workspace file.')
    const path = await realpath(resolve(root, input))
    const inside = relative(root, path)
    if (inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside))
      throw new Error('Path is outside the workspace.')
    return path
  }
}
