import { useEffect, useState } from 'react'
import type { ClickUpTaskOptions } from '../../../../shared/integrations/clickup/metadata'
import type { ClickUpTaskItem } from './clickUpMetadata'

export function useClickUpTaskOptions(item: ClickUpTaskItem): {
  options: ClickUpTaskOptions | null
  error: string
  refresh: () => void
} {
  const [options, setOptions] = useState<ClickUpTaskOptions | null>(null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    void (
      item.task.vendor === 'github'
        ? window.api.integrations.githubIssues
        : window.api.integrations.clickup
    )
      .request({ action: 'taskOptions', workItemId: item.id })
      .then((reply) => {
        if (!active) return
        if (reply.ok && reply.taskOptions) {
          setOptions(reply.taskOptions)
          setError('')
        } else {
          setOptions(null)
          setError(
            reply.ok ? 'ClickUp metadata options are unavailable. Refresh to retry.' : reply.error
          )
        }
      })
      .catch(() => {
        if (!active) return
        setOptions(null)
        setError('ClickUp metadata options could not be loaded. Refresh to retry.')
      })
    return () => {
      active = false
    }
  }, [item.id, item.task.vendor, item.task.id, item.task.accountId, item.task.listId, revision])
  return { options, error, refresh: () => setRevision((value) => value + 1) }
}
