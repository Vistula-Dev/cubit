let mockEditorInstance: unknown = null
let capturedHandle: unknown = null
let mockIsMac = false
let mockOptions: {
  shouldRerenderOnTransaction: boolean
  onUpdate: (value: { editor: unknown }) => void
  editorProps: { handleKeyDown: (view: unknown, event: KeyboardEvent) => boolean }
}
jest.mock('react', () => ({
  useRef: (value: unknown) => ({ current: value }),
  useEffect: () => {},
  useImperativeHandle: (_ref: unknown, factory: () => unknown) => {
    capturedHandle = factory()
  }
}))
jest.mock('../../src/renderer/src/utils/platform', () => ({
  get isMac() {
    return mockIsMac
  }
}))
jest.mock('@tiptap/react', () => ({
  useEditor: (options: typeof mockOptions) => {
    mockOptions = options
    return mockEditorInstance
  }
}))
jest.mock('@tiptap/starter-kit', () => ({ __esModule: true, default: { configure: () => ({}) } }))
jest.mock('../../src/renderer/src/components/workbench/useWorkbenchEditing', () => ({
  registerRichEditor: jest.fn()
}))
jest.mock('../../src/renderer/src/components/richTextEditor/MarkdownTextInput', () => ({}))
jest.mock('../../src/renderer/src/components/richTextEditor/ContextChip', () => ({
  ContextChip: {},
  openContextChipEvent: 'cubit:open-context-chip',
  insertContextChipEvent: 'cubit:insert-context-chip'
}))
jest.mock('../../src/renderer/src/components/richTextEditor/SkillMention', () => ({
  SkillMention: {}
}))

import { Schema, type Node } from '@tiptap/pm/model'
import type { Editor } from '@tiptap/react'
import { contextChipMaxBytes, type ContextChip } from '../../src/shared/contextChips'
import type { Preferences } from '../../src/shared/settings'
import {
  isEditorBlank,
  useDescriptionEditor,
  type DescriptionEditorHandle
} from '../../src/renderer/src/components/richTextEditor/useDescriptionEditor'

beforeAll(() => {
  globalThis.Element ??= class {} as typeof Element
})

beforeEach(() => {
  mockEditorInstance = null
  mockIsMac = false
  capturedHandle = null
})

test('composer transactions avoid editor rerenders and HTML serialization', () => {
  const onDocumentChange = jest.fn()
  useDescriptionEditor({ description: '', onDocumentChange })
  const editor = { getHTML: jest.fn(() => '<p>text</p>') }
  expect(mockOptions.shouldRerenderOnTransaction).toBe(false)
  mockOptions.onUpdate({ editor })
  expect(onDocumentChange).toHaveBeenCalledWith(editor)
  expect(editor.getHTML).not.toHaveBeenCalled()
})

test('isEditorBlank treats whitespace-only docs as blank and inline atom nodes as content', () => {
  const makeEditor = (
    nodes: { isText: boolean; text?: string; isInline: boolean; isAtom: boolean }[]
  ): Editor =>
    ({
      state: {
        doc: {
          descendants: (visitor: (node: (typeof nodes)[number]) => boolean) => {
            for (const node of nodes) if (visitor(node) === false) break
          }
        }
      }
    }) as unknown as Editor
  expect(isEditorBlank(makeEditor([]))).toBe(true)
  expect(
    isEditorBlank(
      makeEditor([{ isText: true, text: '  \u00a0\n ', isInline: true, isAtom: false }])
    )
  ).toBe(true)
  expect(
    isEditorBlank(makeEditor([{ isText: true, text: ' hi ', isInline: true, isAtom: false }]))
  ).toBe(false)
  expect(isEditorBlank(makeEditor([{ isText: false, isInline: true, isAtom: true }]))).toBe(false)
})

test('ordinary description updates still serialize their content', () => {
  const onDescriptionChange = jest.fn()
  useDescriptionEditor({ description: '', onDescriptionChange })
  const editor = { getHTML: jest.fn(() => '<p>text</p>') }
  mockOptions.onUpdate({ editor })
  expect(onDescriptionChange).toHaveBeenCalledWith('<p>text</p>')
})

test('insertContextChip inserts valid chips at the cursor and rejects chips over 32 KB', () => {
  const insertContent = jest.fn(() => ({ run: () => true }))
  const focus = jest.fn(() => ({ insertContent }))
  mockEditorInstance = {
    isDestroyed: false,
    chain: () => ({ focus })
  }
  useDescriptionEditor({ description: '' })
  const handle = capturedHandle as DescriptionEditorHandle
  const chip: ContextChip = {
    id: 'chip-1',
    kind: 'terminal',
    label: 'PowerShell lines 212-225',
    source: { title: 'Terminal · Detect first launch of the day' },
    parts: [{ text: 'ENOENT', startLine: 212, endLine: 225 }]
  }

  expect(handle.insertContextChip(chip)).toBeNull()
  expect(insertContent).toHaveBeenCalledWith({ type: 'contextChip', attrs: { chip } })

  insertContent.mockClear()
  const oversized: ContextChip = {
    ...chip,
    parts: [{ text: 'x'.repeat(contextChipMaxBytes + 1) }]
  }
  const error = handle.insertContextChip(oversized)
  expect(error).toMatch(/32 KB/i)
  expect(error).toMatch(/file/i)
  expect(insertContent).not.toHaveBeenCalled()
})

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*' },
    codeBlock: { group: 'block', content: 'text*', code: true },
    bulletList: { group: 'block', content: 'listItem+' },
    listItem: { content: 'paragraph block*' },
    text: { group: 'inline' },
    hardBreak: { group: 'inline', inline: true }
  }
})
const paragraph = (text: string): Node => schema.node('paragraph', null, schema.text(text))
const item = (text: string): Node => schema.node('listItem', null, paragraph(text))
const code = (text: string): Node => schema.node('codeBlock', null, schema.text(text))
// The editor keeps an empty paragraph after a last block of another kind.
const trailing = schema.node('paragraph')
const messages = {
  'one line': [paragraph('one')],
  'a line break': [
    schema.node('paragraph', null, [
      schema.text('one'),
      schema.node('hardBreak'),
      schema.text('two')
    ])
  ],
  'an empty second paragraph': [paragraph('one'), trailing],
  'two paragraphs': [paragraph('one'), paragraph('two')],
  'a list of one': [schema.node('bulletList', null, item('one')), trailing],
  'a list of two': [schema.node('bulletList', null, [item('one'), item('two')]), trailing],
  'one line of code': [code('one'), trailing],
  'two lines of code': [code('one\ntwo'), trailing]
}

// React is mocked, so the hook is an ordinary function here.
const createEditor = useDescriptionEditor

/** Presses a key in the editor and answers whether it sent the message. */
function sends(
  sendWith: Preferences['conversation.sendWith'] | undefined,
  message: keyof typeof messages,
  keys: Partial<KeyboardEvent>
): boolean {
  mockEditorInstance = {
    state: { doc: schema.node('doc', null, messages[message]), selection: {} },
    isActive: () => false
  }
  const onSendShortcut = jest.fn()
  createEditor({ description: '', sendWith, onSendShortcut })
  const used = mockOptions.editorProps.handleKeyDown(null, {
    key: 'Enter',
    preventDefault: () => {},
    ...keys
  } as KeyboardEvent)
  expect(used).toBe(onSendShortcut.mock.calls.length > 0)
  return used
}

const oneLine = ['one line', 'a list of one', 'one line of code'] as const
const severalLines = [
  'a line break',
  'an empty second paragraph',
  'two paragraphs',
  'a list of two',
  'two lines of code'
] as const
const everyMessage = [...oneLine, ...severalLines]

test.each(everyMessage)('by default Enter sends %s and Ctrl+Enter does not', (message) => {
  expect(sends(undefined, message, {})).toBe(true)
  expect(sends('enter', message, {})).toBe(true)
  expect(sends('enter', message, { ctrlKey: true })).toBe(false)
})

test.each(oneLine)('Ctrl+Enter for multiline messages: Enter sends %s', (message) => {
  expect(sends('multiline-ctrl-enter', message, {})).toBe(true)
  expect(sends('multiline-ctrl-enter', message, { ctrlKey: true })).toBe(true)
})

test.each(severalLines)(
  'Ctrl+Enter for multiline messages: only Ctrl+Enter sends %s',
  (message) => {
    expect(sends('multiline-ctrl-enter', message, {})).toBe(false)
    expect(sends('multiline-ctrl-enter', message, { ctrlKey: true })).toBe(true)
  }
)

test.each(everyMessage)('Ctrl+Enter always: only Ctrl+Enter sends %s', (message) => {
  expect(sends('ctrl-enter', message, {})).toBe(false)
  expect(sends('ctrl-enter', message, { ctrlKey: true })).toBe(true)
})

test.each(['enter', 'multiline-ctrl-enter', 'ctrl-enter'] as const)(
  'with %s an input method editor and Shift+Enter never send',
  (sendWith) => {
    for (const keys of [{}, { ctrlKey: true }, { ctrlKey: true, shiftKey: true }]) {
      expect(sends(sendWith, 'one line', { ...keys, isComposing: true })).toBe(false)
      expect(sends(sendWith, 'one line', { ...keys, keyCode: 229 })).toBe(false)
    }
    expect(sends(sendWith, 'one line', { shiftKey: true })).toBe(false)
  }
)

test('on macOS Cmd takes the place of Ctrl', () => {
  mockIsMac = true
  expect(sends('ctrl-enter', 'one line', { metaKey: true })).toBe(true)
  expect(sends('ctrl-enter', 'one line', { ctrlKey: true })).toBe(false)
  mockIsMac = false
  expect(sends('ctrl-enter', 'one line', { metaKey: true })).toBe(false)
})
