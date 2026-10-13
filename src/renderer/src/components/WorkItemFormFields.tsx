import { useSettings } from '../utils/useSettings'
import { TextInput } from '@mantine/core'
import { WorkItemAssistanceToggle } from './WorkItemAssistanceToggle'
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
  const { reply } = useSettings()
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
        hideToolbar={!reply.settings['workItem.richTextControls']}
        onDescriptionChange={onDescriptionChange}
      />
      <WorkItemAssistanceToggle
        checked={assistanceMode}
        disabled={assistanceModeDisabled}
        onChange={onAssistanceModeChange}
      />
    </>
  )
}
