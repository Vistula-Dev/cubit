import { createContext, useContext } from 'react'
import type { ExternalTask } from '../../../../shared/integrations/taskSources/externalTask'

type Vendor = ExternalTask['vendor']

interface TaskSourceNames {
  vendor: Vendor
  label: string
  taskLabel: string
  /** The site a task link opens. */
  site: string
  statusLabel: string
}

const names: Record<Vendor, Omit<TaskSourceNames, 'vendor'>> = {
  clickup: {
    label: 'ClickUp',
    taskLabel: 'ClickUp task',
    site: 'ClickUp',
    statusLabel: 'ClickUp status'
  },
  github: {
    label: 'GitHub Issues',
    taskLabel: 'GitHub Issue',
    site: 'GitHub',
    statusLabel: 'Issue state'
  }
}

export const TaskSourceContext = createContext<Vendor>('clickup')
export function useTaskSource(): TaskSourceNames {
  const vendor = useContext(TaskSourceContext)
  return { vendor, ...names[vendor] }
}
