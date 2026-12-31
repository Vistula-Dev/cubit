jest.mock('../../src/renderer/src/components/richTextEditor/ContextChip', () => ({
  openContextChipEvent: 'cubit:open-context-chip'
}))

import { handleSendKey } from '../../src/renderer/src/components/richTextEditor/editorEvents'

function press(keys: Partial<KeyboardEvent>): { used: boolean; sent: boolean[] } {
  const sent: boolean[] = []
  const event = { key: 'Enter', preventDefault: () => {}, ...keys } as KeyboardEvent
  const used = handleSendKey(null, event, 'enter', (opposite) => sent.push(opposite))
  return { used, sent }
}

beforeAll(() => {
  globalThis.Element ??= class {} as typeof Element
})

test.each([
  ['Enter', {}, [false]],
  ['Ctrl+Shift+Enter', { ctrlKey: true, shiftKey: true }, [true]],
  ['Cmd+Shift+Enter', { metaKey: true, shiftKey: true }, [true]],
  ['Shift+Enter', { shiftKey: true }, []],
  ['Ctrl+Enter', { ctrlKey: true }, []],
  ['Enter while composing', { ctrlKey: true, shiftKey: true, isComposing: true }, []]
])('%s sends as expected', (_name, keys, sent) => {
  expect(press(keys)).toEqual({ used: sent.length > 0, sent })
})
