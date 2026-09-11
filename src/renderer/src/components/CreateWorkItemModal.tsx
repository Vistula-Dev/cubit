import { Button, Modal, Stack } from '@mantine/core'
import { WorkItemFormFields } from '@renderer/components/WorkItemFormFields'
import { useState, type SubmitEvent } from 'react'

interface CreateWorkItemModalProps {
  onClose: () => void
  onCreate: (name: string, description: string, assistanceMode: boolean) => void
  opened: boolean
}

export function CreateWorkItemModal({
  onClose,
  onCreate,
  opened
}: CreateWorkItemModalProps): React.JSX.Element {
  const [assistanceMode, setAssistanceMode] = useState(false)
  const [description, setDescription] = useState('')
  const [name, setName] = useState('')
  const [nameError, setNameError] = useState<string>()

  const close = (): void => {
    setAssistanceMode(false)
    setDescription('')
    setName('')
    setNameError(undefined)
    onClose()
  }

  const createWorkItem = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault()
    const trimmedName = name.trim()
    if (!trimmedName) {
      setNameError('Work item name is required')
      return
    }

    onCreate(trimmedName, description, assistanceMode)
    close()
  }

  return (
    <Modal
      centered
      onClose={close}
      opened={opened}
      removeScrollProps={{ removeScrollBar: false }}
      title="New Work Item"
    >
      <form onSubmit={createWorkItem}>
        <Stack>
          <WorkItemFormFields
            assistanceMode={assistanceMode}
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
          <Button type="submit">Create Work Item</Button>
        </Stack>
      </form>
    </Modal>
  )
}
