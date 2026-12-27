import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeBranchName } from '../../../src/main/workItems/WorkItemWorkspaces.ts'

test('branch names normalize Latin accents, separators, digits and non-Latin text', () => {
  assert.equal(
    normalizeBranchName('Cubit/Cr\u00e8me br\u00fbl\u00e9e 123 \u4e2d\u6587'),
    'cubit/creme-brulee-123'
  )
  assert.equal(normalizeBranchName('\u4e2d\u6587'), '')
  assert.equal(normalizeBranchName('--Fix___Thing--'), 'fix-thing')
})
