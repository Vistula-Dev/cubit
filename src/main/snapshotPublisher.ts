import { isDeepStrictEqual } from 'node:util'
import type { z } from 'zod'
/** Keep a detached copy since the service may mutate parts of its snapshot in place. */
export function snapshotPublisher<T>(
  read: () => T,
  schema: z.ZodType<T>,
  publish: (value: T) => void
): () => void {
  let previous = schema.safeParse(read()).data
  return () => {
    const current = read()
    if (isDeepStrictEqual(previous, current)) return
    const result = schema.safeParse(current)
    if (result.success) {
      previous = result.data
      publish(result.data)
    }
  }
}
