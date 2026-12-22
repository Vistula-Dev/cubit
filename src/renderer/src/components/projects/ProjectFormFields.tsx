import { Group, Textarea, TextInput } from '@mantine/core'
import { ProjectColorInput } from '@renderer/components/projects/ProjectColorInput'

interface ProjectFormFieldsProps {
  color: string
  description: string
  descriptionMinRows?: number
  name: string
  nameError?: string
  onDescriptionChange: (description: string) => void
  onColorChange: (color: string) => void
  onNameChange: (name: string) => void
}

export function ProjectFormFields({
  color,
  description,
  descriptionMinRows = 4,
  name,
  nameError,
  onDescriptionChange,
  onColorChange,
  onNameChange
}: ProjectFormFieldsProps): React.JSX.Element {
  return (
    <>
      <Group align="end" wrap="nowrap">
        <TextInput
          className="flex-1"
          error={nameError}
          label="Name"
          onChange={(event) => onNameChange(event.currentTarget.value)}
          required
          value={name}
        />
        <ProjectColorInput color={color} onChange={onColorChange} />
      </Group>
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
