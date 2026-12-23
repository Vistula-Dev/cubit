import assert from 'node:assert/strict'
import test from 'node:test'
import { claudeCodeModels } from '../../src/main/providers/claudeCode/ClaudeCodeProcess.ts'
import { missingTargets, recommendModels } from '../../src/shared/modelRecommendations.ts'
import type { ProviderModel, ProviderStatus } from '../../src/shared/providers.ts'

const codexModels: ProviderModel[] = [
  {
    id: 'gpt-default',
    name: 'Default',
    efforts: ['low', 'medium', 'high', 'xhigh'],
    defaultEffort: 'low',
    thinking: null
  },
  { id: 'gpt-other', name: 'Other', efforts: ['low'], defaultEffort: 'low', thinking: null }
]

function status(id: 'claude' | 'codex', plan: string | null, available = true): ProviderStatus {
  return {
    id,
    available,
    plan,
    models: id === 'claude' ? claudeCodeModels : codexModels
  } as ProviderStatus
}

test('Claude Code alone uses Opus on every plan and scales effort with it', () => {
  const pro = recommendModels([status('claude', 'pro')])!
  assert.equal(pro.key, 'claude:pro')
  assert.deepEqual(pro.targets['implementation.target'], {
    providerId: 'claude',
    modelId: 'opus',
    effort: 'high'
  })
  assert.equal(pro.targets['review.target'].modelId, 'opus')
  assert.equal(pro.targets['review.target'].effort, 'medium')
  assert.equal(pro.targets['git.commitMessageTarget'].modelId, 'haiku')
  const max = recommendModels([status('claude', 'max')])!
  assert.equal(max.targets['implementation.target'].modelId, 'opus')
  assert.equal(max.targets['review.target'].effort, 'high')
})

test('Codex alone uses its default model and scales effort with its plan', () => {
  const plus = recommendModels([status('codex', 'plus')])!
  assert.equal(plus.key, 'codex:plus')
  for (const value of Object.values(plus.targets)) assert.equal(value.modelId, 'gpt-default')
  assert.equal(plus.targets['planning.planningTarget'].effort, 'high')
  assert.equal(plus.targets['ideas.breakdownTarget'].effort, 'medium')
  assert.equal(plus.targets['planning.estimateTarget'].effort, 'low')
  const pro = recommendModels([status('codex', 'pro')])!
  assert.equal(pro.targets['planning.planningTarget'].effort, 'xhigh')
})

test('with both, Claude does heavy and idea work while Codex reviews and takes light steps', () => {
  const both = recommendModels([status('claude', 'pro'), status('codex', 'plus')])!
  assert.equal(both.key, 'claude:pro+codex:plus')
  assert.equal(both.targets['implementation.target'].providerId, 'claude')
  assert.equal(both.targets['ideas.discussionTarget'].providerId, 'claude')
  assert.deepEqual(both.targets['review.target'], {
    providerId: 'codex',
    modelId: 'gpt-default',
    effort: 'medium'
  })
  assert.equal(both.targets['git.pullRequestSummaryTarget'].providerId, 'codex')
  assert.equal(both.targets['git.pullRequestSummaryTarget'].effort, 'low')
})

test('no recommendation without an available Claude Code or Codex provider', () => {
  assert.equal(recommendModels([]), null)
  assert.equal(recommendModels([status('claude', 'pro', false)]), null)
})

test('an unsupported effort falls back to the model default', () => {
  const only = recommendModels([
    { ...status('codex', 'pro'), models: [codexModels[1]] } as ProviderStatus
  ])!
  assert.equal(only.targets['implementation.target'].effort, 'low')
})

test('only steps without a model are filled', () => {
  const recommendation = recommendModels([status('claude', 'pro')])!
  const chosen = { providerId: 'codex' as const, modelId: 'mine', effort: null }
  const missing = missingTargets(recommendation, {
    'implementation.target': chosen,
    'review.target': null
  })
  assert.equal(missing['implementation.target'], undefined)
  assert.equal(missing['review.target']?.modelId, 'opus')
  assert.equal(Object.keys(missing).length, 9)
})
