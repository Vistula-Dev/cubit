import { homedir } from 'node:os'
import { UserFacingError } from '../../UserFacingError.ts'
import { providerEnvironment } from '../discovery.ts'
import { OwnedProcess } from '../OwnedProcess.ts'
import { requireExecutable } from '../ProviderRuntime.ts'
import type { LocalCheck } from './LocalProvider.ts'
import { z } from 'zod'
import {
  defaultContextWindow,
  openAiModelsSchema,
  requestLocalServer,
  waitForLocalServer,
  type LocalModelMetadata
} from './localServer.ts'

export const lmStudioModelsSchema = z.object({
  models: z
    .array(
      z.object({
        key: z.string().min(1).max(200),
        display_name: z.string().min(1).max(200),
        type: z.string().max(100),
        max_context_length: z.number().int().positive().max(10_000_000).optional(),
        loaded_instances: z
          .array(
            z.object({
              config: z.object({
                context_length: z.number().int().positive().max(10_000_000).optional()
              })
            })
          )
          .optional(),
        capabilities: z
          .object({
            trained_for_tool_use: z.boolean().optional(),
            vision: z.boolean().optional(),
            reasoning: z.unknown().optional()
          })
          .optional()
      })
    )
    .max(10000)
})

const commandTimeoutMs = 15_000

async function runLmStudioCommand(
  executable: string,
  args: string[],
  signal: AbortSignal
): Promise<void> {
  const child = new OwnedProcess({
    executable,
    args,
    env: providerEnvironment(),
    cwd: homedir(),
    output: 'ignore'
  })
  const cancel = (): void => void child.stop()
  signal.addEventListener('abort', cancel, { once: true })
  const timer = setTimeout(cancel, commandTimeoutMs)
  try {
    await child.wait()
    signal.throwIfAborted()
  } catch (error) {
    await child.stop()
    signal.throwIfAborted()
    throw new UserFacingError('LM Studio command failed. Check the selected lms executable.', {
      cause: error
    })
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
  }
}

export async function checkLmStudio({ runtime, port, signal, start }: LocalCheck): Promise<void> {
  const readModels = (): Promise<z.infer<typeof lmStudioModelsSchema>> =>
    requestLocalServer(port, '/api/v1/models', lmStudioModelsSchema, { signal })
  const { models } = await readModels().catch(async () => {
    signal.throwIfAborted()
    if (!start)
      throw new UserFacingError(
        'LM Studio is not responding. Start its local server or check the configured port.'
      )
    await runLmStudioCommand(
      requireExecutable(runtime),
      ['server', 'start', '--port', String(port), '--bind', '127.0.0.1'],
      signal
    )
    return waitForLocalServer('LM Studio', readModels, signal)
  })
  // The lms command only asks the LM Studio app to serve, so Cubit never owns that process.
  runtime.status.connection = 'external'
  runtime.status.version = null
  runtime.status.authenticated = null
  const executable = await requestLocalServer(port, '/v1/models', openAiModelsSchema, { signal })
  const executableIds = new Set(executable.data.map(({ id }) => id))
  runtime.status.models = models
    .filter(({ type, key }) => type === 'llm' && executableIds.has(key))
    .map((model) => ({
      id: model.key,
      name: model.display_name,
      efforts: null,
      defaultEffort: null,
      thinking: null,
      capabilities: {
        images: model.capabilities?.vision ?? null,
        fileReferences: model.capabilities?.trained_for_tool_use ?? null,
        imageMimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
        maxContextTokens: model.max_context_length ?? null,
        configuredContextTokens:
          model.loaded_instances?.length === 1
            ? (model.loaded_instances[0].config.context_length ?? null)
            : null
      }
    }))
  runtime.status.allowanceFailure = 'Local LM Studio does not expose an account allowance.'
}

export async function readLmStudioModelMetadata(
  port: number,
  model: string
): Promise<LocalModelMetadata> {
  const { models } = await requestLocalServer(port, '/api/v1/models', lmStudioModelsSchema)
  const selected = models.find(({ key }) => key === model)
  if (!selected) throw new UserFacingError('The selected Model Target is unavailable.')
  if (selected.capabilities?.trained_for_tool_use === false)
    throw new UserFacingError('The selected local model does not support tool calling.')
  const loaded = (selected.loaded_instances ?? []).flatMap(({ config }) =>
    config.context_length ? [config.context_length] : []
  )
  return {
    contextWindow: loaded.length
      ? Math.max(...loaded)
      : (selected.max_context_length ?? defaultContextWindow)
  }
}
