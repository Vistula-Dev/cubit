import { z } from 'zod'

/** What a request channel answers: fields every reply has, plus the fields one action adds. */
export interface ReplyContract {
  success: z.ZodRawShape
  failure: z.ZodRawShape
  actions: Record<string, z.ZodRawShape>
}

/** Zod infers `Record<string, never>` from an empty shape, which would forbid every other field. */
type Fields<Shape extends z.ZodRawShape> = [keyof Shape] extends [never]
  ? unknown
  : z.infer<z.ZodObject<Shape>>
type ActionFields<Contract extends ReplyContract, Action> = Action extends keyof Contract['actions']
  ? Fields<Contract['actions'][Action]>
  : unknown

export type FailedReply<Contract extends ReplyContract = ReplyContract> = {
  ok: false
  error: string
} & Fields<Contract['failure']>

export type ActionReply<Contract extends ReplyContract, Action extends string> =
  | (Action extends unknown
      ? { ok: true } & Fields<Contract['success']> & ActionFields<Contract, Action>
      : never)
  | FailedReply<Contract>

/** Why a request failed, or null when it did not. */
export function replyError(reply: { ok: true } | { ok: false; error: string }): string | null {
  return reply.ok ? null : reply.error
}

/** Builds the schema that a reply to a request must match. */
export function replySchemaFor<Contract extends ReplyContract, Request extends { action: string }>(
  contract: Contract,
  request: Request
): z.ZodType<ActionReply<Contract, Request['action']>> {
  return z.discriminatedUnion('ok', [
    z
      .object({ ok: z.literal(true), ...contract.success, ...contract.actions[request.action] })
      .strict(),
    z
      .object({ ok: z.literal(false), error: z.string().min(1).max(500), ...contract.failure })
      .strict()
  ]) as unknown as z.ZodType<ActionReply<Contract, Request['action']>>
}

/** The action a request names, before the request itself is known to be valid. */
export function requestedAction(request: unknown): { action: string } {
  return z.object({ action: z.string() }).safeParse(request).data ?? { action: '' }
}
