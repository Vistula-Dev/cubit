import { createContext, useContext } from 'react'
import type { ExternalTask } from '../../../../shared/integrations/taskSources/externalTask'

export const TaskSourceContext = createContext<ExternalTask['vendor']>('clickup')
export function useTaskSource(): { vendor: ExternalTask['vendor']; label: string } {
  const vendor = useContext(TaskSourceContext)
  return { vendor, label: vendor === 'github' ? 'GitHub Issues' : 'ClickUp' }
}
