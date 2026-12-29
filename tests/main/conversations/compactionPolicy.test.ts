import assert from 'node:assert/strict'
import test from 'node:test'
import {
  classifyTurnError,
  effectiveCapacityTokens,
  estimatePendingBudget,
  evaluatePreDispatchPolicy,
  reservedOutputTokens,
  unknownThreadContext
} from '../../../src/main/conversations/CompactionPolicy.ts'
import {
  tokenReading,
  unknownTokens,
  unsupportedTokens,
  type ThreadContext
} from '../../../src/main/providers/threadContext.ts'

function contextWith(overrides: Partial<ThreadContext> = {}): ThreadContext {
  return {
    ...unknownThreadContext,
    ...overrides,
    compaction: {
      ...unknownThreadContext.compaction,
      ...overrides.compaction
    }
  }
}

test('estimatePendingBudget accounts for instructions, skills, attachments, and UTF-8 input', () => {
  const budget = estimatePendingBudget({
    pendingInput: 'Hello world 👋'.repeat(10),
    instructions: 'Follow repository standards strictly.'.repeat(5),
    skills: [
      {
        name: 'code-review',
        description: 'Review changes against project standards.',
        path: '/repo/.agents/skills/code-review/SKILL.md'
      }
    ],
    attachments: [
      {
        name: 'notes.txt',
        mimeType: 'text/plain',
        data: Buffer.from('a'.repeat(300), 'utf8').toString('base64')
      },
      {
        name: 'screen.png',
        mimeType: 'image/png',
        data: Buffer.alloc(1024, 1).toString('base64')
      }
    ],
    attachmentPathListing: '\n\nAttached files:\n/tmp/0-notes.txt'
  })

  assert.ok(budget.pendingInputTokens > 0)
  assert.ok(budget.instructionsTokens > 0)
  assert.ok(budget.skillsTokens > 32)
  assert.ok(budget.attachmentsTokens >= 100 + 256)
  assert.equal(
    budget.totalPendingTokens,
    budget.instructionsTokens +
      budget.skillsTokens +
      budget.attachmentsTokens +
      budget.pendingInputTokens
  )
})

test('effectiveCapacityTokens picks the tighter measured limit and falls back to catalog only when runtime is unknown', () => {
  assert.equal(
    effectiveCapacityTokens(
      contextWith({ maximum: tokenReading(200_000), configured: tokenReading(100_000) }),
      50_000
    ),
    100_000
  )
  assert.equal(
    effectiveCapacityTokens(
      contextWith({ maximum: tokenReading(128_000), configured: unsupportedTokens }),
      64_000
    ),
    128_000
  )
  assert.equal(effectiveCapacityTokens(unknownThreadContext, 32_000), 32_000)
  assert.equal(effectiveCapacityTokens(unknownThreadContext, null), null)
})

test('evaluatePreDispatchPolicy distinguishes oversized first requests from full existing sessions', () => {
  const capacityContext = contextWith({
    maximum: tokenReading(10_000),
    used: tokenReading(0),
    compaction: { automatic: 'unsupported', manual: 'supported', background: 'unknown' }
  })
  const reserved = reservedOutputTokens(10_000)
  const safeCapacity = 10_000 - reserved

  const oversizedFirst = evaluatePreDispatchPolicy({
    context: capacityContext,
    hasExistingSession: false,
    pending: {
      instructionsTokens: 1_000,
      skillsTokens: 500,
      attachmentsTokens: 1_000,
      pendingInputTokens: safeCapacity,
      totalPendingTokens: safeCapacity + 2_500
    },
    compactionAlreadyAttempted: false
  })
  assert.equal(oversizedFirst.action, 'require_continuation')
  assert.equal(oversizedFirst.reason, 'oversized_first_request')
  assert.equal(oversizedFirst.freshSessionEligible, false)
  assert.equal(oversizedFirst.partiallyExecuted, false)

  const oversizedExisting = evaluatePreDispatchPolicy({
    context: contextWith({
      maximum: tokenReading(10_000),
      used: tokenReading(4_000),
      compaction: { automatic: 'unsupported', manual: 'supported', background: 'unknown' }
    }),
    hasExistingSession: true,
    pending: {
      instructionsTokens: 0,
      skillsTokens: 0,
      attachmentsTokens: 0,
      pendingInputTokens: safeCapacity + 1,
      totalPendingTokens: safeCapacity + 1
    },
    compactionAlreadyAttempted: false
  })
  assert.equal(oversizedExisting.action, 'require_continuation')
  assert.equal(oversizedExisting.reason, 'oversized_request')
  assert.equal(oversizedExisting.freshSessionEligible, false)

  const fullExisting = evaluatePreDispatchPolicy({
    context: contextWith({
      maximum: tokenReading(10_000),
      used: tokenReading(7_500),
      compaction: { automatic: 'unsupported', manual: 'supported', background: 'unknown' }
    }),
    hasExistingSession: true,
    pending: {
      instructionsTokens: 200,
      skillsTokens: 200,
      attachmentsTokens: 200,
      pendingInputTokens: 1_000,
      totalPendingTokens: 1_600
    },
    compactionAlreadyAttempted: false
  })
  assert.equal(fullExisting.action, 'compact')
  assert.equal(fullExisting.allowDispatchIfUnsupported, false)
})

test('evaluatePreDispatchPolicy prefers harness auto-compaction within safe capacity and treats missing usage as unknown', () => {
  const autoHarness = contextWith({
    maximum: tokenReading(200_000),
    threshold: tokenReading(167_000),
    used: tokenReading(165_000),
    compaction: { automatic: 'supported', manual: 'supported', background: 'unknown' }
  })

  // Crosses threshold (167k) but stays within safeCapacity (200k - 16384 = 183616).
  const withinSafe = evaluatePreDispatchPolicy({
    context: autoHarness,
    hasExistingSession: true,
    pending: {
      instructionsTokens: 0,
      skillsTokens: 0,
      attachmentsTokens: 0,
      pendingInputTokens: 5_000,
      totalPendingTokens: 5_000
    },
    compactionAlreadyAttempted: false
  })
  assert.equal(withinSafe.action, 'dispatch')

  // Large pending request pushes projected usage past safeCapacity even with auto-compaction.
  const exceedsSafe = evaluatePreDispatchPolicy({
    context: autoHarness,
    hasExistingSession: true,
    pending: {
      instructionsTokens: 5_000,
      skillsTokens: 5_000,
      attachmentsTokens: 10_000,
      pendingInputTokens: 5_000,
      totalPendingTokens: 25_000
    },
    compactionAlreadyAttempted: false
  })
  assert.equal(exceedsSafe.action, 'compact')
  assert.equal(exceedsSafe.allowDispatchIfUnsupported, true)

  // Missing usage stays unknown and does not trigger speculative compaction.
  const missingUsage = evaluatePreDispatchPolicy({
    context: contextWith({
      maximum: tokenReading(100_000),
      threshold: tokenReading(80_000),
      used: unknownTokens,
      compaction: { automatic: 'unsupported', manual: 'supported', background: 'unknown' }
    }),
    hasExistingSession: true,
    pending: {
      instructionsTokens: 0,
      skillsTokens: 0,
      attachmentsTokens: 0,
      pendingInputTokens: 500,
      totalPendingTokens: 500
    },
    compactionAlreadyAttempted: false
  })
  assert.equal(missingUsage.action, 'dispatch')
})

test('evaluatePreDispatchPolicy returns typed continuation requirements when manual compaction is unsupported or insufficient', () => {
  const unsupported = evaluatePreDispatchPolicy({
    context: contextWith({
      maximum: tokenReading(10_000),
      used: tokenReading(8_000),
      compaction: { automatic: 'unsupported', manual: 'unsupported', background: 'unsupported' }
    }),
    hasExistingSession: true,
    pending: {
      instructionsTokens: 0,
      skillsTokens: 0,
      attachmentsTokens: 0,
      pendingInputTokens: 1_000,
      totalPendingTokens: 1_000
    },
    compactionAlreadyAttempted: false
  })
  assert.equal(unsupported.action, 'require_continuation')
  assert.equal(unsupported.reason, 'native_compaction_unsupported')
  assert.equal(unsupported.freshSessionEligible, true)

  const insufficient = evaluatePreDispatchPolicy({
    context: contextWith({
      maximum: tokenReading(10_000),
      used: tokenReading(8_000),
      compaction: { automatic: 'unsupported', manual: 'supported', background: 'unknown' }
    }),
    hasExistingSession: true,
    pending: {
      instructionsTokens: 0,
      skillsTokens: 0,
      attachmentsTokens: 0,
      pendingInputTokens: 1_000,
      totalPendingTokens: 1_000
    },
    compactionAlreadyAttempted: true
  })
  assert.equal(insufficient.action, 'require_continuation')
  assert.equal(insufficient.reason, 'compaction_insufficient')
  assert.equal(insufficient.freshSessionEligible, true)
})

test('classifyTurnError distinguishes context overflow from quota, authentication, and output errors', () => {
  for (const message of [
    'context_length_exceeded: maximum context length is 128000 tokens',
    'Error: context_window_exceeded',
    'prompt is too long: 210000 tokens > 200000 maximum',
    "Ran out of room in the model's context window",
    'Your input exceeds the available context window of this model',
    'The input token count (1200000) exceeds the maximum number of tokens allowed (1048576)',
    'Request exceeds the maximum context limit'
  ]) {
    assert.equal(classifyTurnError(new Error(message)), 'context_overflow', message)
  }

  for (const message of [
    '429 Too Many Requests: rate_limit_exceeded',
    'You exceeded your current quota, please check your plan and billing details',
    'Rate limit exceeded: tokens per minute (TPM) limit reached',
    'Insufficient credit balance for this request',
    'Weekly usage limit reached'
  ]) {
    assert.equal(classifyTurnError(new Error(message)), 'quota', message)
  }

  for (const message of [
    '401 Unauthorized: invalid_api_key',
    '403 Forbidden: authentication failed',
    'Please sign in to Codex before continuing',
    'Expired token: re-authenticate your session'
  ]) {
    assert.equal(classifyTurnError(new Error(message)), 'authentication', message)
  }

  for (const message of [
    'Assistant output exceeded the maximum length.',
    'Response stopped: max_output_tokens exceeded',
    'Reached max_tokens output limit',
    'Generation truncated with finish_reason: length'
  ]) {
    assert.equal(classifyTurnError(new Error(message)), 'output', message)
  }

  assert.equal(classifyTurnError(new DOMException('Aborted', 'AbortError')), 'cancelled')
  assert.equal(classifyTurnError(new Error('ECONNRESET while reading stream')), 'other')
  assert.equal(classifyTurnError(null), 'other')
})
