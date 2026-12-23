import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { git } from '../../src/main/repository/git.ts'

export interface TemporaryRepository {
  cwd: string
  git: (...args: string[]) => Promise<string>
  write: (file: string, content: string | Buffer) => Promise<void>
  /** Commits everything, also if nothing changed, and returns the commit. */
  commit: (message: string) => Promise<string>
}

/** An empty repository on `main` that is removed after the test. */
export async function temporaryRepository(t: TestContext): Promise<TemporaryRepository> {
  const cwd = await mkdtemp(join(tmpdir(), 'cubit-repository-'))
  t.after(() => rm(cwd, { recursive: true, force: true, maxRetries: 3 }))
  const run = (...args: string[]): Promise<string> => git(cwd, args)
  await run('init', '-b', 'main')
  await run('config', 'user.name', 'Test')
  await run('config', 'user.email', 'test@example.com')
  await run('config', 'core.autocrlf', 'false')
  return {
    cwd,
    git: run,
    write: (file, content) => writeFile(join(cwd, file), content),
    commit: async (message) => {
      await run('add', '-A')
      await run('commit', '--allow-empty', '-m', message)
      return (await run('rev-parse', 'HEAD')).trim()
    }
  }
}
