import assert from 'node:assert/strict'
import test from 'node:test'
import { implementationRunDisplayName } from '../src/shared/implementationRuns.ts'

test('derives stable adjective_noun Implementation Run display names', () => {
  const id = '00000000-0000-4000-8000-000000000000'

  assert.equal(implementationRunDisplayName(id), 'amber_badger')
  assert.match(implementationRunDisplayName(crypto.randomUUID()), /^[a-z]+_[a-z]+$/)
})
