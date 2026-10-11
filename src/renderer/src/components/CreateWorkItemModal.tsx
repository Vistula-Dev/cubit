import { Button, Modal, Stack } from '@mantine/core'
import { WorkItemFormFields } from '@renderer/components/WorkItemFormFields'
import { useTabActive, useTabGuard, useTabValue } from './tabContext'
import { useState, type SubmitEvent } from 'react'

interface CreateWorkItemModalProps {
  onClose: () => void
  onCreate: (name: string, description: string, assistanceMode: boolean) => Promise<string | null>
  opened: boolean
}

export function CreateWorkItemModal({
  onClose,
  onCreate,
  opened
}: CreateWorkItemModalProps): React.JSX.Element {
  const active = useTabActive()
  const [assistanceMode, setAssistanceMode] = useTabValue('new-work-item-assistance', false)
  const [description, setDescription] = useTabValue('new-work-item-description', '')
  const [name, setName] = useTabValue('new-work-item-name', '')
  const [nameError, setNameError] = useState<string>()

  const close = (): void => {
    setAssistanceMode(false)
    setDescription('')
    setName('')
    setNameError(undefined)
    onClose()
  }

  const save = async (): Promise<string | null> => {
    if (!name.trim()) return 'Work item name is required'
    const error = await onCreate(name.trim(), description, assistanceMode)
    if (!error) close()
    return error
  }
  useTabGuard('new-work-item', {
    dirty: !!name || !!description || assistanceMode,
    save,
    discard: close
  })
  const createWorkItem = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    const error = await save()
    if (error) setNameError(error)
  }

  return (
    <Modal
      centered
      onClose={close}
      opened={opened && active}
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
