import { createContext, useContext } from 'react'
import type { ExternalTask } from '../../../../shared/taskSources'

export const TaskSourceContext = createContext<ExternalTask['vendor']>('clickup')
export function useTaskSource(): { vendor: ExternalTask['vendor']; label: string } {
  const vendor = useContext(TaskSourceContext)
  return { vendor, label: vendor === 'github' ? 'GitHub Issues' : 'ClickUp' }
}
