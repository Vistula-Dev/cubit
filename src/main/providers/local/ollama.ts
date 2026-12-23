import { UserFacingError } from '../../UserFacingError.ts'
import type { ProviderModel } from '../../../shared/providers.ts'
import { mapConcurrently } from '../../mapConcurrently.ts'
import { providerEnvironment } from '../discovery.ts'
import { OwnedProcess } from '../OwnedProcess.ts'
import { requireExecutable } from '../ProviderRuntime.ts'
import type { LocalCheck } from './LocalProvider.ts'
import { homedir } from 'node:os'
import { z } from 'zod'
import {
  defaultContextWindow,
  openAiModelsSchema,
  requestLocalServer,
  waitForLocalServer,
  type LocalModelMetadata
} from './localServer.ts'

const concurrentInspections = 6
const ollamaVersionSchema = z.object({ version: z.string().max(200) })
const ollamaModelsSchema = z.object({
  models: z.array(z.object({ name: z.string().min(1).max(200) })).max(1000)
})
const ollamaShowSchema = z.object({
  capabilities: z.array(z.string()).optional(),
  model_info: z.record(z.string(), z.unknown()).optional(),
  system: z.string().max(100_000).optional()
})

function contextLengths(modelInfo: Record<string, unknown> | undefined): number[] {
  return Object.entries(modelInfo ?? {}).flatMap(([key, value]) =>
    key.endsWith('.context_length') &&
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value > 0
      ? [value]
      : []
  )
}

async function readOllamaModel(
  port: number,
  name: string,
  signal: AbortSignal
): Promise<ProviderModel | null> {
  const { capabilities, model_info: modelInfo } = await requestLocalServer(
    port,
    '/api/show',
    ollamaShowSchema,
    { signal, body: { model: name } }
  )
  if (capabilities && !capabilities.includes('completion')) return null
  const contexts = contextLengths(modelInfo)
  // Ollama exposes thinking capability, but no catalog of supported effort levels.
  return {
    id: name,
    name,
    efforts: null,
    defaultEffort: null,
    thinking: capabilities ? capabilities.includes('thinking') : null,
    capabilities: {
      images: capabilities ? capabilities.includes('vision') : null,
      fileReferences: capabilities ? capabilities.includes('tools') : null,
      maxContextTokens: contexts.length ? Math.min(...contexts) : null,
      configuredContextTokens: null
    }
  }
}

function serveOllama({ runtime, port, exited }: LocalCheck): void {
  const child = new OwnedProcess({
    executable: requireExecutable(runtime),
    args: ['serve'],
    env: {
      ...providerEnvironment(),
      OLLAMA_HOST: `127.0.0.1:${port}`,
      OLLAMA_NO_CLOUD: '1'
    },
    cwd: homedir(),
    output: 'ignore',
    onExit: () => exited(child)
  })
  runtime.process = child
  runtime.status.connection = 'owned'
}

export async function checkOllama(check: LocalCheck): Promise<void> {
  const { runtime, port, signal, start } = check
  const readVersion = (): Promise<{ version: string }> =>
    requestLocalServer(port, '/api/version', ollamaVersionSchema, { signal })
  const { version } = await readVersion().catch(() => {
    signal.throwIfAborted()
    if (!start)
      throw new UserFacingError(
        'Ollama is not responding. Start its local server or check the configured port.'
      )
    if (!runtime.process?.running) serveOllama(check)
    return waitForLocalServer('Ollama', readVersion, signal, () => {
      if (!runtime.process?.running)
        throw new UserFacingError('Ollama exited during startup. Check that its port is free.')
    })
  })
  runtime.status.version = version
  runtime.status.connection = runtime.process?.running ? 'owned' : 'external'
  const catalog = await requestLocalServer(port, '/api/tags', ollamaModelsSchema, { signal })
  const models = await mapConcurrently(catalog.models, concurrentInspections, ({ name }) =>
    readOllamaModel(port, name, signal)
  )
  const executable = await requestLocalServer(port, '/v1/models', openAiModelsSchema, { signal })
  const executableIds = new Set(executable.data.map(({ id }) => id))
  runtime.status.models = models
    .filter((model) => model !== null)
    .filter(({ id }) => executableIds.has(id))
  runtime.status.allowanceFailure = 'Local Ollama does not expose an account allowance.'
}

export async function readOllamaModelMetadata(
  port: number,
  model: string
): Promise<LocalModelMetadata> {
  const details = await requestLocalServer(port, '/api/show', ollamaShowSchema, {
    body: { model }
  })
  if (details.capabilities && !details.capabilities.includes('tools'))
    throw new UserFacingError('The selected local model does not support tool calling.')
  const contexts = contextLengths(details.model_info).filter((length) => length <= 10_000_000)
  return { contextWindow: contexts.length ? Math.max(...contexts) : defaultContextWindow }
}
