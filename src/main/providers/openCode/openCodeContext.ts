import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { RuntimeSupport } from '../threadContext.ts'

// OpenCode 1.19.6 is the oldest version verified to handle `/compact` in `opencode acp`
// (calling session.summarize) and report ACP `usage_update` with default auto-compaction.
export const openCodeVerifiedMinVersion = [1, 19, 6] as const

const compactionConfigSchema = z.object({
  compaction: z.object({ auto: z.boolean().optional() }).optional()
})

/** Parses a semver version with optional leading `v` and prerelease suffix. */
function parseVersion(
  version: string | null | undefined
): { parts: [number, number, number]; prerelease: boolean } | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?$/u.exec(version?.trim() ?? '')
  if (!match) return null
  return {
    parts: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease: Boolean(match[4])
  }
}

/** Whether the installed OpenCode version is verified to support ACP `/compact` and auto-compaction. */
export function openCodeSupportsVerifiedContext(version: string | null | undefined): boolean {
  const parsed = parseVersion(version)
  if (!parsed) return false
  for (let index = 0; index < 3; index++) {
    const diff = parsed.parts[index] - openCodeVerifiedMinVersion[index]
    if (diff !== 0) return diff > 0
  }
  return !parsed.prerelease
}

/** Strips JSONC comments and trailing commas while leaving string literals intact. */
function stripJsonc(source: string): string {
  let out = ''
  let inString = false
  let escaped = false
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]
    const next = source[i + 1]
    if (inString) {
      out += ch
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') {
      inString = true
      out += ch
      continue
    }
    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i++
      if (i < source.length) out += '\n'
      continue
    }
    if (ch === '/' && next === '*') {
      i += 2
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i++
      i++
      continue
    }
    out += ch
  }
  return out.replace(/,(\s*[}\]])/gu, '$1')
}

function parseAutoCompaction(raw: string | undefined): boolean | undefined {
  if (!raw) return undefined
  try {
    return compactionConfigSchema.safeParse(JSON.parse(stripJsonc(raw))).data?.compaction?.auto
  } catch {
    return undefined
  }
}

async function readAutoCompactionFile(path: string | undefined): Promise<boolean | undefined> {
  if (!path) return undefined
  const raw = await readFile(path, 'utf8').catch(() => undefined)
  return parseAutoCompaction(raw)
}

async function readAutoCompactionDir(directory: string | undefined): Promise<boolean | undefined> {
  if (!directory) return undefined
  return (
    (await readAutoCompactionFile(join(directory, 'opencode.jsonc'))) ??
    (await readAutoCompactionFile(join(directory, 'opencode.json')))
  )
}

function userOpenCodeConfigDir(env: NodeJS.ProcessEnv): string | undefined {
  if (env.XDG_CONFIG_HOME) return join(env.XDG_CONFIG_HOME, 'opencode')
  const home = env.HOME || env.USERPROFILE
  return home ? join(home, '.config', 'opencode') : undefined
}

/**
 * Resolves whether OpenCode's native automatic compaction is enabled for this session and workspace.
 * Follows OpenCode's precedence across config sources without mutating user settings.
 */
export async function resolveOpenCodeAutomaticCompaction(
  version: string | null,
  env: NodeJS.ProcessEnv,
  cwd: string
): Promise<RuntimeSupport> {
  const configured =
    parseAutoCompaction(env.OPENCODE_CONFIG_CONTENT) ??
    (await readAutoCompactionFile(env.OPENCODE_CONFIG)) ??
    (await readAutoCompactionDir(cwd)) ??
    (await readAutoCompactionDir(env.OPENCODE_CONFIG_DIR)) ??
    (await readAutoCompactionDir(userOpenCodeConfigDir(env)))
  if (configured === false) return 'unsupported'
  return openCodeSupportsVerifiedContext(version) ? 'supported' : 'unknown'
}
