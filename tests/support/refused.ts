import assert from 'node:assert/strict'

/** Requires that a request was refused, and that it was refused for the expected reason. */
export function refused(reply: { ok: true } | { ok: false; error: string }, reason: RegExp): void {
  if (reply.ok) throw new Error('The request was not refused.')
  assert.match(reply.error, reason)
}
