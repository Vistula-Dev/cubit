import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { errorCode } from '../../errorCode.ts'
import { isInsideWorkspace } from '../../repository/isInsideWorkspace.ts'

const cacheFolder = '.cubit-cache'

/** Formatters, linters and test runners skip folders with this name, so they never check a cache. */
function cachePath(cwd: string, name: string): string {
  return join(cwd, cacheFolder, 'node_modules', name)
}

/**
 * Codex's sandbox writes only inside the Workspace, so package managers must keep their caches and
 * temporary files there.
 */
export function packageCacheEnvironment(cwd: string): Record<string, string> {
  const temporary = cachePath(cwd, 'tmp')
  const pnpmStore = cachePath(cwd, 'pnpm')
  return {
    npm_config_cache: cachePath(cwd, 'npm'),
    // pnpm 10 reads the first name, later versions the second.
    npm_config_store_dir: pnpmStore,
    pnpm_config_store_dir: pnpmStore,
    XDG_CACHE_HOME: cachePath(cwd, 'xdg'),
    PIP_CACHE_DIR: cachePath(cwd, 'pip'),
    CARGO_HOME: cachePath(cwd, 'cargo'),
    TEMP: temporary,
    TMP: temporary,
    TMPDIR: temporary
  }
}

/** Creates the folder for the caches, which hides itself from Git. */
export async function preparePackageCaches(cwd: string): Promise<void> {
  // A link in the repository must not make Cubit write elsewhere.
  if (!isInsideWorkspace(cwd, cachePath(cwd, 'tmp'))) return
  await mkdir(cachePath(cwd, 'tmp'), { recursive: true })
  // `wx` never follows a link that an agent left in place of the file.
  await writeFile(join(cwd, cacheFolder, '.gitignore'), '*\n', { flag: 'wx' }).catch((error) => {
    if (errorCode(error) !== 'EEXIST') throw error
  })
}
