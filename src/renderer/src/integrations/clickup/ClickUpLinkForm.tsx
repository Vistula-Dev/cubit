import { Button, Stack, TextInput } from '@mantine/core'
import { useState } from 'react'
import type { LinkPreview } from '../../../../shared/integrations/taskSources/publication'
import { inputClasses, secondaryClass } from '../../components/controlClasses'
import { LinkReview, type WorkItemLinkProps } from '../taskSources/PublicationControls'

export function ClickUpLinkForm({
  projectId,
  workItemId,
  controls
}: WorkItemLinkProps): React.JSX.Element {
  const [taskId, setTaskId] = useState('')
  const [preview, setPreview] = useState<LinkPreview | null>(null)
  const load = async (): Promise<void> => {
    const reply = await controls.run({
      action: 'previewLink',
      projectId,
      workItemId,
      taskId: taskId.trim()
    })
    if (reply.ok) setPreview(reply.linkPreview)
  }
  if (preview)
    return <LinkReview preview={preview} controls={controls} onClose={() => setPreview(null)} />
  return (
    <Stack gap="xs">
      <TextInput
        spellCheck={false}
        label="Existing ClickUp task ID"
        classNames={inputClasses}
        value={taskId}
        onChange={(event) => setTaskId(event.currentTarget.value)}
      />
      <Button
        className={secondaryClass}
        disabled={controls.busy || !taskId.trim()}
        onClick={() => void load()}
      >
        Preview task link
      </Button>
    </Stack>
  )
}
