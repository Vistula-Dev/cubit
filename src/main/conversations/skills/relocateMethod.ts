import type { SkillCaptures } from '../../persistence/SkillCaptures.ts'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import type { SkillMethod } from '../../../shared/skillMethods.ts'

/** Maps a path inside the repository to another checkout of it, or returns null if outside. */
export function pathInCheckout(repository: string, path: string, checkout: string): string | null {
  const local = relative(repository, path)
  return isAbsolute(local) || local === '..' || local.startsWith(`..${sep}`)
    ? null
    : resolve(checkout, local)
}

/** Points a pinned method at another checkout of its repository, keeping the accepted contents. */
export async function relocateMethod(
  captures: SkillCaptures,
  method: SkillMethod,
  repository: string | undefined,
  checkout: string
): Promise<SkillMethod> {
  if (!repository) return method
  const relocate = (path: string): string => pathInCheckout(repository, path, checkout) ?? path
  return {
    ...method,
    selected: await Promise.all(
      method.selected.map(async (skill) => {
        const path = relocate(skill.path)
        if (path === skill.path) return skill
        const files = (await captures.read(skill.digest)).map((file) => ({
          ...file,
          path: relocate(file.path)
        }))
        // Package digests include absolute filenames.
        const digest = await captures.save(files)
        return { ...skill, path, digest }
      })
    )
  }
}
