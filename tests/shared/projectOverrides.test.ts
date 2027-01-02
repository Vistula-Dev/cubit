import assert from 'node:assert/strict'
import { test } from 'node:test'
import { effectivePreference, projectOverridesSchema } from '../../src/shared/projectOverrides.ts'
import { defaultSettings } from '../../src/shared/settings.ts'

const key = 'git.pullRequestSummaryTarget'
const general = { providerId: 'codex', modelId: 'general', effort: null } as const
const settings = { ...defaultSettings, [key]: general }

test('a Project follows Settings only while it has no entry, even for an explicit null', () => {
  const inherited = { overrides: projectOverridesSchema.parse({}) }
  assert.deepEqual(inherited.overrides, {})
  assert.deepEqual(effectivePreference(settings, inherited, key), general)
  const own = { ...general, modelId: 'own' }
  for (const value of [own, null, general]) {
    const project = { overrides: projectOverridesSchema.parse({ [key]: { value } }) }
    assert.deepEqual(effectivePreference({ ...settings, [key]: own }, project, key), value)
  }
  assert.equal(projectOverridesSchema.safeParse({ 'appearance.zoom': { value: 1 } }).success, false)
})
