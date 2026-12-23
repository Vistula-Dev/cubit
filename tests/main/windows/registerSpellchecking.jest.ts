import { EventEmitter } from 'node:events'
import type { ContextMenuParams, WebContents } from 'electron'
import type { TextContextMenu } from '../../../src/shared/editing'

interface MenuItem {
  label?: string
  enabled?: boolean
  type?: string
}

const getPreferredSystemLanguages = jest.fn()
jest.mock('electron', () => ({
  app: { getPreferredSystemLanguages }
}))

let registerSpellchecking: typeof import('../../../src/main/windows/registerSpellchecking').registerSpellchecking
let executeContextMenu: typeof import('../../../src/main/windows/registerSpellchecking').executeContextMenu
const platform = Object.getOwnPropertyDescriptor(process, 'platform')!

beforeAll(async () => {
  ;({ registerSpellchecking, executeContextMenu } =
    await import('../../../src/main/windows/registerSpellchecking'))
})

beforeEach(() => {
  jest.clearAllMocks()
  Object.defineProperty(process, 'platform', { value: 'win32' })
  getPreferredSystemLanguages.mockReturnValue(['en-US', 'es-ES', 'en-US', 'zz'])
})

afterEach(() => Object.defineProperty(process, 'platform', platform))

function setup(
  persistent = true,
  owner?: WebContents
): {
  contents: EventEmitter & {
    session: {
      availableSpellCheckerLanguages: string[]
      setSpellCheckerEnabled: jest.Mock
      setSpellCheckerLanguages: jest.Mock
      isPersistent: () => boolean
      addWordToSpellCheckerDictionary: jest.Mock
    }
    insertText: jest.Mock
    isDestroyed: jest.Mock
    getURL: jest.Mock
    send: jest.Mock
    focus: jest.Mock
    copy: jest.Mock
  }
  show: (params?: Partial<ContextMenuParams>) => MenuItem[]
  choose: (label: string) => void
} {
  const contents = Object.assign(new EventEmitter(), {
    session: {
      availableSpellCheckerLanguages: ['en-US', 'es', 'fr'],
      setSpellCheckerEnabled: jest.fn(),
      setSpellCheckerLanguages: jest.fn(),
      isPersistent: () => persistent,
      addWordToSpellCheckerDictionary: jest.fn(() => true)
    },
    insertText: jest.fn(),
    isDestroyed: jest.fn(() => false),
    getURL: jest.fn(() => 'app://cubit'),
    send: jest.fn(),
    focus: jest.fn(),
    copy: jest.fn(),
    undo: jest.fn(),
    redo: jest.fn(),
    cut: jest.fn(),
    paste: jest.fn(),
    selectAll: jest.fn(),
    id: 1
  })
  const send = owner ? (owner.send as jest.Mock) : contents.send
  registerSpellchecking(contents as unknown as WebContents, owner)
  return {
    contents,
    show: (params = {}) => {
      contents.emit(
        'context-menu',
        {},
        {
          isEditable: true,
          x: 12,
          y: 30,
          spellcheckEnabled: true,
          misspelledWord: 'speling',
          dictionarySuggestions: ['spelling', 'spieling'],
          editFlags: {
            canUndo: true,
            canRedo: false,
            canCut: false,
            canCopy: false,
            canPaste: true,
            canSelectAll: true
          },
          ...params
        }
      )
      return send.mock.calls.at(-1)?.[1]?.items ?? []
    },
    choose: (label) => {
      const menu = send.mock.calls.at(-1)![1] as TextContextMenu
      executeContextMenu(owner ?? (contents as unknown as WebContents), {
        menuId: menu.id,
        index: menu.items.findIndex((item) => item.type === 'action' && item.label === label)
      })
    }
  }
}

test('enables supported system languages together, matching base languages and removing duplicates', () => {
  const { contents } = setup()
  expect(contents.session.setSpellCheckerEnabled).toHaveBeenCalledWith(true)
  expect(contents.session.setSpellCheckerLanguages).toHaveBeenCalledWith(['en-US', 'es'])
})

test('matches a supported regional dictionary for a language-only preference', () => {
  getPreferredSystemLanguages.mockReturnValue(['en'])
  expect(setup().contents.session.setSpellCheckerLanguages).toHaveBeenCalledWith(['en-US'])
})

test('keeps Electron defaults when no system languages are supported', () => {
  getPreferredSystemLanguages.mockReturnValue(['zz'])
  expect(setup().contents.session.setSpellCheckerLanguages).not.toHaveBeenCalled()
})

test('preserves macOS native language detection', () => {
  Object.defineProperty(process, 'platform', { value: 'darwin' })
  expect(setup().contents.session.setSpellCheckerLanguages).not.toHaveBeenCalled()
  expect(getPreferredSystemLanguages).not.toHaveBeenCalled()
})

test('replaces the clicked correction in the originating contents only after selection', () => {
  const { contents, show, choose } = setup()
  show()
  expect(contents.insertText).not.toHaveBeenCalled()
  choose('spelling')
  expect(contents.insertText).toHaveBeenCalledWith('spelling')
  expect(contents.focus).toHaveBeenCalled()
})

test('does not replace text after the originating contents is destroyed', () => {
  const { contents, show, choose } = setup()
  show()
  contents.isDestroyed.mockReturnValue(true)
  choose('spelling')
  expect(contents.insertText).not.toHaveBeenCalled()
})

test('adds the misspelled word to the session dictionary', () => {
  const { contents, show, choose } = setup()
  const item = show().find(({ label }) => label === 'Add to dictionary')!
  expect(item.enabled).toBe(true)
  choose('Add to dictionary')
  expect(contents.session.addWordToSpellCheckerDictionary).toHaveBeenCalledWith('speling')
})

test('disables saving dictionary words in temporary browser sessions while keeping corrections', () => {
  const items = setup(false).show()
  expect(items.find(({ label }) => label === 'Add to dictionary')?.enabled).toBe(false)
  expect(items[0].label).toBe('spelling')
})

test('offers dictionary and editing actions even when there are no suggestions', () => {
  const items = setup().show({ dictionarySuggestions: [] })
  expect(items[0]).toEqual({ type: 'action', label: 'No spelling suggestions', enabled: false })
  expect(items.find(({ label }) => label === 'Undo')?.enabled).toBe(true)
  expect(items.find(({ label }) => label === 'Redo')?.enabled).toBe(false)
  expect(items.find(({ label }) => label === 'Copy')?.enabled).toBe(false)
  expect(items.find(({ label }) => label === 'Paste')?.enabled).toBe(true)
})

test('uses native corrections even when Windows reports spellcheckEnabled as false', () => {
  const items = setup().show({ spellcheckEnabled: false })
  expect(items[0].label).toBe('spelling')
})

test('omits spelling actions when Chromium reports no misspelled word', () => {
  const items = setup().show({ misspelledWord: '' })
  expect(items.some(({ label }) => label === 'spelling' || label === 'Add to dictionary')).toBe(
    false
  )
  expect(items.some(({ label }) => label === 'Paste')).toBe(true)
})

test('only offers Copy for selected read-only text, and no menu for empty noneditable areas', () => {
  const { show, contents } = setup()
  expect(show({ isEditable: false, selectionText: 'Selected text' })).toEqual([
    { type: 'action', label: 'Copy', enabled: false }
  ])
  contents.send.mockClear()
  expect(show({ isEditable: false, selectionText: '' })).toEqual([])
  expect(contents.send.mock.calls.at(-1)?.[1]).toBeNull()
})

test('disabled dictionary actions cannot be invoked through the renderer', () => {
  const { contents, show, choose } = setup(false)
  show()
  choose('Add to dictionary')
  expect(contents.session.addWordToSpellCheckerDictionary).not.toHaveBeenCalled()
})

test('rejects stale menus and actions from another window', () => {
  const { contents, show } = setup()
  show()
  const menu = contents.send.mock.calls.at(-1)![1] as TextContextMenu
  executeContextMenu(setup().contents as unknown as WebContents, { menuId: menu.id, index: 0 })
  show()
  executeContextMenu(contents as unknown as WebContents, { menuId: menu.id, index: 0 })
  expect(contents.insertText).not.toHaveBeenCalled()
})

test('dismissed menus and navigated pages cannot execute actions', () => {
  const { contents, show } = setup()
  show()
  const menu = contents.send.mock.calls.at(-1)![1] as TextContextMenu
  executeContextMenu(contents as unknown as WebContents, { menuId: menu.id })
  executeContextMenu(contents as unknown as WebContents, { menuId: menu.id, index: 0 })
  show()
  contents.getURL.mockReturnValue('https://another-page.test')
  const next = contents.send.mock.calls.at(-1)![1] as TextContextMenu
  executeContextMenu(contents as unknown as WebContents, { menuId: next.id, index: 0 })
  expect(contents.insertText).not.toHaveBeenCalled()
})

test('guest menus go to their owner while actions target the originating guest', () => {
  const owner = setup().contents
  const { contents, show, choose } = setup(false, owner as unknown as WebContents)
  show({
    isEditable: false,
    selectionText: 'Selected',
    editFlags: { canCopy: true } as ContextMenuParams['editFlags']
  })
  expect(owner.send).toHaveBeenCalledWith(
    'editing:context-menu',
    expect.objectContaining({ items: [{ type: 'action', label: 'Copy', enabled: true }] })
  )
  choose('Copy')
  expect(contents.copy).toHaveBeenCalledTimes(1)
  expect(owner.copy).not.toHaveBeenCalled()
  show()
  contents.emit('before-mouse-event', {}, { type: 'mouseDown' })
  expect(owner.send).toHaveBeenLastCalledWith('editing:context-menu', null)
})

test('configures spellchecking once per shared Session across multiple windows and webviews', () => {
  const sharedSession = {
    availableSpellCheckerLanguages: ['en-US', 'es', 'fr'],
    setSpellCheckerEnabled: jest.fn(),
    setSpellCheckerLanguages: jest.fn(),
    isPersistent: () => true,
    addWordToSpellCheckerDictionary: jest.fn(() => true)
  }
  const makeContents = (id: number): EventEmitter & { send: jest.Mock } =>
    Object.assign(new EventEmitter(), {
      session: sharedSession,
      insertText: jest.fn(),
      isDestroyed: jest.fn(() => false),
      getURL: jest.fn(() => 'app://cubit'),
      send: jest.fn(),
      focus: jest.fn(),
      copy: jest.fn(),
      undo: jest.fn(),
      redo: jest.fn(),
      cut: jest.fn(),
      paste: jest.fn(),
      selectAll: jest.fn(),
      id
    })

  const first = makeContents(1)
  const second = makeContents(2)
  const guest = makeContents(3)
  registerSpellchecking(first as unknown as WebContents)
  registerSpellchecking(second as unknown as WebContents)
  registerSpellchecking(guest as unknown as WebContents, second as unknown as WebContents)

  expect(sharedSession.setSpellCheckerEnabled).toHaveBeenCalledTimes(1)
  expect(sharedSession.setSpellCheckerLanguages).toHaveBeenCalledTimes(1)

  second.emit(
    'context-menu',
    {},
    {
      isEditable: false,
      x: 5,
      y: 10,
      selectionText: 'hello',
      misspelledWord: '',
      dictionarySuggestions: [],
      editFlags: {
        canUndo: false,
        canRedo: false,
        canCut: false,
        canCopy: true,
        canPaste: false,
        canSelectAll: false
      }
    }
  )
  expect(second.send).toHaveBeenCalledWith(
    'editing:context-menu',
    expect.objectContaining({ items: [{ type: 'action', label: 'Copy', enabled: true }] })
  )
})
