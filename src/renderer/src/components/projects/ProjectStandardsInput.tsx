import { useState, type ReactNode } from 'react'
import { ActionIcon, Button, Group, Stack, Text, TextInput } from '@mantine/core'
import { PlusIcon, TrashIcon } from '@phosphor-icons/react'
import { FieldHeader } from '../FieldHeader'

function StandardFileEntry({ add }: { add: (path: string) => void }): React.JSX.Element {
  const [path, setPath] = useState('')
  return (
    <Group align="end">
      <TextInput
        spellCheck={false}
        className="flex-1"
        label="Repository-relative file"
        placeholder="docs/coding-standards.md"
        value={path}
        onChange={(event) => setPath(event.currentTarget.value)}
      />
      <Button
        className="!bg-background-secondary !text-foreground"
        leftSection={<PlusIcon aria-hidden />}
        disabled={!path.trim()}
        onClick={() => {
          add(path.trim())
          setPath('')
        }}
      >
        Add file
      </Button>
    </Group>
  )
}

export function ProjectStandardsInput({
  files,
  onChange,
  title,
  status
}: {
  files: string[]
  onChange: (files: string[]) => void
  title: string
  status: ReactNode
}): React.JSX.Element {
  return (
    <Stack gap="xs">
      <FieldHeader
        label={title}
        description="Discovered instruction and standards files. Review treats these as authoritative and respects their scope. Add or remove individual files."
      >
        {status}
      </FieldHeader>
      {files.map((path) => (
        <Group key={path} justify="space-between" wrap="nowrap">
          <Text size="sm" className="break-all">
            {path}
          </Text>
          <ActionIcon
            aria-label={`Remove ${path}`}
            className="!bg-background-secondary !text-foreground"
            onClick={() => onChange(files.filter((file) => file !== path))}
          >
            <TrashIcon aria-hidden />
          </ActionIcon>
        </Group>
      ))}
      <StandardFileEntry
        add={(path) => {
          if (!files.includes(path)) onChange([...files, path])
        }}
      />
    </Stack>
  )
}
