import { strict as assert } from 'node:assert'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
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

test('preserves blocks and inline formatting after a paragraph for message rendering', async () => {
  const markdown = await convertHtmlToMarkdown(
    '<p>Intro with <strong>bold</strong> and <em>emphasis</em>.</p>' +
      '<h2>Heading</h2><ol><li><p>First</p></li><li><p>Second</p></li></ol>' +
      '<pre><code>const value = 1;\n</code></pre>'
  )
  const rendered = renderToStaticMarkup(
    createElement(ReactMarkdown, { remarkPlugins: [remarkGfm] }, markdown)
  )

  assert.match(rendered, /<p>Intro with <strong>bold<\/strong> and <em>emphasis<\/em>\.<\/p>/)
  assert.match(rendered, /<h2>Heading<\/h2>/)
  assert.match(rendered, /<ol>\s*<li>First<\/li>\s*<li>Second<\/li>\s*<\/ol>/)
  assert.match(rendered, /<pre><code>const value = 1;\n<\/code><\/pre>/)
})
