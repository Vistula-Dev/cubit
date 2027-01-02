import { Group, Stack, Text, Title } from '@mantine/core'
import { XIcon } from '@phosphor-icons/react'
import type { AwaitingText } from '../../../../shared/ideas/specificationOutline'
import { IconButton } from '../IconButton'
import { SourceLinks } from './IdeaSources'
import type { IdeaSourceProps } from './ideaViewProps'

function AwaitingItem({
  item,
  disabled,
  onRemove,
  ...links
}: IdeaSourceProps & {
  item: AwaitingText
  disabled: boolean
  onRemove: () => void
}): React.JSX.Element {
  return (
    <Group
      component="li"
      justify="space-between"
      align="start"
      wrap="nowrap"
      className="rounded border border-foreground-secondary/20 p-2"
    >
      <Stack gap={4} className="min-w-0">
        <Text size="sm" className="whitespace-pre-wrap break-words">
          {item.text}
        </Text>
        {item.sources.length > 0 ? (
          <SourceLinks {...links} sources={item.sources} />
        ) : (
          <Text size="xs" className="!text-foreground-secondary">
            From the objective
          </Text>
        )}
      </Stack>
      <IconButton
        label="Remove from draft"
        icon={<XIcon aria-hidden size={16} />}
        disabled={disabled}
        onClick={onRemove}
      />
    </Group>
  )
}

/** The texts of a draft that fit no section. They are never requirements. */
export function AwaitingOrganization({
  items,
  failed,
  onChange,
  ...props
}: IdeaSourceProps & {
  items: AwaitingText[]
  /** Whether the last change was not saved. */
  failed: boolean
  disabled: boolean
  onChange: (items: AwaitingText[]) => void
}): React.JSX.Element | null {
  if (!items.length) return null
  return (
    <Stack component="section" gap="xs" mt="lg" aria-label="Awaiting organization">
      <Title order={3} size="h5">
        Awaiting organization
      </Title>
      <Text size="sm" className="!text-foreground-secondary">
        Copy what you need into the Structured view. Revisions leave this text out.
      </Text>
      {failed && (
        <Text size="sm" role="alert">
          This text could not be saved and may be lost when you close the Idea.
        </Text>
      )}
      <Stack component="ul" gap="xs" className="m-0 list-none p-0">
        {items.map((item, index) => (
          <AwaitingItem
            key={`${index}:${item.text}`}
            {...props}
            item={item}
            onRemove={() => onChange(items.filter((other) => other !== item))}
          />
        ))}
      </Stack>
    </Stack>
  )
}
