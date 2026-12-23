import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { UserFacingError } from '../../UserFacingError.ts'

export interface LocalModelMetadata {
  contextWindow: number
}

export const defaultContextWindow = 32_768
/** The models that a local server offers to Codex. */
export const openAiModelsSchema = z.object({
  data: z.array(z.object({ id: z.string().min(1).max(200) })).max(10000)
})
const responseMaxBytes = 4 * 1024 * 1024
const startupTimeoutMs = 15_000

/** Reads one JSON reply from a model server on this machine. */
export async function requestLocalServer<T>(
  port: number,
  path: string,
  schema: z.ZodType<T>,
  { signal, body }: { signal?: AbortSignal; body?: object } = {}
): Promise<T> {
  const timeout = AbortSignal.timeout(5000)
  try {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      redirect: 'error',
      ...(body
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
          }
        : {})
    })
    if (!response.ok || !response.body) throw new Error(`HTTP status ${response.status}`)
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > responseMaxBytes) throw new Error('Oversized response')
        chunks.push(value)
      }
    } finally {
      await reader.cancel()
    }
    return schema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')))
  } catch (error) {
    throw new UserFacingError(
      'Provider did not return a valid local response. Check its port and version.',
      { cause: error }
    )
  }
}

/** Whether a server still answers and offers a model, which costs far less than a full check. */
export async function offersLocalModel(
  port: number,
  model: string,
  signal: AbortSignal
): Promise<boolean> {
  try {
    const { data } = await requestLocalServer(port, '/v1/models', openAiModelsSchema, { signal })
    return data.some(({ id }) => id === model)
  } catch {
    signal.throwIfAborted()
    return false
  }
}

/** Repeats a request until a server that is starting answers it. */
export async function waitForLocalServer<T>(
  name: string,
  read: () => Promise<T>,
  signal: AbortSignal,
  assertStarting: () => void = () => {}
): Promise<T> {
  const deadline = Date.now() + startupTimeoutMs
  for (;;) {
    signal.throwIfAborted()
    assertStarting()
    try {
      return await read()
    } catch (error) {
      if (Date.now() >= deadline)
        throw new UserFacingError(`${name} startup timed out. Check that its port is free.`, {
          cause: error
        })
    }
    await delay(250, undefined, { signal })
  }
}
