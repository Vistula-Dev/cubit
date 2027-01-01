import { strict as assert } from 'node:assert'
import test from 'node:test'
import { messageLink, parseMessageLink } from '../../src/shared/messageLink.ts'
import { remarkMessageLinks } from '../../src/renderer/src/components/remarkMessageLinks.ts'

const source = {
  conversationId: '00000000-0000-4000-8000-000000000001',
  turnId: '00000000-0000-4000-8000-000000000002',
  messageId: '00000000-0000-4000-8000-000000000003'
}
const link =
  'cubit://message/00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000002/00000000-0000-4000-8000-000000000003'

test('a message link names the message and is read back', () => {
  assert.equal(messageLink(source), link)
  assert.deepEqual(parseMessageLink(link), source)
})

test('other addresses are not message links', () => {
  for (const url of [
    'https://example.com',
    'cubit://message/1/2/3',
    `${link}/more`,
    link.replace('message', 'setting')
  ])
    assert.equal(parseMessageLink(url), null)
})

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
