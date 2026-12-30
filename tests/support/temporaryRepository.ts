import { rmSync } from 'node:fs'
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises'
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

let templateRepoPromise: Promise<string> | undefined

function getTemplateRepository(): Promise<string> {
  if (!templateRepoPromise) {
    templateRepoPromise = (async () => {
      const dir = await mkdtemp(join(tmpdir(), 'cubit-repo-template-'))
      process.once('exit', () => {
        try {
          rmSync(dir, { recursive: true, force: true })
        } catch {
          // Best-effort temp cleanup at process exit.
        }
      })
      await git(dir, ['init', '-b', 'main'])
      await git(dir, ['config', 'user.name', 'Test'])
      await git(dir, ['config', 'user.email', 'test@example.com'])
      await git(dir, ['config', 'core.autocrlf', 'false'])
      return dir
    })()
  }
  return templateRepoPromise
}

/** An empty repository on `main` that is removed after the test. */
export async function temporaryRepository(t: TestContext): Promise<TemporaryRepository> {
  const cwd = await mkdtemp(join(tmpdir(), 'cubit-repository-'))
  t.after(() => rm(cwd, { recursive: true, force: true, maxRetries: 3 }))
  await cp(await getTemplateRepository(), cwd, { recursive: true })
  const run = (...args: string[]): Promise<string> => git(cwd, args)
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
