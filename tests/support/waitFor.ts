import { setTimeout as delay } from 'node:timers/promises'

/** Loaded CI runners can take seconds, so only a stuck test reaches this limit. */
const timeout = 12_000

/** Resolves with the first truthy value that `read` gives. A timeout shows what never came. */
export async function waitFor<Value>(
  read: () => Value | Promise<Value>
): Promise<NonNullable<Value>> {
  const deadline = Date.now() + timeout
  for (;;) {
    const value = await read()
    if (value) return value
    if (Date.now() > deadline) throw new Error(`Timed out waiting for: ${read}`)
    await delay(10)
  }
}
