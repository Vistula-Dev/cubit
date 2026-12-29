import { Group, Select, Text, Tooltip } from '@mantine/core'
import {
  LockSimpleIcon,
  LockSimpleOpenIcon,
  QuestionIcon,
  ShieldCheckIcon,
  WarningIcon
} from '@phosphor-icons/react'
import type { ConversationPermission } from '../../../../../shared/conversations'
import {
  conversationSelectAppearance,
  conversationSelectWidth
} from '../../modelTargets/conversationSelectAppearance'

const permissions = {
  restricted: { label: 'Restricted', icon: LockSimpleIcon },
  alwaysAsk: { label: 'Always ask', icon: QuestionIcon },
  allowSafe: { label: 'Allow safe', icon: ShieldCheckIcon },
  allowAll: { label: 'Allow all', icon: LockSimpleOpenIcon }
} satisfies Record<ConversationPermission, unknown>

const permissionLevels = Object.keys(permissions) as ConversationPermission[]

export function ReadOnlyLabel({ tooltip }: { tooltip?: string }): React.JSX.Element {
  const label = (
    <Group
      gap={4}
      tabIndex={tooltip ? 0 : undefined}
      className={
        tooltip
          ? 'cursor-help rounded-sm focus-visible:ring-2 focus-visible:ring-foreground-secondary/50 focus-visible:outline-none'
          : undefined
      }
    >
      <LockSimpleIcon aria-hidden size={14} />
      <Text size="xs">Read-only</Text>
    </Group>
  )
  if (!tooltip) return label
  return (
    <Tooltip label={tooltip} multiline maw={320} events={{ hover: true, focus: true, touch: true }}>
      {label}
    </Tooltip>
  )
}

function CommandPolicyWarning(): React.JSX.Element {
  return (
    <Tooltip label="This runtime may execute commands without an approval request; this command policy is best effort.">
      <span
        aria-label="Command policy warning"
        className="flex size-5 cursor-help items-center justify-center text-kanban-planning"
        role="img"
        tabIndex={0}
      >
        <WarningIcon aria-hidden size={18} weight="fill" />
      </span>
    </Tooltip>
  )
}

export function PermissionSelect({
  permission,
  allowRestricted,
  disabled,
  onChange
}: {
  permission: ConversationPermission
  allowRestricted: boolean
  disabled: boolean
  onChange: (permission: ConversationPermission) => void
}): React.JSX.Element {
  const { label, icon: PermissionIcon } = permissions[permission]
  return (
    <Group gap={2} wrap="nowrap">
      <Select
        {...conversationSelectAppearance}
        aria-label="Permission level"
        data={permissionLevels
          .filter((value) => allowRestricted || value !== 'restricted')
          .map((value) => ({ value, label: permissions[value].label }))}
        disabled={disabled}
        leftSection={<PermissionIcon size={16} />}
        onChange={(value) => value && onChange(value)}
        renderOption={({ option }) => {
          const { icon: Icon } = permissions[option.value as ConversationPermission]
          return (
            <Group gap="xs">
              <Icon size={16} />
              {option.label}
            </Group>
          )
        }}
        style={{ width: conversationSelectWidth(label, 4.5) }}
        value={permission}
      />
      {permission !== 'allowAll' && <CommandPolicyWarning />}
    </Group>
  )
}
