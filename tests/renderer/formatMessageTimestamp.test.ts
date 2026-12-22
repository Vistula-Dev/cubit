import { strict as assert } from 'node:assert'
import test from 'node:test'
import { formatMessageTimestamp } from '../../src/renderer/src/utils/formatMessageTimestamp.ts'

test('shows the shortest useful local date with a fixed 24-hour time', () => {
  const now = new Date(2026, 8, 30, 12)
  const format = (date: Date): string => formatMessageTimestamp(date.toISOString(), now)

  assert.equal(format(new Date(2026, 8, 30, 1, 23)), '01:23')
  assert.equal(format(new Date(2026, 8, 29, 1, 23)), 'yesterday at 01:23')
  assert.equal(format(new Date(2026, 8, 27, 1, 23)), 'Sunday at 01:23')
  assert.equal(format(new Date(2026, 8, 24, 1, 23)), 'Thursday at 01:23')
  assert.equal(format(new Date(2026, 8, 23, 1, 23)), '9/23 at 01:23')
  assert.equal(format(new Date(2026, 5, 9, 1, 23)), '6/9 at 01:23')
  assert.equal(format(new Date(2025, 10, 22, 1, 23)), '11/22/2025 at 01:23')
})
