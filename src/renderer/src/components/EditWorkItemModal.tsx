import { Button, Modal, Stack, Text } from '@mantine/core'
import { WorkItemFormFields } from '@renderer/components/WorkItemFormFields'
import { RunPanel } from '@renderer/components/RunPanel'
import { WorkItem } from '@renderer/models/WorkItem'
import { useState, type SubmitEvent } from 'react'

interface EditWorkItemModalProps {
  onClose: () => void
  onEdit: (name: string, description: string, assistanceMode: boolean) => void
  opened: boolean
  workItem: WorkItem
}

export function EditWorkItemModal({
  onClose,
  onEdit,
  opened,
  workItem
}: EditWorkItemModalProps): React.JSX.Element {
  const [assistanceMode, setAssistanceMode] = useState(workItem.assistanceMode)
  const [description, setDescription] = useState(workItem.description)
  const [name, setName] = useState(workItem.name)
  const [nameError, setNameError] = useState<string>()

  const save = (): void => onEdit(name.trim() || workItem.name, description, assistanceMode)

  const close = (): void => {
    save()
    onClose()
  }

  const updateWorkItem = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault()
    if (!name.trim()) {
      setNameError('Work item name is required')
      return
    }
    save()
    onClose()
  }

  return (
    <Modal
      centered
      onClose={close}
      opened={opened}
      removeScrollProps={{ removeScrollBar: false }}
      title="Edit Work Item"
    >
      <form onSubmit={updateWorkItem}>
        <Stack>
          <WorkItemFormFields
            assistanceMode={assistanceMode}
            assistanceModeDisabled={workItem.lifecycleState !== 'draft'}
            description={description}
            name={name}
            nameError={nameError}
            onAssistanceModeChange={setAssistanceMode}
            onDescriptionChange={setDescription}
            onNameChange={(nextName) => {
              setName(nextName)
              setNameError(undefined)
            }}
          />
          <Text c="dimmed" size="sm">
            Lifecycle state: {workItem.lifecycleState}
          </Text>
          <RunPanel prompt={description.trim() || name.trim()} />
          <Button type="submit">Update Work Item</Button>
        </Stack>
      </form>
    </Modal>
  )
}
