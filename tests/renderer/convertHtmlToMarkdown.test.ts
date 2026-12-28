import { strict as assert } from 'node:assert'
import test from 'node:test'
import { convertHtmlToMarkdown } from '../../src/renderer/src/utils/convertHtmlToMarkdown.ts'
import { hasText } from '../../src/renderer/src/utils/hasText.ts'

test('converts HTML to Markdown', async () => {
  const markdown = await convertHtmlToMarkdown(
    '<h1>Heading</h1><p><strong>Bold</strong> text</p><ul><li>One</li><li>Two</li></ul>'
  )

  assert.equal(markdown, '# Heading\n\n**Bold** text\n\n- One\n- Two\n')
})

test('hasText treats a draft containing only a context chip as non-empty', () => {
  assert.equal(hasText('<p></p>'), false)
  assert.equal(hasText('<p><span data-context-chip="{}"></span></p>'), true)
})
