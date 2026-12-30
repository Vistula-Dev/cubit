let mockEditorInstance: unknown = null
let capturedHandle: unknown = null
let mockOptions: {
  shouldRerenderOnTransaction: boolean
  onUpdate: (value: { editor: unknown }) => void
}
jest.mock('react', () => ({
  useRef: (value: unknown) => ({ current: value }),
  useEffect: () => {},
  useImperativeHandle: (_ref: unknown, factory: () => unknown) => {
    capturedHandle = factory()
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
jest.mock('../../src/renderer/src/components/richTextEditor/editorEvents', () => ({}))
jest.mock('../../src/renderer/src/components/richTextEditor/MarkdownTextInput', () => ({}))
jest.mock('../../src/renderer/src/components/richTextEditor/ContextChip', () => ({
  ContextChip: {},
  insertContextChipEvent: 'cubit:insert-context-chip'
}))
jest.mock('../../src/renderer/src/components/richTextEditor/SkillMention', () => ({
  SkillMention: {}
}))

import type { Editor } from '@tiptap/react'
import { contextChipMaxBytes, type ContextChip } from '../../src/shared/contextChips'
import {
  isEditorBlank,
  useDescriptionEditor,
  type DescriptionEditorHandle
} from '../../src/renderer/src/components/richTextEditor/useDescriptionEditor'

beforeEach(() => {
  mockEditorInstance = null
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
