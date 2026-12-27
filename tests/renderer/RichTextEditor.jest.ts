const mockEditor = { id: 'editor' }
const mockEditorContent = jest.fn()
const mockSkillMenu = jest.fn()
const mockBox = jest.fn()
jest.mock('react/jsx-runtime', () => ({
  jsx: (type: unknown, props: unknown) => ({ type, props }),
  jsxs: (type: unknown, props: unknown) => ({ type, props })
}))
jest.mock('@mantine/core', () => ({ Box: mockBox, Stack: jest.fn(), Text: jest.fn() }))
jest.mock('@tiptap/react', () => ({
  EditorContent: mockEditorContent,
  useEditorState: () => false
}))
jest.mock('../../src/renderer/src/components/richTextEditor/SkillMenu', () => ({
  SkillMenu: mockSkillMenu
}))
jest.mock('../../src/renderer/src/components/richTextEditor/EditorControls', () => ({
  EditorControls: jest.fn()
}))
jest.mock('../../src/renderer/src/components/richTextEditor/useDescriptionEditor', () => ({
  useDescriptionEditor: () => mockEditor
}))

import { RichTextEditor } from '../../src/renderer/src/components/richTextEditor/RichTextEditor'

interface Element {
  type: unknown
  props: { children?: Element | Element[]; editor?: unknown }
}
function elements(value: unknown): Element[] {
  if (!value || typeof value !== 'object' || !('type' in value)) return []
  const element = value as Element
  const children = Array.isArray(element.props.children)
    ? element.props.children
    : [element.props.children]
  return [element, ...children.flatMap(elements)]
}

test('editor content stays outside the skill menu when context changes', () => {
  const props = { description: '', onDescriptionChange: jest.fn(), hideToolbar: true }
  const before = elements(
    RichTextEditor({ ...props, skillContext: { projectId: 'one', disabled: false } })
  )
  const after = elements(
    RichTextEditor({ ...props, skillContext: { projectId: 'two', disabled: true } })
  )
  for (const tree of [before, after]) {
    const content = tree.find(({ type }) => type === mockEditorContent)
    const menu = tree.find(({ type }) => type === mockSkillMenu)
    expect(content?.props.editor).toBe(mockEditor)
    expect(menu).toBeDefined()
    expect(elements(menu).some(({ type }) => type === mockEditorContent)).toBe(false)
    expect(
      tree.some(
        ({ type, props }) =>
          type === mockBox && Array.isArray(props.children) && props.children.includes(content!)
      )
    ).toBe(true)
  }
})
