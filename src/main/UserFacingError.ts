/** An error whose message was written for the user. Any other error is replaced in replies. */
export class UserFacingError extends Error {}

let report: (error: unknown) => void = () => {}

/** Sets where errors go when the user sees only a general message instead of them. */
export function reportUnexpectedErrors(reporter: (error: unknown) => void): void {
  report = reporter
}

/** The message to show for an error, at most 300 characters long. Reports unexpected errors. */
export function userMessage(error: unknown, fallback: string): string {
  if (error instanceof UserFacingError) return error.message.slice(0, 300)
  report(error)
  return fallback.slice(0, 300)
}
