import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { z } from 'zod'
import { expandPath } from '../discovery.ts'
import { readSkillsDirectory, type NativeSkill } from '../skillFiles.ts'

export type AntigravitySkill = NativeSkill

const skillsConfigSchema = z.object({
  entries: z
    .array(
      z
        .object({
          path: z.unknown().optional()
        })
        .passthrough()
    )
    .optional()
})

async function configuredSkillDirs(geminiHome: string, userHome: string): Promise<string[]> {
  const raw = await readFile(join(geminiHome, 'config', 'skills.json'), 'utf8').catch(() => null)
  if (!raw) return []
  try {
    const parsed = skillsConfigSchema.safeParse(JSON.parse(raw))
    if (!parsed.success || !parsed.data.entries) return []
    return parsed.data.entries.flatMap((entry) => {
      if (typeof entry.path !== 'string' || !entry.path.trim()) return []
      const value = expandPath(entry.path.trim(), userHome)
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
  const extraDirs = await configuredSkillDirs(geminiHome, userHome)
  const read = (dir: string, scope: AntigravitySkill['scope']): Promise<AntigravitySkill[]> =>
    readSkillsDirectory(dir, scope, { followSymlinks: true })
  const [
    sharedAgentsGlobal,
    extraGlobal,
    cliGlobal,
    configGlobal,
    agentRepo,
    agentsRepo,
    geminiRepo
  ] = await Promise.all([
    read(join(userHome, '.agents', 'skills'), 'user'),
    Promise.all(extraDirs.map((dir) => read(dir, 'user'))).then((groups) => groups.flat()),
    read(join(geminiHome, 'antigravity-cli', 'skills'), 'user'),
    read(join(geminiHome, 'config', 'skills'), 'user'),
    read(join(cwd, '.agent', 'skills'), 'repo'),
    read(join(cwd, '.agents', 'skills'), 'repo'),
    read(join(cwd, '.gemini', 'skills'), 'repo')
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
