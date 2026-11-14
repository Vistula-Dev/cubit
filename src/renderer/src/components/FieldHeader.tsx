import { ActionIcon, Group, Text, Tooltip } from '@mantine/core'
import { ArrowCounterClockwiseIcon, QuestionIcon } from '@phosphor-icons/react'
import type { ReactNode } from 'react'

export function FieldAction({
  label,
  children,
  disabled,
  onClick
}: {
  label: string
  children: ReactNode
  disabled?: boolean
  onClick?: () => void
}): React.JSX.Element {
  const button = (
    <ActionIcon
      aria-label={label}
      size="sm"
      variant="subtle"
      className="!bg-transparent !text-foreground-secondary hover:!bg-background-secondary hover:!text-foreground"
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </ActionIcon>
  )
  return (
    <Tooltip
      label={label}
      multiline
      maw={320}
      events={{ hover: true, focus: true, touch: true }}
      classNames={{ tooltip: '!bg-background-secondary !text-foreground' }}
    >
      {disabled ? (
        <span className="inline-flex" tabIndex={0}>
          {button}
        </span>
      ) : (
        button
      )}
    </Tooltip>
  )
}

interface FieldHeaderProps {
  label: string
  description?: string
  id?: string
  onReset?: () => void
  resetLabel?: string
  resetDisabled?: boolean
  children?: ReactNode
}

export function FieldHeader({
  label,
  description,
  id,
  onReset,
  resetDisabled,
  resetLabel,
  children
}: FieldHeaderProps): React.JSX.Element {
  return (
    <Group justify="space-between" wrap="nowrap" gap="xs">
      <Group gap={4}>
        <Text component="label" htmlFor={id} size="sm" fw={500}>
          {label}
        </Text>
        {description && (
          <FieldAction label={description}>
            <QuestionIcon size={16} aria-hidden />
          </FieldAction>
        )}
        {children}
      </Group>
      {onReset && (
        <FieldAction
          label={resetLabel ?? `Reset ${label} to default`}
          disabled={resetDisabled}
          onClick={onReset}
        >
          <ArrowCounterClockwiseIcon size={16} aria-hidden />
        </FieldAction>
      )}
    </Group>
  )
}
