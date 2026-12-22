import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** Replaces a private file at once, without async I/O that a dying process would not finish. */
export function replaceFile(directory: string, name: string, content: string): void {
  const temporary = join(directory, `${name}.tmp`)
  mkdirSync(directory, { recursive: true })
  writeFileSync(temporary, content, { mode: 0o600 })
  renameSync(temporary, join(directory, name))
}
