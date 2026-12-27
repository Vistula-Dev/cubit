let mockOptions: {
  shouldRerenderOnTransaction: boolean
  onUpdate: (value: { editor: unknown }) => void
}
jest.mock('react', () => ({
  useRef: (value: unknown) => ({ current: value }),
  useEffect: () => {},
  useImperativeHandle: () => {}
}))
jest.mock('@tiptap/react', () => ({
  useEditor: (options: typeof mockOptions) => {
    mockOptions = options
    return null
  }
}))
jest.mock('@tiptap/starter-kit', () => ({ __esModule: true, default: { configure: () => ({}) } }))
jest.mock('../../src/renderer/src/components/workbench/useWorkbenchEditing', () => ({
  registerRichEditor: jest.fn()
}))
jest.mock('../../src/renderer/src/components/richTextEditor/editorEvents', () => ({}))
jest.mock('../../src/renderer/src/components/richTextEditor/MarkdownTextInput', () => ({}))
jest.mock('../../src/renderer/src/components/richTextEditor/SkillMention', () => ({
  SkillMention: {}
}))

import type { Editor } from '@tiptap/react'
import {
  isEditorBlank,
  useDescriptionEditor
} from '../../src/renderer/src/components/richTextEditor/useDescriptionEditor'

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
