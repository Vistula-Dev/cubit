import { Button, Stack, TextInput } from '@mantine/core'
import { DownloadSimpleIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type { LinkPreview } from '../../../../shared/integrations/taskSources/publication'
import { inputClasses, secondaryClass } from '../../components/controlClasses'
import { TaskSourceModal, type ProjectPublicationProps } from '../taskSources/ProjectPublication'
import { LinkReview } from '../taskSources/PublicationControls'
import { parseClickUpTask } from './parseClickUpTask'

function ImportTaskInput({
  projectId,
  controls,
  onPreview
}: ProjectPublicationProps & {
  onPreview: (preview: LinkPreview | null) => void
}): React.JSX.Element {
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)
  const load = async (): Promise<void> => {
    const taskId = parseClickUpTask(value)
    if (!taskId) {
      setError('Enter a ClickUp task URL or ID.')
      return
    }
    onPreview(null)
    const reply = await controls.run({ action: 'previewLink', projectId, taskId })
    if (reply.ok) onPreview(reply.linkPreview)
  }
  return (
    <Stack gap="sm">
      <TextInput
        spellCheck={false}
        label="ClickUp task URL or ID"
        classNames={inputClasses}
        value={value}
        disabled={controls.busy}
        error={error}
        onChange={(event) => {
          setValue(event.currentTarget.value)
          onPreview(null)
          setError(null)
        }}
      />
      <Button
        className={secondaryClass}
        disabled={controls.busy || !value.trim()}
        onClick={() => void load()}
      >
        Preview task import
      </Button>
    </Stack>
  )
}

function ImportForm({
  projectId,
  controls,
  onClose
}: ProjectPublicationProps & { onClose: () => void }): React.JSX.Element {
  const [preview, setPreview] = useState<LinkPreview | null>(null)
  return (
    <Stack gap="sm">
      <ImportTaskInput projectId={projectId} controls={controls} onPreview={setPreview} />
      {preview && <LinkReview preview={preview} controls={controls} onClose={onClose} />}
    </Stack>
  )
}

export function ClickUpImportModal({
  projectId,
  controls,
  opened,
  onClose
}: ProjectPublicationProps & { opened: boolean; onClose: () => void }): React.JSX.Element {
  return (
    <TaskSourceModal
      title="Import ClickUp task"
      opened={opened}
      controls={controls}
      onClose={onClose}
    >
      <ImportForm projectId={projectId} controls={controls} onClose={onClose} />
    </TaskSourceModal>
  )
}

export function ClickUpTaskImport({
  projectId,
  controls
}: ProjectPublicationProps): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  return (
    <>
      <Button
        className={secondaryClass}
        leftSection={<DownloadSimpleIcon size={16} />}
        disabled={controls.busy}
        onClick={() => setOpened(true)}
      >
        Import ClickUp task
      </Button>
      <ClickUpImportModal
        projectId={projectId}
        controls={controls}
        opened={opened}
        onClose={() => setOpened(false)}
      />
    </>
  )
}
