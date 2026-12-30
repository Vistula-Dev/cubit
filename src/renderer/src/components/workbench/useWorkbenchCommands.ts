import {
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'
import { workbenchCommands } from './WorkbenchCommands'
import type {
  WorkbenchCommand,
  WorkbenchCommandId,
  WorkbenchCommandState
} from './workbenchCommandDefinitions'
import { TabContext } from './tabContext'

export function useWorkbenchCommands(commands: WorkbenchCommand[], available = true): void {
  const [owner] = useState(() => Symbol())
  const active = useContext(TabContext)?.focused ?? true
  const latest = useRef(commands)
  const registration = useRef<{ key: string; dispose: () => void } | null>(null)
  useLayoutEffect(() => {
    latest.current = commands
    const key =
      active && available
        ? JSON.stringify(
            commands.map(({ id, label, checked, shortcut, enabled }) => [
              id,
              label,
              checked,
              shortcut,
              enabled
            ])
          )
        : ''
    if (registration.current?.key === key) return
    const previous = registration.current
    registration.current = key
      ? {
          key,
          dispose: workbenchCommands.register(
            owner,
            commands.map((command) => ({
              ...command,
              run: () => latest.current.find(({ id }) => id === command.id)?.run()
            }))
          )
        }
      : null
    previous?.dispose()
  })
  useLayoutEffect(
    () => () => {
      registration.current?.dispose()
      registration.current = null
    },
    []
  )
}

export function useWorkbenchCommand(id: WorkbenchCommandId): WorkbenchCommandState | undefined {
  const subscribe = useCallback(
    (listener: () => void) => workbenchCommands.subscribe(id, listener),
    [id]
  )
  const getSnapshot = useCallback(() => workbenchCommands.getSnapshot(id), [id])
  return useSyncExternalStore(subscribe, getSnapshot)
}

export function useCommandShortcut(id: WorkbenchCommandId): string | undefined {
  const getSnapshot = useCallback(() => workbenchCommands.getShortcut(id), [id])
  return useSyncExternalStore(workbenchCommands.subscribeKeybindings, getSnapshot)
}

export function useCommandLabel(label: string, id: WorkbenchCommandId): string {
  const shortcut = useCommandShortcut(id)
  return shortcut ? `${label} (${shortcut})` : label
}

export function useCommandAriaKeyshortcuts(id: WorkbenchCommandId): string | undefined {
  const getSnapshot = useCallback(() => workbenchCommands.getAriaKeyshortcuts(id), [id])
  return useSyncExternalStore(workbenchCommands.subscribeKeybindings, getSnapshot)
}
