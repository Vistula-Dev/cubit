import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'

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
      .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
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

async function configuredSkillDirs(geminiHome: string): Promise<string[]> {
  const raw = await readFile(join(geminiHome, 'config', 'skills.json'), 'utf8').catch(() => null)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as { entries?: Array<{ path?: unknown }> }
    if (!Array.isArray(parsed.entries)) return []
    return parsed.entries.flatMap((entry) => {
      if (typeof entry?.path !== 'string' || !entry.path.trim()) return []
      const value = entry.path.trim()
      if (value === '~') return [homedir()]
      if (/^~[/\\]/.test(value)) return [join(homedir(), value.slice(2))]
      return [isAbsolute(value) ? value : resolve(geminiHome, 'config', value)]
    })
  } catch {
    return []
  }
}

/**
 * Skills Antigravity loads natively for a working directory.
 * Project skills take priority in order: `.gemini/skills`, `.agents/skills`, `.agent/skills`.
 * Global skills load from `<geminiHome>/config/skills`, `<geminiHome>/antigravity-cli/skills`,
 * any paths listed in `<geminiHome>/config/skills.json`, and `~/.agents/skills`.
 */
export async function listAntigravitySkills(
  cwd: string,
  geminiHome: string,
  userHome: string = homedir()
): Promise<{ cwd: string; skills: AntigravitySkill[]; errors: [] }> {
  const extraDirs = await configuredSkillDirs(geminiHome)
  const [
    sharedAgentsGlobal,
    extraGlobal,
    cliGlobal,
    configGlobal,
    agentRepo,
    agentsRepo,
    geminiRepo
  ] = await Promise.all([
    skillsIn(join(userHome, '.agents', 'skills'), 'user'),
    Promise.all(extraDirs.map((dir) => skillsIn(dir, 'user'))).then((groups) => groups.flat()),
    skillsIn(join(geminiHome, 'antigravity-cli', 'skills'), 'user'),
    skillsIn(join(geminiHome, 'config', 'skills'), 'user'),
    skillsIn(join(cwd, '.agent', 'skills'), 'repo'),
    skillsIn(join(cwd, '.agents', 'skills'), 'repo'),
    skillsIn(join(cwd, '.gemini', 'skills'), 'repo')
  ])
  // Later entries win name conflicts, so highest-priority directories come last.
  const byName = new Map(
    [
      ...sharedAgentsGlobal,
      ...extraGlobal,
      ...cliGlobal,
      ...configGlobal,
      ...agentRepo,
      ...agentsRepo,
      ...geminiRepo
    ].map((skill) => [skill.name, skill])
  )
  return { cwd, skills: [...byName.values()], errors: [] }
}
