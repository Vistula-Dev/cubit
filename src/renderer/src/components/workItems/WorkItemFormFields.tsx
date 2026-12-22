import { useSettings } from '../settings/useSettings'
import { WorkItemNameInput } from './WorkItemNameInput'
import { WorkItemAssistanceToggle } from './WorkItemAssistanceToggle'
import { WorkItemDescriptionEditor } from '@renderer/components/workItems/WorkItemDescriptionEditor'

interface WorkItemFormFieldsProps {
  assistanceMode: boolean
  assistanceModeDisabled?: boolean
  description: string
  name: string
  nameError?: string
  statusPicker: React.ReactNode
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
  statusPicker,
  onAssistanceModeChange,
  onDescriptionChange,
  onNameChange
}: WorkItemFormFieldsProps): React.JSX.Element {
  const { reply } = useSettings()
  return (
    <>
      <WorkItemNameInput error={nameError} onChange={onNameChange} required value={name} />
      {statusPicker}
      <WorkItemDescriptionEditor
        description={description}
        hideLabel
        inline
        placeholder="Describe the work item"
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
