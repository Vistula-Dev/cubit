import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'

test('a missing or unknown demo is refused with the available ones', () => {
  for (const args of [[], ['no such demo'], ['../support/app']]) {
    const { status, stderr } = spawnSync(process.execPath, ['scripts/demo.ts', ...args], {
      encoding: 'utf8'
    })
    assert.equal(status, 1)
    assert.match(stderr, /Available demos: /)
  }
})
