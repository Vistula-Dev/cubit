import {
  createStreamingMarkdownSplitter,
  splitStreamingMarkdown
} from '../../src/renderer/src/utils/splitStreamingMarkdown.ts'

test('seals complete paragraphs while keeping the current paragraph editable', () => {
  expect(splitStreamingMarkdown('# Heading\n\nFirst **paragraph**.\n\nStill writing')).toEqual({
    completed: ['# Heading', 'First **paragraph**.'],
    current: 'Still writing'
  })
  expect(splitStreamingMarkdown('# Heading\n\nCorrected')).toEqual({
    completed: ['# Heading'],
    current: 'Corrected'
  })
})

test('keeps fenced code containing blank lines together until its closing fence', () => {
  const content = 'Before\n\n```ts\nfirst\n\n```not-a-closing-fence\n\nlast\n```\n\nAfter'
  expect(splitStreamingMarkdown(content)).toEqual({
    completed: ['Before', '```ts\nfirst\n\n```not-a-closing-fence\n\nlast\n```'],
    current: 'After'
  })
})

test('keeps list and quoted continuations in the same section', () => {
  expect(splitStreamingMarkdown('- One\n\n- Two\n\n  Continued\n\nNext')).toEqual({
    completed: ['- One\n\n- Two\n\n  Continued'],
    current: 'Next'
  })
  expect(splitStreamingMarkdown('> One\n\n> Two\n\nNext')).toEqual({
    completed: ['> One\n\n> Two'],
    current: 'Next'
  })
})

test('incremental splits match a fresh scan for appends and replacements', () => {
  const split = createStreamingMarkdownSplitter()
  const content = 'Before\n\n```ts\nfirst\n\nlast\n```\n\n- item\n\n  continuation\n\nAfter'
  for (let index = 0; index <= content.length; index++) {
    const next = content.slice(0, index)
    expect(split(next)).toEqual(splitStreamingMarkdown(next))
  }
  expect(split('Replacement\n\ntext')).toEqual(splitStreamingMarkdown('Replacement\n\ntext'))
})
