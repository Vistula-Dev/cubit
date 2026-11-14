import { z } from 'zod'
import { rateLimitSchema, type Allowance } from '../../shared/providers.ts'

type RateLimits = z.infer<typeof rateLimitSchema>

/** Codex's `account/rateLimits/updated` notification; Claude Code Turns emit the same shape. */
export const rateLimitsUpdatedSchema = z.object({
  method: z.literal('account/rateLimits/updated'),
  params: z.object({
    rateLimits: rateLimitSchema.extend({
      limitId: z.string().min(1).max(200).nullable().optional()
    })
  })
})
export type RateLimitsUpdate = z.infer<typeof rateLimitsUpdatedSchema>['params']['rateLimits']

// Updates may carry one window only; an omitted window keeps its previous value.
function mergeWindows(
  previous: RateLimits | null | undefined,
  update: RateLimitsUpdate
): RateLimits {
  return {
    primary: update.primary !== undefined ? update.primary : previous?.primary,
    secondary: update.secondary !== undefined ? update.secondary : previous?.secondary
  }
}

/** Applies a live rate-limit update. `mainLimitId` names the provider's account-wide limit. */
export function mergeAllowance(
  previous: Allowance | null,
  update: RateLimitsUpdate,
  mainLimitId: string
): Allowance {
  const limitId = update.limitId ?? mainLimitId
  const groups = previous?.rateLimitsByLimitId
  const next: Allowance = { ...previous }
  if (limitId === mainLimitId) next.rateLimits = mergeWindows(previous?.rateLimits, update)
  if (limitId !== mainLimitId || (groups && limitId in groups)) {
    // Grouped limits replace the main ones in the Usage panel, so a new group keeps the main limit.
    const base =
      groups && Object.keys(groups).length
        ? groups
        : previous?.rateLimits
          ? { [mainLimitId]: previous.rateLimits }
          : {}
    next.rateLimitsByLimitId = { ...base, [limitId]: mergeWindows(base[limitId], update) }
  }
  return next
}
