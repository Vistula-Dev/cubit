import { strict as assert } from 'node:assert'
import test from 'node:test'
import { remarkMessageLinks } from '../../src/renderer/src/components/remarkMessageLinks.ts'

const id = '00000000-0000-4000-8000-000000000001'
const link = `cubit://message/${id}/${id}/${id}`

test('a pasted message link becomes a link, except in code', () => {
  const tree = {
    type: 'root',
    children: [
      { type: 'paragraph', children: [{ type: 'text', value: `See ${link}.` }] },
      { type: 'inlineCode', value: link }
    ]
  }
  remarkMessageLinks()(tree)
  assert.deepEqual(tree.children, [
    {
      type: 'paragraph',
      children: [
        { type: 'text', value: 'See ' },
        { type: 'link', url: link, children: [{ type: 'text', value: 'Linked message' }] },
        { type: 'text', value: '.' }
      ]
    },
    { type: 'inlineCode', value: link }
  ])
})
