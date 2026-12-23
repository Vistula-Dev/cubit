import type { z } from 'zod'
import { userMessage } from './UserFacingError.ts'

interface RequestMessages {
  invalid: string
  /** Shown for an unexpected error, whose own text stays in the diagnostics. */
  failed: string
}

/** Answers a request from the interface, which always gets a reply it can show. */
export async function answerRequest<Request, Reply>(
  schema: z.ZodType<Request>,
  input: unknown,
  messages: RequestMessages,
  answer: (request: Request) => Promise<Reply>
): Promise<Reply | { ok: false; error: string }> {
  const request = schema.safeParse(input)
  if (!request.success) return { ok: false, error: messages.invalid }
  try {
    return await answer(request.data)
  } catch (error) {
    return { ok: false, error: userMessage(error, messages.failed) }
  }
}
