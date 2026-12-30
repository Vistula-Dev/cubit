import { useEffect } from 'react'
import type { Editor } from '@tiptap/react'
import type { EditCommand } from '../../../../shared/editing'
import { useEditingRequest } from './useEditingRequest'
import { workbenchCommands } from './WorkbenchCommands'
import type { WorkbenchCommandId } from './workbenchCommandDefinitions'

const richEditors = new WeakMap<HTMLElement, Editor>()
const terminalEditingCommands: Partial<Record<EditCommand, WorkbenchCommandId>> = {
  copy: 'terminal.copy',
  paste: 'terminal.paste',
  selectAll: 'terminal.selectAll'
}

export function registerRichEditor(editor: Editor): () => void {
  const element = editor.view.dom
  richEditors.set(element, editor)
  return () => richEditors.delete(element)
}

/** Whether Ctrl+Z in this element belongs to a text field, a rich text editor or a terminal. */
export function ownsUndoShortcut(element: Element): boolean {
  return !!element.closest(
    'input:not([type="checkbox"], [type="radio"], [readonly]), textarea, [contenteditable="true"], [data-terminal-panel]'
  )
}

/** Offers the editing commands for the focused text and returns why the last one failed. */
export function useWorkbenchEditing(): string | null {
  const { error, execute: requestEdit } = useEditingRequest()
  useEffect(() => {
    const owner = Symbol()
    let target: HTMLElement | null = null
    let range: Range | undefined
    let dispose: (() => void) | undefined
    const update = (): void => {
      const focused = document.activeElement
      if (focused instanceof HTMLElement && !focused.closest('[data-application-menu]')) {
        target = focused
        const selection = window.getSelection()
        range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : undefined
      }
      const editable = !!target?.matches(
        'input:not(:disabled):not([readonly]), textarea:not(:disabled):not([readonly]), [contenteditable="true"]'
      )
      const editor = target ? richEditors.get(target) : undefined
      const terminal = !!target?.closest('[data-terminal-panel]')
      const execute = (action: EditCommand): void => {
        if (!target?.isConnected) return
        const savedRange = range
        target.focus({ preventScroll: true })
        const terminalCommand = terminal ? terminalEditingCommands[action] : undefined
        if (terminalCommand) {
          workbenchCommands.execute(terminalCommand)
          return
        }
        if (
          action === 'selectAll' &&
          (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)
        ) {
          target.select()
          return
        }
        if (savedRange) {
          const selection = window.getSelection()
          selection?.removeAllRanges()
          selection?.addRange(savedRange)
        }
        if (editor && (action === 'undo' || action === 'redo')) {
          editor.commands[action]()
        } else if (editor && action === 'selectAll') {
          editor.commands.selectAll()
        } else {
          requestEdit({ action: 'command', command: action })
        }
      }
      dispose = workbenchCommands.register(
        owner,
        (['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'] as const).map((action) => {
          const terminalCommand = terminal ? terminalEditingCommands[action] : undefined
          return {
            id: `edit.${action}`,
            shortcut: terminalCommand ? workbenchCommands.getShortcut(terminalCommand) : undefined,
            enabled:
              !!target?.isConnected &&
              (!terminal || !!terminalCommand) &&
              (action === 'copy' || action === 'selectAll' || editable) &&
              (!editor || (action !== 'undo' && action !== 'redo') || editor.can()[action]()),
            run: () => execute(action)
          }
        })
      )
    }
    document.addEventListener('focusin', update)
    document.addEventListener('selectionchange', update)
    const unsubscribeKeybindings = workbenchCommands.subscribeKeybindings(update)
    update()
    return () => {
      dispose?.()
      unsubscribeKeybindings()
      document.removeEventListener('focusin', update)
      document.removeEventListener('selectionchange', update)
    }
  }, [requestEdit])
  return error
}
