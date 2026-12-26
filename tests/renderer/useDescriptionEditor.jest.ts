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

import { useDescriptionEditor } from '../../src/renderer/src/components/richTextEditor/useDescriptionEditor'

test('composer transactions avoid editor rerenders and HTML serialization', () => {
  const onDocumentChange = jest.fn()
  const onDescriptionChange = jest.fn()
  useDescriptionEditor({ description: '', onDescriptionChange, onDocumentChange })
  const editor = { getHTML: jest.fn(() => '<p>text</p>') }
  expect(mockOptions.shouldRerenderOnTransaction).toBe(false)
  mockOptions.onUpdate({ editor })
  expect(onDocumentChange).toHaveBeenCalledWith(editor)
  expect(editor.getHTML).not.toHaveBeenCalled()
  expect(onDescriptionChange).not.toHaveBeenCalled()
})

test('ordinary description updates still serialize their content', () => {
  const onDescriptionChange = jest.fn()
  useDescriptionEditor({ description: '', onDescriptionChange })
  const editor = { getHTML: jest.fn(() => '<p>text</p>') }
  mockOptions.onUpdate({ editor })
  expect(onDescriptionChange).toHaveBeenCalledWith('<p>text</p>')
})
