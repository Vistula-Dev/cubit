import { UserFacingError } from '../../UserFacingError.ts'
import type { ProviderModel } from '../../../shared/providers.ts'
import type { ProviderRuntime } from '../ProviderRuntime.ts'
import { z } from 'zod'
import {
  defaultContextWindow,
  openAiModelsSchema,
  requestLocalServer,
  waitForLocalServer,
  type LocalModelMetadata
} from './localServer.ts'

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

/** Reads the state of a local Ollama server, launching it first if `launch` is given. */
export async function checkOllama(
  runtime: ProviderRuntime,
  port: number,
  signal: AbortSignal,
  launch?: () => void
): Promise<void> {
  const readVersion = (): Promise<{ version: string }> =>
    requestLocalServer(port, '/api/version', ollamaVersionSchema, { signal })
  const { version } = await readVersion().catch(() => {
    signal.throwIfAborted()
    if (!launch)
      throw new UserFacingError(
        'Ollama is not responding. Start its local server or check the configured port.'
      )
    if (!runtime.process?.running) launch()
    return waitForLocalServer('Ollama', readVersion, signal, () => {
      if (!runtime.process?.running)
        throw new UserFacingError('Ollama exited during startup. Check that its port is free.')
    })
  })
  runtime.status.version = version
  runtime.status.connection = runtime.process?.running ? 'owned' : 'external'
  const catalog = await requestLocalServer(port, '/api/tags', ollamaModelsSchema, { signal })
  const models: ProviderModel[] = []
  for (const { name } of catalog.models) {
    signal.throwIfAborted()
    const model = await readOllamaModel(port, name, signal)
    if (model) models.push(model)
  }
  const executable = await requestLocalServer(port, '/v1/models', openAiModelsSchema, { signal })
  const executableIds = new Set(executable.data.map(({ id }) => id))
  runtime.status.models = models.filter(({ id }) => executableIds.has(id))
  runtime.status.allowance = null
  runtime.status.allowanceFailure = 'Local Ollama does not expose an account allowance.'
}

/** Confirms a model can call tools and returns the context window Codex may use. */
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
