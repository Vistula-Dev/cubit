import { open, readdir, type FileHandle } from 'node:fs/promises'
import { join, isAbsolute } from 'node:path'

interface Header {
  id: unknown
  cwd: unknown
  timestamp: unknown
  own: boolean
}
interface Session {
  id: string
  cwd: string
  lastUsed: number
  own: boolean
}
export interface HistoryReader {
  tool: string
  read: (home: string, signal: AbortSignal) => AsyncGenerator<Session | null>
}

function parse(line: string): Record<string, unknown> {
  try {
    const value = JSON.parse(line)
    if (value && typeof value === 'object') return value
  } catch {
    /* Ignore incomplete or unknown records. */
  }
  return {}
}

async function latest(file: FileHandle, signal: AbortSignal): Promise<number> {
  let end = (await file.stat()).size
  let rest = Buffer.alloc(0)
  while (end) {
    signal.throwIfAborted()
    const start = Math.max(0, end - 16384)
    const chunk = Buffer.alloc(end - start)
    await file.read(chunk, 0, chunk.length, start)
    const data = Buffer.concat([chunk, rest])
    let right = data.length
    for (let i = data.length - 1; i >= -1; i--) {
      if (i === -1 && start) break
      if (i !== -1 && data[i] !== 10) continue
      const time = parse(data.toString('utf8', i + 1, right)).timestamp
      if (typeof time === 'string' && Number.isFinite(Date.parse(time))) return Date.parse(time)
      right = i
    }
    rest = data.subarray(0, right)
    end = start
  }
  return 0
}

export function createReader(
  tool: string,
  root: string,
  depth: number,
  header: (line: Record<string, unknown>) => Header | undefined
): HistoryReader {
  async function readFile(path: string, signal: AbortSignal): Promise<Session | null> {
    const file = await open(path, 'r')
    try {
      const lines = file.readLines({ autoClose: false, signal })
      try {
        for await (const line of lines) {
          const h = header(parse(line))
          if (
            !h ||
            typeof h.id !== 'string' ||
            typeof h.cwd !== 'string' ||
            !isAbsolute(h.cwd) ||
            typeof h.timestamp !== 'string' ||
            !Number.isFinite(Date.parse(h.timestamp))
          )
            continue
          return {
            id: h.id,
            cwd: h.cwd,
            own: h.own,
            lastUsed: Math.max(Date.parse(h.timestamp), await latest(file, signal))
          }
        }
        return null
      } finally {
        lines.close()
      }
    } finally {
      await file.close()
    }
  }
  async function* visit(
    path: string,
    remaining: number,
    signal: AbortSignal
  ): AsyncGenerator<Session | null> {
    signal.throwIfAborted()
    const entries = await readdir(path, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      signal.throwIfAborted()
      const child = join(path, entry.name)
      if (remaining && entry.isDirectory()) yield* visit(child, remaining - 1, signal)
      else if (entry.isFile() && entry.name.endsWith('.jsonl'))
        yield await readFile(child, signal).catch(() => null)
    }
  }
  return { tool, read: (home, signal) => visit(join(home, root), depth, signal) }
}
