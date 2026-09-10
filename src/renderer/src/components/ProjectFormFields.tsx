import { Textarea, TextInput } from '@mantine/core'

interface ProjectFormFieldsProps {
  description: string
  descriptionMinRows?: number
  name: string
  nameError?: string
  onDescriptionChange: (description: string) => void
  onNameChange: (name: string) => void
}

export function ProjectFormFields({
  description,
  descriptionMinRows = 4,
  name,
  nameError,
  onDescriptionChange,
  onNameChange
}: ProjectFormFieldsProps): React.JSX.Element {
  return (
    <>
      <TextInput
        error={nameError}
        label="Name"
        onChange={(event) => onNameChange(event.currentTarget.value)}
        required
        value={name}
      />
      <Textarea
        autosize
        label="Description"
        minRows={descriptionMinRows}
        onChange={(event) => onDescriptionChange(event.currentTarget.value)}
        value={description}
      />
    </>
  )
}
