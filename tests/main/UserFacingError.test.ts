import assert from 'node:assert/strict'
import test from 'node:test'
import {
  reportUnexpectedErrors,
  UserFacingError,
  userMessage
} from '../../src/main/UserFacingError.ts'

test('only errors hidden from the user are reported', () => {
  const reported: unknown[] = []
  reportUnexpectedErrors((error) => reported.push(error))
  const unexpected = new TypeError('internal detail')
  assert.equal(userMessage(new UserFacingError('Choose a file.'), 'Failed.'), 'Choose a file.')
  assert.equal(userMessage(unexpected, 'Failed.'), 'Failed.')
  assert.deepEqual(reported, [unexpected])
})
