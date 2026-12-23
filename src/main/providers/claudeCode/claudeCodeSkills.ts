import { join } from 'node:path'
import { readSkillsDirectory, type NativeSkill } from '../skillFiles.ts'

/** Skills Claude Code loads natively for a working directory; personal skills win name conflicts. */
export async function listClaudeSkills(
  cwd: string,
  configDirectory: string
): Promise<NativeSkill[]> {
  const [user, repo] = await Promise.all([
    readSkillsDirectory(join(configDirectory, 'skills'), 'user'),
    readSkillsDirectory(join(cwd, '.claude', 'skills'), 'repo')
  ])
  const byName = new Map([...repo, ...user].map((skill) => [skill.name, skill]))
  return [...byName.values()]
}
