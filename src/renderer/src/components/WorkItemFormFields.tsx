import { Switch, TextInput } from '@mantine/core'
import { WorkItemDescriptionEditor } from '@renderer/components/WorkItemDescriptionEditor'

interface WorkItemFormFieldsProps {
  assistanceMode: boolean
  assistanceModeDisabled?: boolean
  description: string
  name: string
  nameError?: string
  onAssistanceModeChange: (assistanceMode: boolean) => void
  onDescriptionChange: (description: string) => void
  onNameChange: (name: string) => void
}

export function WorkItemFormFields({
  assistanceMode,
  assistanceModeDisabled,
  description,
  name,
  nameError,
  onAssistanceModeChange,
  onDescriptionChange,
  onNameChange
}: WorkItemFormFieldsProps): React.JSX.Element {
  return (
    <>
      <TextInput
        error={nameError}
        label="Name"
        onChange={(event) => onNameChange(event.currentTarget.value)}
        required
        value={name}
      />
      <WorkItemDescriptionEditor
        description={description}
        onDescriptionChange={onDescriptionChange}
      />
      <Switch
        checked={assistanceMode}
        disabled={assistanceModeDisabled}
        label="Assistance mode"
        onChange={(event) => onAssistanceModeChange(event.currentTarget.checked)}
        styles={{
          track: {
            backgroundColor: assistanceMode ? 'var(--color-kanban-running)' : undefined
          }
        }}
      />
    </>
  )
}
