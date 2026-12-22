import {
  ActionIcon,
  Button,
  Checkbox,
  Group,
  Input,
  Popover,
  ScrollArea,
  Stack,
  TextInput,
  Tooltip
} from '@mantine/core'
import { CaretDownIcon, UserMinusIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type { TaskEditOptions } from '../../../../shared/integrations/taskSources/metadata'
import { inputClasses, secondaryClass } from '../../components/controlClasses'

interface AssigneePickerProps {
  members: TaskEditOptions['members']
  selected: number[]
  multiple: boolean
  accountId: number
  disabled: boolean
  onChange: (ids: number[]) => void
}

function AssigneeOption({
  id,
  name,
  selected,
  multiple,
  onChange
}: Pick<AssigneePickerProps, 'selected' | 'multiple' | 'onChange'> & {
  id: number
  name: string
}): React.JSX.Element {
  return (
    <Checkbox
      label={name}
      checked={selected.includes(id)}
      onChange={() =>
        onChange(
          selected.includes(id)
            ? selected.filter((value) => value !== id)
            : multiple
              ? [...selected, id]
              : [id]
        )
      }
      classNames={{
        input: 'checked:!bg-foreground checked:!border-foreground',
        icon: '!text-background',
        label: '!text-foreground'
      }}
    />
  )
}

function AssigneeChoices(props: AssigneePickerProps): React.JSX.Element {
  const [search, setSearch] = useState('')
  const matches = props.members.filter(({ name }) =>
    name.toLocaleLowerCase().includes(search.toLocaleLowerCase())
  )
  return (
    <Stack gap="sm">
      <TextInput
        autoFocus
        label="Search assignees"
        value={search}
        onChange={(event) => setSearch(event.currentTarget.value)}
        classNames={inputClasses}
      />
      <ScrollArea.Autosize mah={240}>
        <Stack gap="xs">
          {matches.map((member) => (
            <AssigneeOption key={member.id} {...props} {...member} />
          ))}
        </Stack>
      </ScrollArea.Autosize>
    </Stack>
  )
}

function AssigneeActions({
  accountId,
  members,
  selected,
  multiple,
  onChange
}: AssigneePickerProps): React.JSX.Element {
  return (
    <Group justify="space-between">
      <Button
        className={secondaryClass}
        disabled={!members.some(({ id }) => id === accountId) || selected.includes(accountId)}
        onClick={() => onChange(multiple ? [...selected, accountId] : [accountId])}
      >
        Assign me
      </Button>
      <Tooltip
        label="Clear assignees"
        classNames={{ tooltip: '!bg-background-secondary !text-foreground' }}
      >
        <ActionIcon
          aria-label="Clear assignees"
          className={secondaryClass}
          disabled={!selected.length}
          onClick={() => onChange([])}
        >
          <UserMinusIcon size={18} />
        </ActionIcon>
      </Tooltip>
    </Group>
  )
}

function AssigneeTarget({
  opened,
  setOpened,
  ...props
}: AssigneePickerProps & {
  opened: boolean
  setOpened: (value: boolean) => void
}): React.JSX.Element {
  return (
    <Popover.Target>
      <Input
        component="button"
        type="button"
        aria-label="ClickUp assignees"
        className="min-w-0 flex-1"
        classNames={{ input: `${inputClasses.input} !text-left !font-normal truncate` }}
        rightSection={<CaretDownIcon aria-hidden size={14} className="text-foreground-secondary" />}
        rightSectionPointerEvents="none"
        disabled={props.disabled}
        onClick={() => {
          if (opened) {
            setOpened(false)
          } else setOpened(true)
        }}
      >
        {props.selected
          .map((id) => props.members.find((member) => member.id === id)?.name ?? String(id))
          .join(', ') || 'Unassigned'}
      </Input>
    </Popover.Target>
  )
}

export function AssigneePicker(props: AssigneePickerProps): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  return (
    <Popover
      opened={opened && !props.disabled}
      onChange={setOpened}
      onClose={() => {
        setOpened(false)
      }}
      withinPortal={false}
      position="bottom-start"
      width={300}
      classNames={{ dropdown: '!bg-background !text-foreground !border-foreground-secondary/30' }}
    >
      <AssigneeTarget {...props} opened={opened} setOpened={setOpened} />
      <Popover.Dropdown>
        <Stack gap="sm">
          <AssigneeChoices {...props} />
          <AssigneeActions {...props} />
        </Stack>
      </Popover.Dropdown>
    </Popover>
  )
}
