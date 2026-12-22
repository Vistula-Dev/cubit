import { Group, Text } from '@mantine/core'
import { ArrowCounterClockwiseIcon, QuestionIcon } from '@phosphor-icons/react'
import type { ComponentProps, ReactNode } from 'react'
import { IconButton } from './IconButton'

/** A small icon button beside a field or a heading. */
export function FieldAction({
  children,
  ...props
}: Pick<ComponentProps<typeof IconButton>, 'label' | 'disabled' | 'onClick'> & {
  children: ReactNode
}): React.JSX.Element {
  return (
    <IconButton
      {...props}
      icon={children}
      size="sm"
      className="!bg-transparent !text-foreground-secondary hover:!bg-background-secondary hover:!text-foreground"
    />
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
