import { strict as assert } from 'node:assert'
import test from 'node:test'
import { truncateDescription } from '../../src/renderer/src/utils/truncateDescription.ts'

test('truncates at a word boundary and removes trailing punctuation', () => {
  const description = `${'word '.repeat(27)}finished, overflow keeps this description above the limit`

  assert.equal(truncateDescription(description, 150), `${'word '.repeat(27).trimEnd()} finished…`)
})
