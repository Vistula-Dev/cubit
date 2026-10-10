import { ActionIcon, Button, Group, Progress, Stack, Text } from '@mantine/core'
import { ArrowClockwiseIcon, FileIcon, UploadSimpleIcon, XIcon } from '@phosphor-icons/react'
import { useEffect, useRef } from 'react'
import type { ConversationAttachment } from '../../../shared/conversations'
import type { AttachmentQueue, QueuedAttachment } from './AttachmentQueue'

function FileThumbnail({ file }: { file: File }): React.JSX.Element {
  const image = useRef<HTMLImageElement>(null)
  useEffect(() => {
    if (!file.type.startsWith('image/')) return
    const next = URL.createObjectURL(file)
    if (image.current) image.current.src = next
    return () => URL.revokeObjectURL(next)
  }, [file])
  return file.type.startsWith('image/') ? (
    <img alt={file.name} className="size-12 rounded object-cover" ref={image} />
  ) : (
    <FileIcon aria-hidden className="size-12 text-foreground-secondary" />
  )
}

function AttachmentStatus({ item }: { item: QueuedAttachment }): React.JSX.Element {
  return (
    <Stack gap={4}>
      <Text
        role={item.status === 'failed' ? 'alert' : 'status'}
        size="xs"
        className="!text-foreground-secondary"
      >
        {item.status === 'failed'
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

function AttachmentDetails({ item }: { item: QueuedAttachment }): React.JSX.Element {
  return (
    <Stack className="min-w-0 flex-1" gap={2}>
      <Text size="sm" truncate title={item.file.name}>
        {item.file.name}
      </Text>
      <Text size="xs" className="!text-foreground-secondary">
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
      <AttachmentStatus item={item} />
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
        <Button
          size="xs"
          leftSection={<ArrowClockwiseIcon />}
          aria-label={`Retry ${item.file.name}`}
          disabled={disabled}
          onClick={() => queue.retry(item.id)}
          className="!bg-background-secondary !text-foreground"
        >
          Retry
        </Button>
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
  queue,
  disabled,
  onPreview
}: {
  item: QueuedAttachment
  queue: AttachmentQueue
  disabled: boolean
  onPreview: (attachment: ConversationAttachment) => void
}): React.JSX.Element {
  return (
    <Group
      className="rounded-lg border border-foreground-secondary/30 bg-background p-2"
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
      <AttachmentDetails item={item} />
      <AttachmentActions item={item} queue={queue} disabled={disabled} />
    </Group>
  )
}

export function ConversationAttachments({
  items,
  queue,
  disabled,
  dragging,
  onBrowse,
  onPreview
}: {
  items: QueuedAttachment[]
  queue: AttachmentQueue
  disabled: boolean
  dragging: boolean
  onBrowse: () => void
  onPreview: (attachment: ConversationAttachment) => void
}): React.JSX.Element | null {
  if (!dragging && items.length === 0) return null
  return (
    <Stack gap="xs" mt="xs">
      {dragging && (
        <Button
          variant="outline"
          disabled={disabled}
          onClick={onBrowse}
          leftSection={<UploadSimpleIcon />}
          className="!h-auto !min-h-12 !whitespace-normal !border-dashed !border-foreground !bg-background !py-2 !text-foreground"
        >
          Drop files to attach them · 10 files / 10 MB total
        </Button>
      )}
      {items.length > 0 && (
        <Text size="xs" className="!text-foreground-secondary">
          {items.length} files · {items.filter(({ status }) => status === 'ready').length} ready ·
          Sent with your message
        </Text>
      )}
      <Stack gap="xs" className="max-h-52 overflow-y-auto">
        {items.map((item) => (
          <AttachmentCard
            key={item.id}
            item={item}
            queue={queue}
            disabled={disabled}
            onPreview={onPreview}
          />
        ))}
      </Stack>
    </Stack>
  )
}
