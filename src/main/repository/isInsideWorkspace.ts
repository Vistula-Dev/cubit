import { realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

/** The real location of a path, following links in the part of it that already exists. */
export function realLocation(path: string): string {
  try {
    return realpathSync.native(path)
  } catch {
    const parent = dirname(path)
    return parent === path ? path : join(realLocation(parent), basename(path))
  }
}

/** Whether there are paths and each of them leads to one of the files, with links followed. */
export function areAllowedFiles(
  cwd: string,
  paths: readonly string[],
  files: readonly string[]
): boolean {
  if (!paths.length || !files.length) return false
  const allowed = new Set(files.map(realLocation))
  return paths.every((path) => allowed.has(realLocation(resolve(cwd, path))))
}

export function isInsideWorkspace(cwd: string, targetPath: string): boolean {
  const fromRoot = relative(realLocation(resolve(cwd)), realLocation(resolve(cwd, targetPath)))
  return fromRoot !== '..' && !fromRoot.startsWith(`..${sep}`) && !isAbsolute(fromRoot)
}
