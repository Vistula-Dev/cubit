import { fadeStreamingText } from '../../src/renderer/src/components/fadeStreamingText.ts'

test('fades only appended visible text inside the existing Markdown structure', () => {
  const tree = {
    type: 'root',
    children: [
      {
        type: 'element',
        tagName: 'strong',
        children: [{ type: 'text', value: 'Hello world' }]
      }
    ]
  }
  expect(fadeStreamingText(tree, 'Hello ')).toBe('Hello world')
  expect(tree.children[0].children).toEqual([
    { type: 'text', value: 'Hello ' },
    expect.objectContaining({
      type: 'element',
      tagName: 'span',
      children: [{ type: 'text', value: 'world' }]
    })
  ])
})

test('does not reanimate corrections or wrap citation labels', () => {
  const correction = { type: 'root', children: [{ type: 'text', value: 'Corrected' }] }
  fadeStreamingText(correction, 'Previous')
  expect(correction.children).toEqual([{ type: 'text', value: 'Corrected' }])
  const citation = {
    type: 'root',
    children: [
      {
        type: 'element',
        tagName: 'a',
        properties: { className: ['search-citation'] },
        children: [{ type: 'text', value: 'Citation title' }]
      }
    ]
  }
  fadeStreamingText(citation, '')
  expect(citation.children[0].children).toEqual([{ type: 'text', value: 'Citation title' }])
})

test('bounds temporary wrappers and preserves surrogate pairs', () => {
  const tree = {
    type: 'root',
    children: Array.from({ length: 20 }, () => ({ type: 'text', value: 'A' }))
  }
  fadeStreamingText(tree, '')
  expect(tree.children.filter(({ type }) => type === 'element')).toHaveLength(8)
  const emoji = { type: 'root', children: [{ type: 'text', value: 'a😀' }] }
  fadeStreamingText(emoji, 'a\ud83d')
  expect(emoji.children).toEqual([
    { type: 'text', value: 'a' },
    expect.objectContaining({ children: [{ type: 'text', value: '😀' }] })
  ])
})
