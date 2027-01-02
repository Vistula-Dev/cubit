import { useState } from 'react'
import { ActionIcon, Group, Stack, Text, Tooltip } from '@mantine/core'
import { XIcon } from '@phosphor-icons/react'
import type { ContextChip } from '../../../../../shared/contextChips'
import { secondaryClass } from '../../controlClasses'
import { ContextChipIcon, ContextChipModal } from '../../richTextEditor/ContextChip'
import type { ChangeRequestController } from './ChangeRequestController'

/** The end of a log says what failed. */
function showEnd(element: HTMLElement | null): void {
  if (element) element.scrollTop = element.scrollHeight
}

function QuotedContent({
  chip,
  disabled,
  onUpdate,
  onRemove
}: {
  chip: ContextChip
  disabled: boolean
  onUpdate: (chip: ContextChip) => void
  onRemove: () => void
}): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  return (
    <li className="rounded border border-foreground-secondary/30 bg-background-secondary p-2">
      <Group gap="xs" wrap="nowrap" justify="space-between">
        <button
          type="button"
          disabled={disabled}
          className="inline-flex min-w-0 cursor-pointer items-center gap-1 text-sm text-foreground hover:underline"
          onClick={() => setOpened(true)}
        >
          <ContextChipIcon kind={chip.kind} />
          <span className="truncate">{chip.label}</span>
        </button>
        <Tooltip label="Remove">
          <ActionIcon
            size="sm"
            aria-label={`Remove ${chip.label}`}
            className={secondaryClass}
            disabled={disabled}
            onClick={onRemove}
          >
            <XIcon size={14} />
          </ActionIcon>
        </Tooltip>
      </Group>
      <pre
        ref={showEnd}
        tabIndex={0}
        aria-label={chip.label}
        className="mt-2 max-h-36 overflow-y-auto whitespace-pre-wrap break-words rounded border border-foreground-secondary/20 bg-background p-2 text-xs text-foreground"
      >
        {chip.parts.map(({ text }) => text).join('\n\n')}
      </pre>
      <ContextChipModal
        chip={chip}
        opened={opened}
        onClose={() => setOpened(false)}
        onUpdate={onUpdate}
      />
    </li>
  )
}

/** Lists the content that a change request quotes. */
export function ChangeRequestContext({
  controller,
  context,
  disabled
}: {
  controller: ChangeRequestController
  context: readonly ContextChip[]
  disabled: boolean
}): React.JSX.Element | null {
  if (!context.length) return null
  return (
    <Stack gap={4}>
      <Text size="sm" fw={500} className="!text-foreground">
        Attached as a quote
      </Text>
      <ul aria-label="Attached as a quote" className="flex flex-col gap-2">
        {context.map((chip) => (
          <QuotedContent
            key={chip.id}
            chip={chip}
            disabled={disabled}
            onUpdate={controller.updateContext}
            onRemove={() => void controller.removeContext(chip.id)}
          />
        ))}
      </ul>
    </Stack>
  )
}
