import type { ProviderModel } from '../../../shared/providers.ts'
import { UserFacingError } from '../../UserFacingError.ts'
import type { OwnedProcess } from '../OwnedProcess.ts'
import { modelsPageSchema } from '../runtimeMessages.ts'
import { readCodexContextConfig } from './codexContext.ts'

/** Reads every page of the Codex model catalog and lists its default model first. */
export async function listCodexModels(
  process: Pick<OwnedProcess, 'request'>,
  signal: AbortSignal
): Promise<ProviderModel[]> {
  const { window } = await readCodexContextConfig(process, undefined, signal)
  const models = new Map<string, ProviderModel>()
  const cursors = new Set<string>()
  let count = 0
  let defaultModel: string | undefined
  let cursor: string | null | undefined
  do {
    signal.throwIfAborted()
    const page = await process.request(
      'model/list',
      { limit: 100, ...(cursor ? { cursor } : {}) },
      modelsPageSchema,
      15000,
      signal
    )
    defaultModel ??= page.data.find(({ isDefault }) => isDefault)?.model
    for (const model of page.data)
      models.set(model.model, {
        id: model.model,
        name: model.displayName,
        efforts: model.supportedReasoningEfforts.map((effort) => effort.reasoningEffort),
        defaultEffort: model.defaultReasoningEffort ?? null,
        thinking: null,
        capabilities: {
          // Codex documents text + image as the compatibility default for older catalogs.
          images: (model.inputModalities ?? ['text', 'image']).includes('image'),
          fileReferences: true,
          imageMimeTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
          maxContextTokens: null,
          configuredContextTokens: window ?? null
        }
      })
    count += page.data.length
    cursor = page.nextCursor
    if (count > 10000 || (cursor && cursors.has(cursor)))
      throw new UserFacingError('Provider model pagination exceeded its limit.')
    if (cursor) cursors.add(cursor)
  } while (cursor)
  return [...models.values()].sort(
    (a, b) => Number(b.id === defaultModel) - Number(a.id === defaultModel)
  )
}
