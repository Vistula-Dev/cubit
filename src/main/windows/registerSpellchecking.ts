import { randomUUID } from 'node:crypto'
import { app, type Session, type WebContents } from 'electron'
import type { ContextMenuChoice, TextContextMenu } from '../../shared/editing.ts'

interface ActiveContextMenu {
  id: string
  source: WebContents
  url: string
  actions: Map<number, () => void | Promise<void>>
}

const contextMenus = new WeakMap<WebContents, ActiveContextMenu>()
const configuredSessions = new WeakSet<Session>()

function configureSpellcheckingSession(session: Session): void {
  if (configuredSessions.has(session)) return
  configuredSessions.add(session)
  session.setSpellCheckerEnabled(true)
  if (process.platform !== 'darwin') {
    const available = session.availableSpellCheckerLanguages
    const languages = app.getPreferredSystemLanguages().flatMap((preferred) => {
      const base = preferred.split('-')[0]
      const match =
        available.find((language) => language.toLowerCase() === preferred.toLowerCase()) ??
        available.find((language) => language === base) ??
        available.find((language) => language.split('-')[0] === base)
      return match ? [match] : []
    })
    if (languages.length) session.setSpellCheckerLanguages([...new Set(languages)])
  }
}

export function executeContextMenu(
  owner: WebContents,
  choice: ContextMenuChoice
): void | Promise<void> {
  const menu = contextMenus.get(owner)
  if (!menu || menu.id !== choice.menuId) return
  contextMenus.delete(owner)
  if (choice.index === undefined || menu.source.isDestroyed() || menu.source.getURL() !== menu.url)
    return
  const run = menu.actions.get(choice.index)
  if (run) {
    menu.source.focus()
    return run()
  }
}

function dismissContextMenu(owner: WebContents, source?: WebContents): void {
  const menu = contextMenus.get(owner)
  if (!menu || (source && source !== menu.source)) return
  contextMenus.delete(owner)
  if (!owner.isDestroyed()) owner.send('editing:context-menu', null)
}

export function registerSpellchecking(contents: WebContents, owner = contents): void {
  const { session } = contents
  configureSpellcheckingSession(session)

  contents.on('context-menu', (_event, params) => {
    if (!params.isEditable && !params.selectionText) {
      dismissContextMenu(owner)
      return
    }
    const items: TextContextMenu['items'] = []
    const actions = new Map<number, () => void | Promise<void>>()
    const addAction = (label: string, enabled: boolean, run: () => void | Promise<void>): void => {
      if (enabled) actions.set(items.length, run)
      items.push({ type: 'action', label, enabled })
    }
    // On Windows, spellcheckEnabled can be false even when Chromium supplies corrections.
    if (params.isEditable && params.misspelledWord) {
      for (const suggestion of params.dictionarySuggestions) {
        // Focusing the styled menu clears Chromium's misspelling marker; restore and replace the selection.
        addAction(suggestion, true, () => contents.insertText(suggestion))
      }
      if (!params.dictionarySuggestions.length)
        addAction('No spelling suggestions', false, () => {})
      addAction('Add to dictionary', session.isPersistent(), () => {
        session.addWordToSpellCheckerDictionary(params.misspelledWord)
      })
      items.push({ type: 'separator' })
    }
    const { editFlags } = params
    if (params.isEditable) {
      addAction('Undo', editFlags.canUndo, () => contents.undo())
      addAction('Redo', editFlags.canRedo, () => contents.redo())
      items.push({ type: 'separator' })
      addAction('Cut', editFlags.canCut, () => contents.cut())
    }
    addAction('Copy', editFlags.canCopy, () => contents.copy())
    if (params.isEditable) {
      addAction('Paste', editFlags.canPaste, () => contents.paste())
      items.push({ type: 'separator' })
      addAction('Select All', editFlags.canSelectAll, () => contents.selectAll())
    }
    const id = randomUUID()
    contextMenus.set(owner, { id, source: contents, url: contents.getURL(), actions })
    owner.send('editing:context-menu', {
      id,
      x: params.x,
      y: params.y,
      items
    })
  })
  contents.on('did-navigate', () => dismissContextMenu(owner, contents))
  contents.on('destroyed', () => dismissContextMenu(owner, contents))
  if (owner !== contents)
    contents.on('before-mouse-event', (_event, mouse) => {
      if (mouse.type === 'mouseDown') dismissContextMenu(owner)
    })
}
