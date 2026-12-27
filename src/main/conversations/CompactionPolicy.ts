import type { ConversationAttachment } from '../../shared/conversations.ts'
import type { ThreadContext } from '../providers/threadContext.ts'
import { unknownTokens } from '../providers/threadContext.ts'
import { UserFacingError } from '../UserFacingError.ts'

const bytesPerToken = 3

/** Conservative fallback when a runtime cannot report context measurements or capabilities. */
export const unknownThreadContext: ThreadContext = {
  maximum: unknownTokens,
  configured: unknownTokens,
  threshold: unknownTokens,
  used: unknownTokens,
  compaction: {
    automatic: 'unknown',
    manual: 'unknown',
    background: 'unknown'
  }
}

export type TurnFailureKind =
  'context_overflow' | 'quota' | 'authentication' | 'output' | 'cancelled' | 'other'

export type ContinuationReason =
  | 'oversized_first_request'
  | 'oversized_request'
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

/**
 * Typed backend signal returned when native context relief cannot make the current Turn fit
 * safely. Future continuation workflows consume this to decide whether a fresh scoped session can
 * safely resume the work.
 */
export interface ContinuationRequirement {
  readonly kind: 'continuation_required'
  readonly reason: ContinuationReason
  readonly conversationId: string
  readonly turnId: string
  readonly threadId: string | null
  readonly model: string | null
  /** Whether a fresh scoped session with a durable handoff could safely continue this request. */
  readonly freshSessionEligible: boolean
  /** Whether the Turn already executed tools or produced output before overflowing. */
  readonly partiallyExecuted: boolean
  readonly message: string
  readonly capacity: ContinuationCapacitySnapshot
}

/** User-facing error carrying a typed continuation requirement from synchronous Turn dispatch. */
export class ContinuationRequiredError extends UserFacingError {
  readonly requirement: ContinuationRequirement

  constructor(requirement: ContinuationRequirement, options?: ErrorOptions) {
    super(requirement.message, options)
    this.name = 'ContinuationRequiredError'
    this.requirement = requirement
  }
}

export function isContinuationRequiredError(error: unknown): error is ContinuationRequiredError {
  return error instanceof ContinuationRequiredError
}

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
  /** Optional catalog context limit fallback when the runtime reports neither max nor configured. */
  readonly catalogContextTokens?: number | null
  /** Whether the runtime thread already holds prior session history that compaction can shrink. */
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

const authenticationPattern =
  /\b(?:401|403|unauthorized|forbidden|authentication(?:_error)?|invalid[_\s-]*api[_\s-]*key|api[_\s-]*key.*(?:invalid|missing|expired|required)|not authenticated|expired[_\s-]*(?:token|credentials?)|login required|sign in|re-?authenticate)\b/i

const quotaPattern =
  /\b(?:429|insufficient[_\s-]*quota|quota(?:\s+(?:exceeded|limit|exhausted))?|rate[_\s-]*limit(?:ed|s)?|too many requests|billing|credit(?:s)?\s+(?:balance|exhausted|exceeded|limit)|usage[_\s-]*limit|allowance|spending[_\s-]*limit|plan[_\s-]*limit|tokens?\s+per\s+minute|requests?\s+per\s+minute|tpm|rpm)\b/i

const outputErrorPattern =
  /\b(?:max[_\s-]*output[_\s-]*tokens|max[_\s-]*tokens|output[_\s-]*(?:token|length|limit)|completion[_\s-]*(?:token|length|limit)|maximum output|response(?:s)?\s+(?:too long|exceeded|truncated)|assistant output exceeded|finish[_\s-]*reason[:=\s"']*length)\b/i

const contextOverflowPattern =
  /context[_\s-]*(?:length|window)[_\s-]*exceeded|maximum context length|exceeds? (?:the )?(?:available |model'?s? )?context (?:window|size|length|limit)|greater than (?:the )?context (?:length|window|size|limit)|ran out of room in the model'?s context window|prompt (?:is )?too long|input (?:is )?too long|too many (?:input )?tokens|input token count.*exceeds?|exceeds? the maximum number of (?:input )?tokens|context (?:window|length|limit) (?:exceeded|reached|full|overflow)|request exceeds? (?:the )?(?:maximum )?(?:context|input token) (?:limit|length|window|size)|token limit exceeded/i

const cancelledPattern = /\b(?:abort(?:ed)?|cancell?ed|interrupted)\b/i

export function estimateTextTokens(text: string): number {
  if (!text) return 0
  return Math.ceil(Buffer.byteLength(text, 'utf8') / bytesPerToken)
}

export function estimateAttachmentTokens(attachments: readonly ConversationAttachment[]): number {
  let total = 0
  for (const { mimeType, data } of attachments) {
    const decodedBytes = Buffer.byteLength(data, 'base64')
    if (mimeType.startsWith('image/')) {
      total += Math.max(256, Math.min(4_096, Math.ceil(decodedBytes / 768)))
    } else if (
      !mimeType ||
      mimeType.startsWith('text/') ||
      /json|xml|javascript|typescript|yaml|markdown|csv|svg/i.test(mimeType)
    ) {
      total += Math.ceil(decodedBytes / bytesPerToken)
    } else {
      total += Math.ceil(decodedBytes / 4)
    }
  }
  return total
}

export function estimateSkillsTokens(skills: readonly SkillEstimateInput[]): number {
  let total = 0
  for (const skill of skills) {
    total +=
      estimateTextTokens(skill.name) +
      estimateTextTokens(skill.description ?? '') +
      estimateTextTokens(skill.path ?? '') +
      32
  }
  return total
}

export function estimatePendingBudget({
  pendingInput,
  instructions,
  skills,
  attachments,
  attachmentPathListing
}: PendingBudgetInput): ContextBudgetEstimate {
  const instructionsTokens = estimateTextTokens(instructions)
  const skillsTokens = estimateSkillsTokens(skills)
  const attachmentsTokens =
    estimateAttachmentTokens(attachments) + estimateTextTokens(attachmentPathListing)
  const pendingInputTokens = estimateTextTokens(pendingInput)
  return {
    instructionsTokens,
    skillsTokens,
    attachmentsTokens,
    pendingInputTokens,
    totalPendingTokens: instructionsTokens + skillsTokens + attachmentsTokens + pendingInputTokens
  }
}

export function effectiveCapacityTokens(
  context: ThreadContext,
  catalogContextTokens?: number | null
): number | null {
  const maximum = context.maximum.status === 'measured' ? context.maximum.tokens : null
  const configured = context.configured.status === 'measured' ? context.configured.tokens : null
  if (maximum !== null && configured !== null) return Math.min(maximum, configured)
  if (configured !== null) return configured
  if (maximum !== null) return maximum
  return catalogContextTokens && catalogContextTokens > 0 ? catalogContextTokens : null
}

/** Reserves room for the model's answer and reasoning so input never packs to 100% of capacity. */
export function reservedOutputTokens(effectiveCapacity: number): number {
  const scaled = Math.floor(effectiveCapacity * 0.15)
  const floor = Math.min(1_024, Math.floor(effectiveCapacity * 0.25))
  return Math.min(16_384, Math.max(floor, scaled))
}

export function buildCapacitySnapshot(
  context: ThreadContext,
  pendingTokens: number,
  catalogContextTokens?: number | null
): ContinuationCapacitySnapshot {
  const effectiveTokens = effectiveCapacityTokens(context, catalogContextTokens)
  return {
    effectiveTokens,
    reservedOutputTokens: effectiveTokens !== null ? reservedOutputTokens(effectiveTokens) : null,
    usedTokens: context.used.status === 'measured' ? context.used.tokens : null,
    pendingTokens,
    thresholdTokens: context.threshold.status === 'measured' ? context.threshold.tokens : null
  }
}

/**
 * Classifies a Turn failure so only genuine context-window overflows participate in compaction or
 * continuation recovery. Quota, authentication, and output-length errors are explicitly excluded.
 */
export function classifyTurnError(error: unknown): TurnFailureKind {
  if (isContinuationRequiredError(error)) return 'context_overflow'
  if (error instanceof Error && error.name === 'AbortError') return 'cancelled'
  const text = extractErrorText(error)
  if (!text) return 'other'
  if (authenticationPattern.test(text)) return 'authentication'
  if (quotaPattern.test(text)) return 'quota'
  if (outputErrorPattern.test(text)) return 'output'
  if (contextOverflowPattern.test(text)) return 'context_overflow'
  if (cancelledPattern.test(text)) return 'cancelled'
  return 'other'
}

export function isContextOverflowError(error: unknown): boolean {
  return classifyTurnError(error) === 'context_overflow'
}

export function continuationMessage(reason: ContinuationReason, detail?: string): string {
  switch (reason) {
    case 'oversized_first_request':
      return 'This request exceeds the available context window for a new session. Reduce the prompt, instructions, or attachments, or choose a model with a larger context.'
    case 'oversized_request':
      return 'This request alone exceeds the available context window even after compacting prior history. Reduce the prompt or attachments, or choose a model with a larger context.'
    case 'native_compaction_unsupported':
      return 'This session exceeds the available context window and the runtime does not support native compaction. Start a continuation session to proceed.'
    case 'native_compaction_failed':
      return detail
        ? `Native compaction failed (${detail}). Start a continuation session to proceed.`
        : 'Native compaction failed before this Turn could run. Start a continuation session to proceed.'
    case 'native_compaction_cancelled':
      return 'Native compaction was cancelled before this Turn could run. Start a continuation session or retry to proceed.'
    case 'compaction_insufficient':
      return 'This session still exceeds the available context window after native compaction. Start a continuation session to proceed.'
    case 'repeated_overflow':
      return 'The runtime still reported a context window overflow after bounded native compaction recovery. Start a continuation session to proceed.'
    case 'partially_executed_turn':
      return 'The Turn exceeded the available context window after work had already started, so it was not retried automatically. Review the partial progress before continuing.'
  }
}

export function createContinuationRequirement(params: {
  reason: ContinuationReason
  conversationId: string
  turnId: string
  threadId: string | null
  model: string | null
  capacity: ContinuationCapacitySnapshot
  detail?: string
}): ContinuationRequirement {
  const { reason, conversationId, turnId, threadId, model, capacity, detail } = params
  const partiallyExecuted = reason === 'partially_executed_turn'
  const freshSessionEligible =
    !partiallyExecuted && reason !== 'oversized_first_request' && reason !== 'oversized_request'
  return {
    kind: 'continuation_required',
    reason,
    conversationId,
    turnId,
    threadId,
    model,
    freshSessionEligible,
    partiallyExecuted,
    message: continuationMessage(reason, detail),
    capacity
  }
}

/**
 * Decides whether a Turn can dispatch directly, should request native compaction first, or
 * requires a typed continuation because native relief cannot safely make it fit.
 */
export function evaluatePreDispatchPolicy({
  context,
  catalogContextTokens,
  hasExistingSession,
  pending,
  compactionAlreadyAttempted
}: PreDispatchPolicyInput): PreDispatchDecision {
  const capacity = buildCapacitySnapshot(context, pending.totalPendingTokens, catalogContextTokens)
  const { effectiveTokens, reservedOutputTokens: reserved, usedTokens, thresholdTokens } = capacity
  const safeCapacity =
    effectiveTokens !== null && reserved !== null ? Math.max(0, effectiveTokens - reserved) : null

  if (safeCapacity !== null && pending.totalPendingTokens > safeCapacity) {
    const reason: ContinuationReason = hasExistingSession
      ? 'oversized_request'
      : 'oversized_first_request'
    return {
      action: 'require_continuation',
      reason,
      freshSessionEligible: false,
      partiallyExecuted: false,
      message: continuationMessage(reason),
      capacity
    }
  }

  if (!hasExistingSession || usedTokens === null) {
    return { action: 'dispatch', capacity }
  }

  const projectedUsed = usedTokens + pending.totalPendingTokens
  const exceedsSafeCapacity = safeCapacity !== null && projectedUsed > safeCapacity
  const crossesThreshold = thresholdTokens !== null && projectedUsed >= thresholdTokens

  if (!exceedsSafeCapacity && !crossesThreshold) {
    return { action: 'dispatch', capacity }
  }

  const autoManaged = context.compaction.automatic === 'supported'
  if (autoManaged) {
    if (!exceedsSafeCapacity) {
      return { action: 'dispatch', capacity }
    }
    if (compactionAlreadyAttempted) {
      return {
        action: 'require_continuation',
        reason: 'compaction_insufficient',
        freshSessionEligible: true,
        partiallyExecuted: false,
        message: continuationMessage('compaction_insufficient'),
        capacity
      }
    }
    if (context.compaction.manual === 'supported') {
      return { action: 'compact', capacity, allowDispatchIfUnsupported: true }
    }
    return { action: 'dispatch', capacity }
  }

  if (compactionAlreadyAttempted) {
    if (exceedsSafeCapacity) {
      return {
        action: 'require_continuation',
        reason: 'compaction_insufficient',
        freshSessionEligible: true,
        partiallyExecuted: false,
        message: continuationMessage('compaction_insufficient'),
        capacity
      }
    }
    return { action: 'dispatch', capacity }
  }

  if (context.compaction.manual === 'unsupported') {
    if (exceedsSafeCapacity) {
      return {
        action: 'require_continuation',
        reason: 'native_compaction_unsupported',
        freshSessionEligible: true,
        partiallyExecuted: false,
        message: continuationMessage('native_compaction_unsupported'),
        capacity
      }
    }
    return { action: 'dispatch', capacity }
  }

  return {
    action: 'compact',
    capacity,
    allowDispatchIfUnsupported: !exceedsSafeCapacity
  }
}

function extractErrorText(error: unknown): string {
  if (typeof error === 'string') return error
  if (error instanceof Error) {
    const causeText =
      typeof error.cause === 'string'
        ? error.cause
        : error.cause instanceof Error
          ? error.cause.message
          : ''
    return causeText ? `${error.message} ${causeText}` : error.message
  }
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const { message } = error as { message: unknown }
    return typeof message === 'string' ? message : ''
  }
  return ''
}
