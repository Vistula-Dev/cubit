import {
  tokenReading,
  unknownTokens,
  unsupportedTokens,
  type RuntimeSupport,
  type TokenReading
} from '../threadContext.ts'
import {
  isAntigravitySupportedVersion,
  parseAntigravityVersion,
  type AcpInitializeResponse
} from './antigravityProtocol.ts'

/**
 * Antigravity `1.5.1+` manages automatic context compaction internally without ACP lifecycle
 * events. If the server omitted or returned an unparseable version, report `unknown` honestly.
 */
export function antigravityAutomaticCompaction(
  initialize: AcpInitializeResponse | undefined
): RuntimeSupport {
  const version = parseAntigravityVersion(initialize?.agentInfo?.version)
  if (!version) return 'unknown'
  return isAntigravitySupportedVersion(version) ? 'supported' : 'unknown'
}

/**
 * Resolves `AGY_CLI_AUTO_COMPACT_OVERRIDE` against the active session's reported context window.
 * Antigravity accepts a token count (`700000`), `K`/`M` shorthand (`800K`, `0.5M`), or percentage
 * (`80%`) capped at the model's context window. Without the override, Antigravity does not report
 * its default automatic compaction threshold over ACP.
 */
export function resolveAntigravityAutoCompactThreshold(
  env: NodeJS.ProcessEnv,
  maximum: number | undefined,
  automatic: RuntimeSupport = 'supported'
): TokenReading {
  const raw = env.AGY_CLI_AUTO_COMPACT_OVERRIDE?.trim()
  if (!raw) return unsupportedTokens
  if (automatic !== 'supported' || maximum === undefined) return unknownTokens

  const percentMatch = /^(\d+(?:\.\d+)?)%$/u.exec(raw)
  if (percentMatch) {
    const percent = Number(percentMatch[1])
    if (!Number.isFinite(percent) || percent <= 0 || percent > 100) return unknownTokens
    return tokenReading(Math.max(1, Math.round((maximum * percent) / 100)), 'estimated')
  }

  const countMatch = /^(\d+(?:\.\d+)?)([km])?$/iu.exec(raw)
  if (!countMatch) return unknownTokens
  const value = Number(countMatch[1])
  if (!Number.isFinite(value) || value <= 0) return unknownTokens
  const unit = countMatch[2]?.toLowerCase()
  const multiplier = unit === 'm' ? 1_000_000 : unit === 'k' ? 1_000 : 1
  const tokens = Math.round(value * multiplier)
  if (tokens <= 0) return unknownTokens
  return tokenReading(Math.min(tokens, maximum), 'estimated')
}
