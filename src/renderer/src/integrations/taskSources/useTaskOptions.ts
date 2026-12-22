import { useEffect, useState } from 'react'
import { taskSourceAPI } from './useTaskSourceControls'
import type { TaskEditOptions } from '../../../../shared/integrations/taskSources/metadata'
import type { TaskItem } from './metadataDraft'

export function useTaskOptions(item: TaskItem): {
  options: TaskEditOptions | null
  error: string | null
  refresh: () => void
} {
  const [options, setOptions] = useState<TaskEditOptions | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    void taskSourceAPI(item.task.vendor)
      .request({ action: 'taskOptions', workItemId: item.id })
      .then((reply) => {
        if (!active) return
        if (reply.ok) {
          setOptions(reply.taskOptions)
          setError(null)
        } else {
          setOptions(null)
          setError(reply.error)
        }
      })
      .catch(() => {
        if (!active) return
        setOptions(null)
        setError('Task options could not be loaded. Refresh to retry.')
      })
    return () => {
      active = false
    }
  }, [item.id, item.task.vendor, item.task.id, item.task.accountId, item.task.listId, revision])
  return { options, error, refresh: () => setRevision((value) => value + 1) }
}
