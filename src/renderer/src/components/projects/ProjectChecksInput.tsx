import { useState, type ReactNode } from 'react'
import { ActionIcon, Button, Group, Modal, Stack, Table, TextInput, Textarea } from '@mantine/core'
import { PencilIcon, PlusIcon, TrashIcon } from '@phosphor-icons/react'
import { projectCheckSchema, type ProjectCheck } from '../../../../shared/workItems/checks'
import { FieldHeader } from '../FieldHeader'
import { buttonClass } from '../controlClasses'

interface ProjectChecksInputProps {
  checks: ProjectCheck[]
  onChange: (checks: ProjectCheck[]) => void
}

function CheckFields({
  draft,
  update
}: {
  draft: ProjectCheck
  update: (check: ProjectCheck) => void
}): React.JSX.Element {
  return (
    <>
      <TextInput
        label="Name"
        required
        maxLength={200}
        value={draft.name}
        onChange={(event) => update({ ...draft, name: event.currentTarget.value })}
      />
      <Textarea
        spellCheck={false}
        label="Command / script"
        required
        autosize
        minRows={4}
        maxRows={15}
        maxLength={100_000}
        value={draft.script}
        onChange={(event) => update({ ...draft, script: event.currentTarget.value })}
      />
    </>
  )
}

function DiscardCheckModal({
  opened,
  keepEditing,
  discard
}: {
  opened: boolean
  keepEditing: () => void
  discard: () => void
}): React.JSX.Element {
  return (
    <Modal opened={opened} onClose={keepEditing} title="Discard unsaved changes?">
      <Group justify="flex-end">
        <Button className="!bg-background-secondary !text-foreground" onClick={keepEditing}>
          Keep editing
        </Button>
        <Button className="!bg-danger !text-on-accent" onClick={discard}>
          Discard
        </Button>
      </Group>
    </Modal>
  )
}

function CheckEditor({
  check,
  creating,
  onSave,
  onClose
}: {
  check: ProjectCheck
  creating: boolean
  onSave: (check: ProjectCheck) => void
  onClose: () => void
}): React.JSX.Element {
  const [draft, update] = useState(check)
  const [confirm, setConfirm] = useState(false)
  const parsed = projectCheckSchema.safeParse(draft)
  const close = (): void => {
    if (draft.name !== check.name || draft.script !== check.script) setConfirm(true)
    else onClose()
  }
  return (
    <Modal opened onClose={close} title={creating ? 'New check' : 'Edit check'}>
      <Stack>
        <CheckFields draft={draft} update={update} />
        <Group justify="flex-end">
          <Button className="!bg-background-secondary !text-foreground" onClick={close}>
            Cancel
          </Button>
          <Button
            className={buttonClass}
            disabled={!parsed.success}
            onClick={() => {
              if (parsed.success) onSave(parsed.data)
            }}
          >
            Save
          </Button>
        </Group>
      </Stack>
      <DiscardCheckModal opened={confirm} keepEditing={() => setConfirm(false)} discard={onClose} />
    </Modal>
  )
}

function CheckRow({
  check,
  edit,
  remove
}: {
  check: ProjectCheck
  edit: () => void
  remove: () => void
}): React.JSX.Element {
  return (
    <Table.Tr>
      <Table.Td>{check.name}</Table.Td>
      <Table.Td>
        <pre className="max-w-xl whitespace-pre-wrap break-all text-sm">{check.script}</pre>
      </Table.Td>
      <Table.Td>
        <Group gap="xs" justify="flex-end" wrap="nowrap">
          <ActionIcon
            aria-label={`Edit ${check.name}`}
            className="!bg-background-secondary !text-foreground"
            onClick={edit}
          >
            <PencilIcon aria-hidden />
          </ActionIcon>
          <ActionIcon
            aria-label={`Delete ${check.name}`}
            className="!bg-background-secondary !text-foreground"
            onClick={remove}
          >
            <TrashIcon aria-hidden />
          </ActionIcon>
        </Group>
      </Table.Td>
    </Table.Tr>
  )
}

function ChecksTable({
  checks,
  onChange,
  edit
}: ProjectChecksInputProps & { edit: (check: ProjectCheck) => void }): React.JSX.Element {
  return (
    <Table>
      <Table.Thead>
        <Table.Tr>
          <Table.Th>Name</Table.Th>
          <Table.Th>Command</Table.Th>
          <Table.Th>
            <span className="sr-only">Actions</span>
          </Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {checks.map((check) => (
          <CheckRow
            key={check.id}
            check={check}
            edit={() => edit(check)}
            remove={() => onChange(checks.filter(({ id }) => id !== check.id))}
          />
        ))}
      </Table.Tbody>
    </Table>
  )
}

export function ProjectChecksInput({
  checks,
  onChange,
  title,
  status
}: ProjectChecksInputProps & { title: string; status: ReactNode }): React.JSX.Element {
  const [editing, setEditing] = useState<ProjectCheck | null>(null)
  return (
    <Stack gap="xs">
      <FieldHeader
        label={title}
        description="Shell scripts run in the Work Item workspace after implementation acceptance."
      >
        {status}
      </FieldHeader>
      <ChecksTable checks={checks} onChange={onChange} edit={setEditing} />
      <Button
        className="self-start !bg-background-secondary !text-foreground"
        leftSection={<PlusIcon aria-hidden />}
        disabled={checks.length >= 100}
        onClick={() => setEditing({ id: crypto.randomUUID(), name: '', script: '' })}
      >
        New check
      </Button>
      {editing && (
        <CheckEditor
          key={editing.id}
          check={editing}
          creating={!checks.some(({ id }) => id === editing.id)}
          onClose={() => setEditing(null)}
          onSave={(check) => {
            onChange(
              checks.some(({ id }) => id === check.id)
                ? checks.map((candidate) => (candidate.id === check.id ? check : candidate))
                : [...checks, check]
            )
            setEditing(null)
          }}
        />
      )}
    </Stack>
  )
}
