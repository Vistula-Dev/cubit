import assert from 'node:assert/strict'
import { test } from 'node:test'
import { publicationDescription } from '../src/main/integrations/clickup/publicationDescription.ts'

test('publication renders local rich descriptions as portable Markdown and preserves Markdown input', async () => {
  assert.equal(
    await publicationDescription('<p>Only <strong>accepted scope</strong>.</p>'),
    'Only **accepted scope**.\n'
  )
  assert.equal(
    await publicationDescription('Keep **Markdown** and `<code>` unchanged.'),
    'Keep **Markdown** and `<code>` unchanged.'
  )
})
