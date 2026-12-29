import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { listDemos } from '../../scripts/demo.ts'

test('a missing or unknown scenario is refused with the available ones', () => {
  assert.ok(listDemos().includes('planning-error'))
  for (const args of [[], ['nope'], ['../demos/planning-error']]) {
    const { status, stderr } = spawnSync(process.execPath, ['scripts/demo.ts', ...args], {
      encoding: 'utf8'
    })
    assert.equal(status, 1)
    assert.match(stderr, /planning-error/)
  }
})
