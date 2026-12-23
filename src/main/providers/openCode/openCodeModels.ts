import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { promisify } from 'node:util'
import type { ProviderModel } from '../../../shared/providers.ts'

const executeFile = promisify(execFile)

/** Model ids from `opencode models`, which prints one `provider/model` per line. */
export function openCodeModelIds(stdout: string): string[] {
  const ids = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length <= 200 && /^[\w.@-]+\/\S+$/.test(line))
  return [...new Set(ids)].slice(0, 10_000)
}

/** Lists models through the CLI, because an ACP session would stay in the user's history. */
export async function listOpenCodeModels(
  executable: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal
): Promise<ProviderModel[]> {
  const { stdout } = await executeFile(executable, ['models'], {
    env,
    cwd: homedir(),
    signal,
    timeout: 30_000,
    windowsHide: true,
    maxBuffer: 4 * 1024 * 1024
  })
  return openCodeModelIds(stdout).map((id) => ({
    id,
    name: id,
    efforts: null,
    defaultEffort: null,
    thinking: null
  }))
}
