import { Button, Modal, Stack, Switch, Textarea, TextInput } from '@mantine/core'
import { useState, type FormEvent } from 'react'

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

  const createWorkItem = (event: FormEvent<HTMLFormElement>): void => {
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
          <TextInput
            error={nameError}
            label="Name"
            onChange={(event) => {
              setName(event.currentTarget.value)
              setNameError(undefined)
            }}
            required
            value={name}
          />
          <Textarea
            autosize
            label="Description"
            minRows={4}
            onChange={(event) => setDescription(event.currentTarget.value)}
            value={description}
          />
          <Switch
            checked={assistanceMode}
            label="Assistance mode"
            onChange={(event) => setAssistanceMode(event.currentTarget.checked)}
            styles={{
              track: {
                backgroundColor: assistanceMode ? 'var(--color-kanban-running)' : undefined
              }
            }}
          />
          <Button type="submit">Create Work Item</Button>
        </Stack>
      </form>
    </Modal>
  )
}
