import { ActionIcon, Button, Group, Progress, SimpleGrid, Stack, Text } from '@mantine/core'
import { ArrowClockwiseIcon, FileIcon, XIcon } from '@phosphor-icons/react'
import { useEffect, useRef } from 'react'
import type { ConversationAttachment } from '../../../../../shared/conversations'
import type { AttachmentQueue, QueuedAttachment } from './AttachmentQueue'
import { attachmentIssue, type AttachmentPolicy } from '../../../../../shared/attachmentPolicy'

function FileThumbnail({ file }: { file: File }): React.JSX.Element {
  const image = useRef<HTMLImageElement>(null)
  useEffect(() => {
    if (!file.type.startsWith('image/')) return
    const next = URL.createObjectURL(file)
    if (image.current) image.current.src = next
    return () => URL.revokeObjectURL(next)
  }, [file])
  return file.type.startsWith('image/') ? (
    <img alt={file.name} className="size-8 rounded object-cover" ref={image} />
  ) : (
    <FileIcon aria-hidden className="size-8 text-foreground-secondary" />
  )
}

function AttachmentStatus({
  item,
  issue
}: {
  item: QueuedAttachment
  issue: string | null
}): React.JSX.Element {
  return (
    <Stack gap={4}>
      <Text
        role={issue || item.status === 'failed' ? 'alert' : 'status'}
        size="xs"
        className="!text-foreground-secondary"
      >
        {issue
          ? issue
          : item.status === 'failed'
            ? item.error
            : item.status === 'ready'
              ? 'Ready to send'
              : `Reading file · ${item.progress}% · ${item.remainingSeconds === null ? 'Estimating time…' : `About ${Math.max(1, item.remainingSeconds)}s remaining`}`}
      </Text>
      {item.status === 'reading' && (
        <Progress
          aria-label={`Reading ${item.file.name}`}
          value={item.progress}
          classNames={{ root: '!bg-background-secondary', section: '!bg-foreground' }}
        />
      )}
    </Stack>
  )
}

function AttachmentDetails({
  item,
  issue
}: {
  item: QueuedAttachment
  issue: string | null
}): React.JSX.Element {
  return (
    <Stack className="min-w-0 flex-1" gap={2}>
      <Text size="sm" truncate title={item.file.name}>
        {item.file.name}
      </Text>
      <Text size="xs" truncate className="!text-foreground-secondary">
        {item.file.type ||
          (item.file.name.includes('.')
            ? item.file.name.split('.').at(-1)?.toUpperCase()
            : 'File')}{' '}
        ·{' '}
        {item.file.size < 1024
          ? `${item.file.size} B`
          : item.file.size < 1024 * 1024
            ? `${(item.file.size / 1024).toFixed(1)} KB`
            : `${(item.file.size / (1024 * 1024)).toFixed(1)} MB`}
      </Text>
      <AttachmentStatus item={item} issue={issue} />
    </Stack>
  )
}

function AttachmentActions({
  item,
  queue,
  disabled
}: {
  item: QueuedAttachment
  queue: AttachmentQueue
  disabled: boolean
}): React.JSX.Element {
  return (
    <>
      {item.status === 'failed' && (
        <ActionIcon
          aria-label={`Retry ${item.file.name}`}
          disabled={disabled}
          onClick={() => queue.retry(item.id)}
          className="!bg-background-secondary !text-foreground"
        >
          <ArrowClockwiseIcon />
        </ActionIcon>
      )}
      <ActionIcon
        aria-label={`Remove ${item.file.name}`}
        disabled={disabled}
        onClick={() => queue.remove(item.id)}
        className="!bg-background-secondary !text-foreground"
      >
        <XIcon />
      </ActionIcon>
    </>
  )
}

function AttachmentCard({
  item,
  policy,
  queue,
  disabled,
  onPreview
}: {
  item: QueuedAttachment
  policy: AttachmentPolicy
  queue: AttachmentQueue
  disabled: boolean
  onPreview: (attachment: ConversationAttachment) => void
}): React.JSX.Element {
  return (
    <Group
      className="min-w-0 rounded-lg border border-foreground-secondary/30 bg-background p-2"
      gap="xs"
      wrap="nowrap"
    >
      <Button
        aria-label={`Preview ${item.file.name}`}
        disabled={!item.attachment || disabled}
        onClick={() => item.attachment && onPreview(item.attachment)}
        className="!h-auto !shrink-0 !bg-transparent !p-0 !text-foreground disabled:!opacity-60"
      >
        <FileThumbnail file={item.file} />
      </Button>
      <AttachmentDetails
        item={item}
        issue={attachmentIssue(
          { name: item.file.name, mimeType: item.file.type, size: item.file.size },
          policy
        )}
      />
      <AttachmentActions item={item} queue={queue} disabled={disabled} />
    </Group>
  )
}

export function ConversationAttachments({
  items,
  policy,
  queue,
  disabled,
  onPreview
}: {
  items: QueuedAttachment[]
  policy: AttachmentPolicy
  queue: AttachmentQueue
  disabled: boolean
  onPreview: (attachment: ConversationAttachment) => void
}): React.JSX.Element | null {
  if (items.length === 0) return null
  return (
    <SimpleGrid
      data-attachment-grid
      type="container"
      cols={{
        base: 1,
        '480px': Math.min(items.length, 2),
        '720px': Math.min(items.length, 3),
        '960px': Math.min(items.length, 4)
      }}
      spacing="xs"
      mt="xs"
      className="max-h-52 overflow-y-auto"
    >
      {items.map((item) => (
        <AttachmentCard
          key={item.id}
          item={item}
          policy={policy}
          queue={queue}
          disabled={disabled}
          onPreview={onPreview}
        />
      ))}
    </SimpleGrid>
  )
}
