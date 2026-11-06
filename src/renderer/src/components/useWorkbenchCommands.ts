import { useContext, useLayoutEffect, useState } from 'react'
import { workbenchCommands } from '../models/WorkbenchCommands'
import type { WorkbenchCommand } from '../models/workbenchCommandDefinitions'
import { TabContext } from './tabContext'

export function useWorkbenchCommands(commands: WorkbenchCommand[], available = true): void {
  const [owner] = useState(() => Symbol())
  const active = useContext(TabContext)?.focused ?? true
  useLayoutEffect(() => {
    if (active && available) return workbenchCommands.register(owner, commands)
    return undefined
  })
}
