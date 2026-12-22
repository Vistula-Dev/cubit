import {
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'
import { workbenchCommands } from '../../models/WorkbenchCommands'
import type {
  WorkbenchCommand,
  WorkbenchCommandId,
  WorkbenchCommandState
} from '../../models/workbenchCommandDefinitions'
import { TabContext } from './tabContext'

export function useWorkbenchCommands(commands: WorkbenchCommand[], available = true): void {
  const [owner] = useState(() => Symbol())
  const active = useContext(TabContext)?.focused ?? true
  const dispose = useRef<(() => void) | undefined>(undefined)
  useLayoutEffect(() => {
    if (active && available) dispose.current = workbenchCommands.register(owner, commands)
    else {
      dispose.current?.()
      dispose.current = undefined
    }
  })
  useLayoutEffect(() => () => dispose.current?.(), [])
}

export function useWorkbenchCommand(id: WorkbenchCommandId): WorkbenchCommandState | undefined {
  const subscribe = useCallback(
    (listener: () => void) => workbenchCommands.subscribe(id, listener),
    [id]
  )
  const getSnapshot = useCallback(() => workbenchCommands.getSnapshot(id), [id])
  return useSyncExternalStore(subscribe, getSnapshot)
}
