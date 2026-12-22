import { createContext, useContext } from 'react'
import {
  taskSourceNames,
  type TaskSourceVendor
} from '../../../../shared/integrations/taskSources/externalTask'

interface TaskSourceLabels {
  vendor: TaskSourceVendor
  label: string
  taskLabel: string
  /** The site a task link opens. */
  site: string
  statusLabel: string
}

const linkLabels: Record<TaskSourceVendor, Pick<TaskSourceLabels, 'site' | 'statusLabel'>> = {
  clickup: { site: 'ClickUp', statusLabel: 'ClickUp status' },
  github: { site: 'GitHub', statusLabel: 'Issue state' }
}

export const TaskSourceContext = createContext<TaskSourceVendor | null>(null)

/** The tracker that surrounding components work with, unless one is named here. */
export function useTaskSource(named?: TaskSourceVendor): TaskSourceLabels {
  const surrounding = useContext(TaskSourceContext)
  const vendor = named ?? surrounding
  if (!vendor) throw new Error('A task source is required.')
  return { vendor, ...taskSourceNames[vendor], ...linkLabels[vendor] }
}
