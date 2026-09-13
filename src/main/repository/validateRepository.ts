import { stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export async function validateRepository(location: unknown): Promise<string | null> {
  if (typeof location !== 'string' || !isAbsolute(location))
    return 'Choose an existing absolute Git working directory.'

  try {
    if (!(await stat(location)).isDirectory()) throw new Error()
    const { stdout } = await execFileAsync('git', [
      '-C',
      location,
      'rev-parse',
      '--is-inside-work-tree'
    ])
    return stdout.trim() === 'true' ? null : 'Choose a Git working directory.'
  } catch {
    return 'Choose an existing Git working directory.'
  }
}
