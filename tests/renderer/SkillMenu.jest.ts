const mockState: unknown[] = []
let mockIndex = 0
let mockMount = true
let mockEffects: (() => void | (() => void))[] = []
let mockCleanups: (() => void)[] = []
const mockSearch = jest.fn((skills: unknown[]) => skills)
const mockTrigger = jest.fn(() => ({ from: 1, to: 5, query: 'rev' }))
const mockSkill = {
  id: 'skill',
  name: 'review',
  scope: 'repo',
  path: '/skill',
  description: 'review'
}

jest.mock('react', () => ({
  useState: (initial: unknown) => {
    const index = mockIndex++
    if (mockMount) mockState[index] = initial
    return [
      mockState[index],
      (value: unknown) => {
        mockState[index] = value
      }
    ]
  },
  useEffect: (effect: () => void | (() => void)) => mockEffects.push(effect),
  useMemo: (calculate: () => unknown) => calculate(),
  useCallback: (callback: unknown) => callback,
  useId: () => 'skill-menu'
}))
jest.mock('react/jsx-runtime', () => ({ jsx: () => ({}), jsxs: () => ({}), Fragment: 'fragment' }))
jest.mock('@mantine/core', () => ({
  Button: {},
  Group: {},
  Popover: { Target: {}, Dropdown: {} },
  ScrollArea: { Autosize: {} },
  Stack: {},
  Text: {}
}))
jest.mock('@phosphor-icons/react', () => ({ LightningIcon: {} }))
jest.mock('../../src/renderer/src/components/richTextEditor/skillSearch', () => ({
  skillTrigger: mockTrigger,
  searchSkills: mockSearch
}))
jest.mock('../../src/renderer/src/components/richTextEditor/useConversationSkills', () => ({
  useConversationSkills: () => ({ skills: [mockSkill], loading: false })
}))

import type { Editor } from '@tiptap/react'
import { SkillMenu } from '../../src/renderer/src/components/richTextEditor/SkillMenu'

let editorEvents: Map<string, () => void>
let keyboard: ((event: KeyboardEvent) => void) | undefined
let editor: Editor
let insert: jest.Mock

function render(): void {
  for (const cleanup of mockCleanups) cleanup()
  mockCleanups = []
  mockEffects = []
  mockIndex = 0
  SkillMenu({ editor, context: { projectId: 'project', disabled: false } })
  mockMount = false
  mockCleanups = mockEffects
    .map((effect) => effect())
    .filter((value): value is () => void => !!value)
}

beforeEach(() => {
  mockState.length = 0
  mockMount = true
  mockCleanups = []
  mockSearch.mockClear()
  mockTrigger.mockReturnValue({ from: 1, to: 5, query: 'rev' })
  editorEvents = new Map()
  keyboard = undefined
  insert = jest.fn()
  const chain = {
    focus: () => chain,
    insertContentAt: (...args: unknown[]) => {
      insert(...args)
      return chain
    },
    run: jest.fn()
  }
  const fake = {
    isFocused: false,
    on: (name: string, handler: () => void) => {
      editorEvents.set(name, handler)
      return fake
    },
    off: (name: string) => {
      editorEvents.delete(name)
      return fake
    },
    chain: () => chain,
    view: {
      dom: {
        addEventListener: (_name: string, handler: typeof keyboard) => {
          keyboard = handler
        },
        removeEventListener: () => {
          keyboard = undefined
        },
        setAttribute: jest.fn(),
        removeAttribute: jest.fn()
      }
    }
  }
  editor = fake as unknown as Editor
})

test('closed menu skips filtering, then keyboard selection uses the current trigger', () => {
  render()
  expect(mockSearch).not.toHaveBeenCalled()
  Object.assign(editor, { isFocused: true })
  editorEvents.get('focus')!()
  render()
  expect(mockSearch).toHaveBeenCalledWith([mockSkill], 'rev')
  const event = {
    key: 'Enter',
    isComposing: false,
    preventDefault: jest.fn(),
    stopImmediatePropagation: jest.fn()
  } as unknown as KeyboardEvent
  keyboard!(event)
  expect(event.preventDefault).toHaveBeenCalled()
  expect(insert).toHaveBeenCalledWith(
    { from: 1, to: 5 },
    expect.arrayContaining([expect.objectContaining({ type: 'skillMention' })])
  )
  for (const cleanup of mockCleanups) cleanup()
})

test('keyboard selection follows a changed editor trigger', () => {
  render()
  Object.assign(editor, { isFocused: true })
  editorEvents.get('focus')!()
  render()
  mockTrigger.mockReturnValue({ from: 10, to: 14, query: 'new' })
  editorEvents.get('selectionUpdate')!()
  render()
  expect(mockSearch).toHaveBeenLastCalledWith([mockSkill], 'new')
  keyboard!({
    key: 'Enter',
    isComposing: false,
    preventDefault: jest.fn(),
    stopImmediatePropagation: jest.fn()
  } as unknown as KeyboardEvent)
  expect(insert).toHaveBeenCalledWith({ from: 10, to: 14 }, expect.any(Array))
  for (const cleanup of mockCleanups) cleanup()
})
