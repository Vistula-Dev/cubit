import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { promisify } from 'node:util'
import { z } from 'zod'
import type { ProviderModel } from '../../../shared/providers.ts'

const executeFile = promisify(execFile)

const modelDetailsSchema = z.object({
  limit: z.object({ context: z.number().int().positive() })
})

function contextLimit(details: string): number | null {
  try {
    return modelDetailsSchema.safeParse(JSON.parse(details)).data?.limit.context ?? null
  } catch {
    return null
  }
}

/** Models from `opencode models --verbose`: a `provider/model` line, then its details as JSON. */
export function parseOpenCodeModels(stdout: string): ProviderModel[] {
  const details = new Map<string, string>()
  let current: string | undefined
  for (const line of stdout.split(/\r?\n/)) {
    if (/^[{} ]/.test(line)) {
      if (current) details.set(current, details.get(current) + line)
      continue
    }
    const id = line.trim()
    current = id.length <= 200 && /^[\w.@-]+\/\S+$/.test(id) && !details.has(id) ? id : undefined
    if (current) details.set(current, '')
  }
  return [...details].slice(0, 10_000).map(([id, json]) => ({
    id,
    name: id,
    efforts: null,
    defaultEffort: null,
    thinking: null,
    capabilities: {
      images: null,
      maxContextTokens: contextLimit(json),
      configuredContextTokens: null
    }
  }))
}

/** Lists models through the CLI, because an ACP session would stay in the user's history. */
export async function listOpenCodeModels(
  executable: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal
): Promise<ProviderModel[]> {
  const { stdout } = await executeFile(executable, ['models', '--verbose'], {
    env,
    cwd: homedir(),
    signal,
    timeout: 30_000,
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024
  })
  return parseOpenCodeModels(stdout)
}
