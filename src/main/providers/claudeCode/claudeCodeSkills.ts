import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

interface ClaudeSkill {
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

async function skillsIn(directory: string, scope: ClaudeSkill['scope']): Promise<ClaudeSkill[]> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => [])
  const skills = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory())
      .map(async (entry): Promise<ClaudeSkill | null> => {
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

/** Skills Claude Code loads natively for a working directory; personal skills win name conflicts. */
export async function listClaudeSkills(
  cwd: string,
  configDirectory: string
): Promise<{ cwd: string; skills: ClaudeSkill[]; errors: [] }> {
  const [user, repo] = await Promise.all([
    skillsIn(join(configDirectory, 'skills'), 'user'),
    skillsIn(join(cwd, '.claude', 'skills'), 'repo')
  ])
  const byName = new Map([...repo, ...user].map((skill) => [skill.name, skill]))
  return { cwd, skills: [...byName.values()], errors: [] }
}
