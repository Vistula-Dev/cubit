import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

export interface NativeSkill {
  name: string
  description: string
  path: string
  scope: 'user' | 'repo'
  enabled: true
  userInvocable: boolean
}

const skillFileMax = 256 * 1024

function frontmatter(source: string): Record<string, string> {
  const block = source.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? ''
  return Object.fromEntries(
    block.split(/\r?\n/).flatMap((line) => {
      const match = line.match(/^([A-Za-z][\w-]*):\s*(.*)$/)
      return match ? [[match[1], match[2].trim().replace(/^(['"])(.*)\1$/, '$2')]] : []
    })
  )
}

/** Reads `SKILL.md` entries from a provider's skills directory. */
export async function readSkillsDirectory(
  directory: string,
  scope: NativeSkill['scope'],
  options?: { followSymlinks?: boolean }
): Promise<NativeSkill[]> {
  const followSymlinks = options?.followSymlinks ?? false
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => [])
  const skills = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory() || (followSymlinks && entry.isSymbolicLink()))
      .map(async (entry): Promise<NativeSkill | null> => {
        const path = join(directory, entry.name, 'SKILL.md')
        const source = await readFile(path, 'utf8').catch(() => null)
        if (source === null || source.length > skillFileMax) return null
        const fields = frontmatter(source)
        const name = (fields.name || entry.name).slice(0, 200)
        return {
          name,
          description: (fields.description ?? '').slice(0, 1_000),
          path,
          scope,
          enabled: true,
          userInvocable: fields['user-invocable'] !== 'false'
        }
      })
  )
  return skills.filter((skill) => skill !== null)
}
