import type { JsonValue } from './drafts.ts'

/** Whether two values are saved as the same text. */
export function sameValue(a: JsonValue | undefined, b: JsonValue | undefined): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}
