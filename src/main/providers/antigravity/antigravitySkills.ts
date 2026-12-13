import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

export interface AntigravitySkill {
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

async function skillsIn(
  directory: string,
  scope: AntigravitySkill['scope']
): Promise<AntigravitySkill[]> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => [])
  const skills = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory())
      .map(async (entry): Promise<AntigravitySkill | null> => {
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

/**
 * Skills Antigravity loads natively for a working directory.
 * Project skills take priority in order: `.gemini/skills`, `.agents/skills`, `.agent/skills`.
 * Global skills load from `<geminiHome>/config/skills` and `<geminiHome>/antigravity-cli/skills`.
 */
export async function listAntigravitySkills(
  cwd: string,
  geminiHome: string
): Promise<{ cwd: string; skills: AntigravitySkill[]; errors: [] }> {
  const [cliGlobal, configGlobal, agentRepo, agentsRepo, geminiRepo] = await Promise.all([
    skillsIn(join(geminiHome, 'antigravity-cli', 'skills'), 'user'),
    skillsIn(join(geminiHome, 'config', 'skills'), 'user'),
    skillsIn(join(cwd, '.agent', 'skills'), 'repo'),
    skillsIn(join(cwd, '.agents', 'skills'), 'repo'),
    skillsIn(join(cwd, '.gemini', 'skills'), 'repo')
  ])
  // Later entries win name conflicts, so highest-priority directories come last.
  const byName = new Map(
    [...cliGlobal, ...configGlobal, ...agentRepo, ...agentsRepo, ...geminiRepo].map((skill) => [
      skill.name,
      skill
    ])
  )
  return { cwd, skills: [...byName.values()], errors: [] }
}
