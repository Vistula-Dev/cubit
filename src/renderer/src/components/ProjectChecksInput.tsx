import { FieldHeader } from './FieldHeader'
import { ActionIcon, Button, Group, Stack, TextInput, Textarea } from '@mantine/core'
import { PlusIcon, TrashIcon } from '@phosphor-icons/react'
import type { ProjectCheck } from '../../../shared/checks'

interface ProjectChecksInputProps {
  checks: ProjectCheck[]
  onChange: (checks: ProjectCheck[]) => void
}

interface ProjectCheckRowProps {
  check: ProjectCheck
  index: number
  onRemove: () => void
  onUpdate: (fields: Partial<ProjectCheck>) => void
}

function ProjectCheckRow({
  check,
  index,
  onRemove,
  onUpdate
}: ProjectCheckRowProps): React.JSX.Element {
  return (
    <Group align="end" wrap="nowrap">
      <TextInput
        className="flex-1"
        label={`Check ${index + 1} name`}
        onChange={(event) => onUpdate({ name: event.currentTarget.value })}
        required
        value={check.name}
      />
      <Textarea
        autosize
        className="flex-[2]"
        label="Shell script"
        minRows={1}
        onChange={(event) => onUpdate({ script: event.currentTarget.value })}
        required
        value={check.script}
      />
      <ActionIcon
        aria-label={`Remove ${check.name || `check ${index + 1}`}`}
        onClick={onRemove}
        style={{ color: 'var(--color-foreground-secondary)' }}
        variant="subtle"
      >
        <TrashIcon aria-hidden />
      </ActionIcon>
    </Group>
  )
}

export function ProjectChecksInput({
  checks,
  onChange
}: ProjectChecksInputProps): React.JSX.Element {
  const update = (id: string, fields: Partial<ProjectCheck>): void =>
    onChange(checks.map((check) => (check.id === id ? { ...check, ...fields } : check)))

  return (
    <Stack gap="xs">
      <FieldHeader
        label="Automated checks"
        description="Shell scripts run in the Work Item workspace to verify implementation changes. Each check needs a name and script."
      />
      {checks.map((check, index) => (
        <ProjectCheckRow
          check={check}
          index={index}
          key={check.id}
          onRemove={() => onChange(checks.filter(({ id }) => id !== check.id))}
          onUpdate={(fields) => update(check.id, fields)}
        />
      ))}
      <Button
        className="!bg-background-secondary !text-foreground"
        leftSection={<PlusIcon aria-hidden />}
        onClick={() => onChange([...checks, { id: crypto.randomUUID(), name: '', script: '' }])}
        type="button"
      >
        Add check
      </Button>
    </Stack>
  )
}
