import { realpath } from 'node:fs/promises'
import { basename, relative, isAbsolute, sep } from 'node:path'
import type { HistoryResult } from '../../shared/historyImport.ts'
import { git } from '../repository/git.ts'
import { readClaudeCodeHistory } from './readClaudeCodeHistory.ts'
import { readCodexHistory } from './readCodexHistory.ts'

interface Sources {
  claude: string
  codex: string
  workspace: string
  excluded: Set<string>
}
type Repository = HistoryResult['repositories'][number]

function insideWorkspace(workspace: string, path: string): boolean {
  const rel = relative(workspace, path)
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)
}

async function mainCheckout(
  cwd: string,
  workspace: string,
  signal: AbortSignal
): Promise<string | null> {
  if (insideWorkspace(workspace, cwd)) return null
  const path = await realpath(cwd)
  if (insideWorkspace(workspace, path)) return null
  const output = await git(path, ['worktree', 'list', '--porcelain', '-z'], {
    signal,
    timeout: 5000
  })
  const [first, status] = output.split('\0')
  if (!first.startsWith('worktree ') || status === 'bare') throw new Error('No checkout')
  return realpath(first.slice(9))
}

export class HistoryImportService {
  async scan(
    sources: Sources,
    signal: AbortSignal,
    progress: (processed: number) => void
  ): Promise<HistoryResult> {
    const cutoff = Date.now() - 30 * 86400000
    const repositories = new Map<string, Repository>()
    const folders = new Map<string, string | null>()
    const seen = new Set<string>()
    let processed = 0,
      skipped = 0,
      invalid = 0
    for (const [reader, home] of [
      [readClaudeCodeHistory, sources.claude],
      [readCodexHistory, sources.codex]
    ] as const) {
      for await (const session of reader.read(home, signal)) {
        signal.throwIfAborted()
        progress(++processed)
        if (!session) {
          skipped++
          continue
        }
        const { cwd, id, lastUsed, own } = session
        const key = reader.tool + ':' + id
        if (own || sources.excluded.has(id) || lastUsed < cutoff || seen.has(key)) continue
        seen.add(key)
        if (!folders.has(cwd)) {
          folders.set(
            cwd,
            await mainCheckout(cwd, sources.workspace, signal).catch(() => {
              signal.throwIfAborted()
              invalid++
              return null
            })
          )
        }
        const folder = folders.get(cwd)
        if (!folder) continue
        const repo: Repository = repositories.get(folder) ?? {
          folder,
          name: basename(folder),
          tools: [],
          count: 0,
          lastUsed
        }
        repo.count++
        repo.lastUsed = Math.max(lastUsed, repo.lastUsed)
        if (!repo.tools.includes(reader.tool)) repo.tools.push(reader.tool)
        repositories.set(folder, repo)
      }
    }
    return {
      repositories: [...repositories.values()].sort((a, b) => b.lastUsed - a.lastUsed),
      invalid,
      skipped
    }
  }
}
