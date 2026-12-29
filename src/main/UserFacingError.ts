/** An error whose message was written for the user. Any other error is replaced in replies. */
export class UserFacingError extends Error {}

/** Names every working Run, so it is never shortened. It is answered but never saved. */
export class RunLimitError extends UserFacingError {}

/** Each error counts once, however many times it is rethrown and answered. */
const reported = new WeakSet<object>()

let report = (error: unknown): void => console.error('Unexpected application error:', error)

/** Sets where errors go when the user sees only a general message instead of them. */
export function reportUnexpectedErrors(reporter: (error: unknown) => void): void {
  report = reporter
}

/** Records a failure that no reply will carry, and the cause of one that a reply explains. */
export function reportUnexpectedError(error: unknown): void {
  if (error instanceof UserFacingError) {
    // The user reads what happened; the technical cause is only kept in the log.
    if (error.cause === undefined || reported.has(error)) return
    reported.add(error)
    console.error(error.message, error.cause)
    return
  }
  if (typeof error === 'object' && error !== null) {
    if (reported.has(error)) return
    reported.add(error)
  }
  report(error)
}

/**
 * The message to show for an error, at most 300 characters long unless it names the Runs at the
 * limit. Reports unexpected errors.
 */
export function userMessage(error: unknown, fallback: string): string {
  reportUnexpectedError(error)
  if (error instanceof RunLimitError) return error.message
  return (error instanceof UserFacingError ? error.message : fallback).slice(0, 300)
}
