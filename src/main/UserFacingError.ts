/** An error whose message was written for the user. Any other error is replaced in replies. */
export class UserFacingError extends Error {}

/** The message to show for an error, at most 300 characters long. */
export function userMessage(error: unknown, fallback: string): string {
  return (error instanceof UserFacingError ? error.message : fallback).slice(0, 300)
}
