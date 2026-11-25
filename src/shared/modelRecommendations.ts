import type { ConversationModelTarget } from './conversations.ts'
import type { ProviderModel, ProviderStatus } from './providers.ts'
import type { PreferenceKey } from './settings.ts'

type Weight = 'heavy' | 'medium' | 'light'

/** Every per-step model setting, grouped by how much reasoning the step needs. */
export const recommendedSteps = {
  'planning.planningTarget': 'heavy',
  'implementation.target': 'heavy',
  'ideas.specificationTarget': 'heavy',
  'review.target': 'medium',
  'ideas.discussionTarget': 'medium',
  'ideas.discoveryTarget': 'medium',
  'ideas.breakdownTarget': 'medium',
  'planning.estimateTarget': 'light',
  'git.commitMessageTarget': 'light',
  'git.pullRequestSummaryTarget': 'light'
} as const satisfies Partial<Record<PreferenceKey, Weight>>
export type RecommendedStep = keyof typeof recommendedSteps

export interface ModelRecommendation {
  /** Identifies the providers and plans the recommendation was made for. */
  key: string
  targets: Record<RecommendedStep, ConversationModelTarget>
}

// Larger subscriptions get stronger models (Claude) or more reasoning (Codex).
const largeClaudePlan = /max|team|enterprise/i
const largeCodexPlan = /pro|team|business|enterprise/i
const claudeTiers: Record<'small' | 'large', Record<Weight, [string, string]>> = {
  small: { heavy: ['sonnet', 'high'], medium: ['sonnet', 'medium'], light: ['haiku', 'low'] },
  large: { heavy: ['opus', 'high'], medium: ['sonnet', 'high'], light: ['haiku', 'low'] }
}
const codexEfforts: Record<'small' | 'large', Record<Weight, string>> = {
  small: { heavy: 'high', medium: 'medium', light: 'low' },
  large: { heavy: 'xhigh', medium: 'high', light: 'low' }
}

function target(
  providerId: ConversationModelTarget['providerId'],
  model: ProviderModel | undefined,
  effort: string
): ConversationModelTarget | null {
  if (!model) return null
  return {
    providerId,
    modelId: model.id,
    effort: model.efforts?.includes(effort) ? effort : model.defaultEffort
  }
}

/**
 * Recommends a model for every step from the available Claude Code and Codex providers.
 * With both, Claude does the heavy and idea work, and Codex reviews it and takes the light steps.
 */
export function recommendModels(statuses: ProviderStatus[]): ModelRecommendation | null {
  const claude = statuses.find(({ id, available }) => id === 'claude' && available)
  const codex = statuses.find(({ id, available }) => id === 'codex' && available)
  const claudeTier = largeClaudePlan.test(claude?.plan ?? '') ? 'large' : 'small'
  const codexTier = largeCodexPlan.test(codex?.plan ?? '') ? 'large' : 'small'
  const fromClaude = (weight: Weight): ConversationModelTarget | null => {
    const [modelId, effort] = claudeTiers[claudeTier][weight]
    return target(
      'claude',
      claude?.models.find(({ id }) => id === modelId),
      effort
    )
  }
  // Codex lists its default model first; its names carry no reliable size, so only effort scales.
  const fromCodex = (weight: Weight): ConversationModelTarget | null =>
    target('codex', codex?.models[0], codexEfforts[codexTier][weight])
  const entries = Object.entries(recommendedSteps).map(([step, weight]) => {
    const codexStep = step === 'review.target' || weight === 'light'
    const preferred = claude && codex && codexStep ? fromCodex(weight) : fromClaude(weight)
    return [step, preferred ?? fromCodex(weight) ?? fromClaude(weight)] as const
  })
  if (entries.some(([, value]) => !value)) return null
  return {
    key: [
      claude && `claude:${claude.plan ?? 'unknown'}`,
      codex && `codex:${codex.plan ?? 'unknown'}`
    ]
      .filter(Boolean)
      .join('+'),
    targets: Object.fromEntries(entries) as ModelRecommendation['targets']
  }
}

/** The recommended targets for steps that have no model yet. */
export function missingTargets(
  recommendation: ModelRecommendation,
  current: Partial<Record<RecommendedStep, ConversationModelTarget | null>>
): Partial<Record<RecommendedStep, ConversationModelTarget>> {
  return Object.fromEntries(
    Object.entries(recommendation.targets).filter(([step]) => !current[step as RecommendedStep])
  )
}
