import { Group, Stack, Text } from '@mantine/core'
import { ArrowClockwiseIcon, XIcon } from '@phosphor-icons/react'
import { useSyncExternalStore } from 'react'
import { IconButton } from '../IconButton'
import type { UnkeptPart, UnkeptParts } from './tabContext'

function UnkeptPartRow({
  part,
  disabled
}: {
  part: UnkeptPart
  disabled: boolean
}): React.JSX.Element {
  return (
    <Group
      gap="xs"
      wrap="nowrap"
      className="rounded border border-foreground-secondary/30 bg-background px-3 py-2"
    >
      <Text size="sm" className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        {part.issue}
      </Text>
      {part.retry && (
        <IconButton
          label={`Retry ${part.name}`}
          icon={<ArrowClockwiseIcon aria-hidden size={16} />}
          disabled={disabled}
          onClick={part.retry}
        />
      )}
      <IconButton
        label={`Remove ${part.name}`}
        icon={<XIcon aria-hidden size={16} />}
        disabled={disabled}
        onClick={part.remove}
      />
    </Group>
  )
}

/** Names each part of a draft that cannot be kept yet, and follows it until it can. */
export function UnkeptPartList({
  parts,
  disabled
}: {
  parts: UnkeptParts
  disabled: boolean
}): React.JSX.Element | null {
  const list = useSyncExternalStore(parts.subscribe, parts.getSnapshot)
  if (!list.length) return null
  return (
    <Stack gap="xs" mt="xs" aria-live="polite">
      {list.map((part) => (
        <UnkeptPartRow key={part.id} part={part} disabled={disabled} />
      ))}
    </Stack>
  )
}
