import type { ConversationAttachment } from '../../shared/conversations.ts'
import type { ThreadContext } from '../providers/threadContext.ts'
import { unknownTokens } from '../providers/threadContext.ts'
import { UserFacingError } from '../UserFacingError.ts'

export const unknownThreadContext: ThreadContext = {
  maximum: unknownTokens,
  configured: unknownTokens,
  threshold: unknownTokens,
  used: unknownTokens,
  compaction: { automatic: 'unknown', manual: 'unknown', background: 'unknown' }
}

export type TurnFailureKind =
  'context_overflow' | 'quota' | 'authentication' | 'output' | 'cancelled' | 'other'

export type ContinuationReason =
  | 'oversized_first_request'
  | 'oversized_request'
  | 'oversized_handoff'
  | 'native_compaction_unsupported'
  | 'native_compaction_failed'
  | 'native_compaction_cancelled'
  | 'compaction_insufficient'
  | 'repeated_overflow'
  | 'partially_executed_turn'

export interface ContinuationCapacitySnapshot {
  readonly effectiveTokens: number | null
  readonly reservedOutputTokens: number | null
  readonly usedTokens: number | null
  readonly pendingTokens: number
  readonly thresholdTokens: number | null
}

export interface ContinuationRequirement {
  readonly kind: 'continuation_required'
  readonly reason: ContinuationReason
  readonly conversationId: string
  readonly turnId: string
  readonly threadId: string | null
  readonly model: string | null
  readonly freshSessionEligible: boolean
  readonly partiallyExecuted: boolean
  readonly message: string
  readonly capacity: ContinuationCapacitySnapshot
}

export class ContinuationRequiredError extends UserFacingError {
  readonly requirement: ContinuationRequirement
  constructor(requirement: ContinuationRequirement, options?: ErrorOptions) {
    super(requirement.message, options)
    this.name = 'ContinuationRequiredError'
    this.requirement = requirement
  }
}

export const isContinuationRequiredError = (error: unknown): error is ContinuationRequiredError =>
  error instanceof ContinuationRequiredError

export interface SkillEstimateInput {
  readonly name: string
  readonly description?: string
  readonly path?: string
}

export interface ContextBudgetEstimate {
  readonly instructionsTokens: number
  readonly skillsTokens: number
  readonly attachmentsTokens: number
  readonly pendingInputTokens: number
  readonly totalPendingTokens: number
}

export interface PendingBudgetInput {
  readonly pendingInput: string
  readonly instructions: string
  readonly skills: readonly SkillEstimateInput[]
  readonly attachments: readonly ConversationAttachment[]
  readonly attachmentPathListing: string
}

export interface PreDispatchPolicyInput {
  readonly context: ThreadContext
  readonly catalogContextTokens?: number | null
  readonly hasExistingSession: boolean
  readonly pending: ContextBudgetEstimate
  readonly compactionAlreadyAttempted: boolean
}

export type PreDispatchDecision =
  | { readonly action: 'dispatch'; readonly capacity: ContinuationCapacitySnapshot }
  | {
      readonly action: 'compact'
      readonly capacity: ContinuationCapacitySnapshot
      readonly allowDispatchIfUnsupported: boolean
    }
  | {
      readonly action: 'require_continuation'
      readonly reason: ContinuationReason
      readonly freshSessionEligible: boolean
      readonly partiallyExecuted: boolean
      readonly message: string
      readonly detail?: string
      readonly capacity: ContinuationCapacitySnapshot
    }

const authRe =
  /\b(?:401|403|unauthorized|forbidden|authentication(?:_error)?|invalid[_\s-]*api[_\s-]*key|api[_\s-]*key.*(?:invalid|missing|expired|required)|not authenticated|expired[_\s-]*(?:token|credentials?)|login required|sign in|re-?authenticate)\b/i
const quotaRe =
  /\b(?:429|insufficient[_\s-]*quota|quota|rate[_\s-]*limit|too many requests|billing|credit(?:s)?\s+(?:balance|exhausted|exceeded|limit)|usage[_\s-]*limit|allowance|spending[_\s-]*limit|plan[_\s-]*limit|(?:tokens?|requests?)\s+per\s+minute|tpm|rpm)\b/i
const outputRe =
  /\b(?:max[_\s-]*(?:output[_\s-]*)?tokens|(?:output|completion)[_\s-]*(?:token|length|limit)|maximum output|response(?:s)?\s+(?:too long|exceeded|truncated)|assistant output exceeded|finish[_\s-]*reason[:=\s"']*length)\b/i
const overflowRe =
  /context[_\s-]*(?:length|window)[_\s-]*exceeded|maximum context length|exceeds? (?:the )?(?:available |model'?s? )?context (?:window|size|length|limit)|greater than (?:the )?context (?:length|window|size|limit)|ran out of room in the model'?s context window|(?:prompt|input) (?:is )?too long|too many (?:input )?tokens|input token count.*exceeds?|exceeds? the maximum number of (?:input )?tokens|context (?:window|length|limit) (?:exceeded|reached|full|overflow)|request exceeds? (?:the )?(?:maximum )?(?:context|input token) (?:limit|length|window|size)|token limit exceeded/i
const cancelRe = /\b(?:abort(?:ed)?|cancell?ed|interrupted)\b/i
const textMimeRe = /json|xml|javascript|typescript|yaml|markdown|csv|svg/i

const msgs: Record<ContinuationReason, string> = {
  oversized_first_request: 'Request exceeds the available context window for a new session.',
  oversized_request: 'Request exceeds the available context window even after compaction.',
  oversized_handoff:
    'The decisions and records that this Conversation must keep do not fit in a new session with this request. Shorten the request or choose a model with a larger context.',
  native_compaction_unsupported:
    'Session exceeds the available context window; native compaction is unsupported.',
  native_compaction_failed: 'Native compaction failed.',
  native_compaction_cancelled: 'Native compaction was cancelled.',
  compaction_insufficient: 'Session still exceeds the available context window after compaction.',
  repeated_overflow: 'Context window overflow persisted after bounded compaction recovery.',
  partially_executed_turn: 'Turn exceeded the available context window after work started.'
}

export const estimateTextTokens = (text: string): number =>
  text ? Math.ceil(Buffer.byteLength(text, 'utf8') / 3) : 0

export function estimatePendingBudget(i: PendingBudgetInput): ContextBudgetEstimate {
  const tok = estimateTextTokens
  const instructionsTokens = tok(i.instructions)
  let skillsTokens = 0
  for (const s of i.skills)
    skillsTokens += tok(s.name) + tok(s.description ?? '') + tok(s.path ?? '') + 32
  let attachmentsTokens = tok(i.attachmentPathListing)
  for (const { mimeType, data } of i.attachments) {
    const b = Buffer.byteLength(data, 'base64')
    attachmentsTokens += mimeType.startsWith('image/')
      ? Math.max(256, Math.min(4_096, Math.ceil(b / 768)))
      : !mimeType || mimeType.startsWith('text/') || textMimeRe.test(mimeType)
        ? Math.ceil(b / 3)
        : Math.ceil(b / 4)
  }
  const pendingInputTokens = tok(i.pendingInput)
  return {
    instructionsTokens,
    skillsTokens,
    attachmentsTokens,
    pendingInputTokens,
    totalPendingTokens: instructionsTokens + skillsTokens + attachmentsTokens + pendingInputTokens
  }
}

export function effectiveCapacityTokens(
  ctx: ThreadContext,
  catalog?: number | null
): number | null {
  const max = ctx.maximum.status === 'measured' ? ctx.maximum.tokens : null
  const cfg = ctx.configured.status === 'measured' ? ctx.configured.tokens : null
  return max !== null && cfg !== null
    ? Math.min(max, cfg)
    : (cfg ?? max ?? (catalog && catalog > 0 ? catalog : null))
}

export const reservedOutputTokens = (cap: number): number =>
  Math.min(16_384, Math.max(Math.min(1_024, Math.floor(cap * 0.25)), Math.floor(cap * 0.15)))

export function buildCapacitySnapshot(
  ctx: ThreadContext,
  pendingTokens: number,
  catalog?: number | null
): ContinuationCapacitySnapshot {
  const effectiveTokens = effectiveCapacityTokens(ctx, catalog)
  return {
    effectiveTokens,
    reservedOutputTokens: effectiveTokens !== null ? reservedOutputTokens(effectiveTokens) : null,
    usedTokens: ctx.used.status === 'measured' ? ctx.used.tokens : null,
    pendingTokens,
    thresholdTokens: ctx.threshold.status === 'measured' ? ctx.threshold.tokens : null
  }
}

export function classifyTurnError(err: unknown): TurnFailureKind {
  if (isContinuationRequiredError(err)) return 'context_overflow'
  if (err instanceof Error && err.name === 'AbortError') return 'cancelled'
  const t = errorText(err)
  if (!t) return 'other'
  if (authRe.test(t)) return 'authentication'
  if (quotaRe.test(t)) return 'quota'
  if (outputRe.test(t)) return 'output'
  if (overflowRe.test(t)) return 'context_overflow'
  return cancelRe.test(t) ? 'cancelled' : 'other'
}

export function isLostSessionError(error: unknown): boolean {
  const kind = classifyTurnError(error)
  return (
    kind === 'other' &&
    /\b(?:(?:thread|session|conversation)(?: (?:id )?\S+)? (?:was )?(?:not found|does not exist|lost)|no (?:conversation|session) found with session id|no rollout found for thread)\b/i.test(
      errorText(error)
    )
  )
}

function errorText(err: unknown): string {
  return typeof err === 'string'
    ? err
    : err instanceof Error
      ? `${err.message} ${typeof err.cause === 'string' ? err.cause : err.cause instanceof Error ? err.cause.message : ''}`
      : typeof err === 'object' &&
          err !== null &&
          'message' in err &&
          typeof (err as { message: unknown }).message === 'string'
        ? (err as { message: string }).message
        : ''
}

export const isContextOverflowError = (err: unknown): boolean =>
  classifyTurnError(err) === 'context_overflow'

export const continuationMessage = (r: ContinuationReason, detail?: string): string =>
  r === 'native_compaction_failed' && detail ? `Native compaction failed (${detail}).` : msgs[r]

export function continuationDecision(
  reason: ContinuationReason,
  capacity: ContinuationCapacitySnapshot,
  detail?: string
): Extract<PreDispatchDecision, { action: 'require_continuation' }> {
  const partiallyExecuted = reason === 'partially_executed_turn'
  return {
    action: 'require_continuation',
    reason,
    freshSessionEligible:
      !partiallyExecuted &&
      reason !== 'oversized_first_request' &&
      reason !== 'oversized_request' &&
      reason !== 'oversized_handoff',
    partiallyExecuted,
    message: continuationMessage(reason, detail),
    ...(detail ? { detail } : {}),
    capacity
  }
}

export function createContinuationRequirement(p: {
  reason: ContinuationReason
  conversationId: string
  turnId: string
  threadId: string | null
  model: string | null
  capacity: ContinuationCapacitySnapshot
  detail?: string
}): ContinuationRequirement {
  const { detail, ...rest } = p
  const { freshSessionEligible, partiallyExecuted, message } = continuationDecision(
    rest.reason,
    rest.capacity,
    detail
  )
  return {
    kind: 'continuation_required',
    ...rest,
    freshSessionEligible,
    partiallyExecuted,
    message
  }
}

export function evaluatePreDispatchPolicy(i: PreDispatchPolicyInput): PreDispatchDecision {
  const capacity = buildCapacitySnapshot(
    i.context,
    i.pending.totalPendingTokens,
    i.catalogContextTokens
  )
  const {
    effectiveTokens: eff,
    reservedOutputTokens: res,
    usedTokens: used,
    thresholdTokens: thr
  } = capacity
  const safe = eff !== null && res !== null ? Math.max(0, eff - res) : null
  if (safe !== null && i.pending.totalPendingTokens > safe)
    return continuationDecision(
      i.hasExistingSession ? 'oversized_request' : 'oversized_first_request',
      capacity
    )
  if (!i.hasExistingSession || used === null) return { action: 'dispatch', capacity }
  const projected = used + i.pending.totalPendingTokens
  const overSafe = safe !== null && projected > safe
  const overThr = thr !== null && projected >= thr
  if (!overSafe && !overThr) return { action: 'dispatch', capacity }
  const { automatic, manual } = i.context.compaction
  if (automatic === 'supported' && !overSafe) return { action: 'dispatch', capacity }
  if (i.compactionAlreadyAttempted)
    return overSafe
      ? continuationDecision('compaction_insufficient', capacity)
      : { action: 'dispatch', capacity }
  if (automatic === 'supported')
    return manual === 'supported'
      ? { action: 'compact', capacity, allowDispatchIfUnsupported: true }
      : { action: 'dispatch', capacity }
  if (manual === 'unsupported')
    return overSafe
      ? continuationDecision('native_compaction_unsupported', capacity)
      : { action: 'dispatch', capacity }
  return { action: 'compact', capacity, allowDispatchIfUnsupported: !overSafe }
}
