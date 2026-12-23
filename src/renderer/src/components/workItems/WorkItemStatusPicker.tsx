import { Badge, Menu, UnstyledButton } from '@mantine/core'
import { CaretDownIcon } from '@phosphor-icons/react'
import { getKanbanColumn } from '../../models/kanban'
import type { CreateWorkItemRequest } from '../../../../shared/projects'
import { workItemLifecycleStates } from '../../../../shared/workItems/workItemLifecycle'

type StartingStatus = CreateWorkItemRequest['lifecycleState']

interface WorkItemStatusPickerProps {
  disabled: boolean
  onChange: (status: StartingStatus) => void
  value: StartingStatus
}

function statusLabel(status: StartingStatus): string {
  return status.charAt(0).toUpperCase() + status.slice(1)
}

function StatusBadge({ status }: { status: StartingStatus }): React.JSX.Element {
  return (
    <Badge className="!text-foreground" style={{ backgroundColor: getKanbanColumn(status).color }}>
      {statusLabel(status)}
    </Badge>
  )
}

export function WorkItemStatusPicker({
  disabled,
  onChange,
  value
}: WorkItemStatusPickerProps): React.JSX.Element {
  return (
    <Menu position="bottom-start">
      <Menu.Target>
        <UnstyledButton
          disabled={disabled}
          aria-label="Starting status"
          className="self-start flex items-center gap-1 !text-foreground"
          title={disabled ? 'Assisted work items start in Draft' : undefined}
        >
          <StatusBadge status={value} />
          {!disabled && <CaretDownIcon size={14} />}
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown className="!border-foreground-secondary !bg-background">
        {workItemLifecycleStates.map((status) => (
          <Menu.Item
            key={status}
            onClick={() => onChange(status)}
            className="!text-foreground hover:!bg-background-secondary"
          >
            <StatusBadge status={status} />
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  )
}
