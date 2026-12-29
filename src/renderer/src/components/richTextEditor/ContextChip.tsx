import { Anchor, Button, Group, Modal, Stack, Text, Textarea } from '@mantine/core'
import {
  ArrowSquareOutIcon,
  CodeIcon,
  GlobeIcon,
  ListBulletsIcon,
  QuotesIcon,
  TerminalWindowIcon
} from '@phosphor-icons/react'
import { Node, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import { useEffect, useRef, useState } from 'react'
import {
  contextChipIssue,
  contextChipSchema,
  formatContextChipLineRange,
  type ContextChip as ContextChipData,
  type ContextChipKind,
  type ContextChipPart
} from '../../../../shared/contextChips'
import {
  hasContextSourceLink,
  useOpenContextSource
} from '../conversations/contextSourceNavigation'
import { inputClasses } from '../controlClasses'

export const openContextChipEvent = 'cubit:open-context-chip'
export const insertContextChipEvent = 'cubit:insert-context-chip'

export function ContextChipIcon({ kind }: { kind: ContextChipKind }): React.JSX.Element {
  switch (kind) {
    case 'terminal':
      return <TerminalWindowIcon aria-hidden size={14} className="shrink-0" />
    case 'webPage':
      return <GlobeIcon aria-hidden size={14} className="shrink-0" />
    case 'codeComment':
      return <CodeIcon aria-hidden size={14} className="shrink-0" />
    case 'planComment':
      return <ListBulletsIcon aria-hidden size={14} className="shrink-0" />
    case 'quote':
      return <QuotesIcon aria-hidden size={14} className="shrink-0" />
  }
}

export function ContextChipSourceLink({
  chip,
  onNavigate,
  compact = false
}: {
  chip: ContextChipData
  onNavigate?: () => void
  compact?: boolean
}): React.JSX.Element {
  const openSource = useOpenContextSource()
  const label = compact ? `Open ${chip.source.title}` : chip.source.title
  const icon = <ArrowSquareOutIcon aria-hidden size={14} className="shrink-0" />
  if (chip.source.url) {
    return (
      <Anchor
        href={chip.source.url}
        rel="noreferrer"
        target="_blank"
        size={compact ? 'xs' : 'sm'}
        aria-label={compact ? label : undefined}
        title={chip.source.title}
        className="inline-flex items-center gap-1 !text-foreground underline"
        onClick={onNavigate}
      >
        {!compact && <span className="break-all">{chip.source.title}</span>}
        {icon}
      </Anchor>
    )
  }
  if (hasContextSourceLink(chip) && openSource) {
    return (
      <Anchor
        component="button"
        type="button"
        size={compact ? 'xs' : 'sm'}
        aria-label={compact ? label : undefined}
        title={chip.source.title}
        className="inline-flex items-center gap-1 !text-foreground underline"
        onClick={() => {
          openSource(chip)
          onNavigate?.()
        }}
      >
        {!compact && <span className="break-all text-left">{chip.source.title}</span>}
        {icon}
      </Anchor>
    )
  }
  return (
    <Text size="sm" className="!text-foreground-secondary">
      {chip.source.title}
    </Text>
  )
}

function ContextChipPartComment({
  comment,
  label,
  editable,
  error,
  onChange
}: {
  comment: string
  label: string
  editable: boolean
  error: string | null
  onChange: (value: string) => void
}): React.JSX.Element | null {
  if (editable) {
    return (
      <Textarea
        autosize
        minRows={2}
        maxRows={5}
        label={label}
        placeholder="Add a comment..."
        value={comment}
        error={error}
        classNames={inputClasses}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    )
  }
  if (!comment.trim()) return null
  return (
    <Stack gap={2}>
      <Text size="xs" fw={600} className="!text-foreground-secondary">
        Comment
      </Text>
      <Text size="sm" className="whitespace-pre-wrap">
        {comment}
      </Text>
    </Stack>
  )
}

function ContextChipPartView({
  part,
  index,
  total,
  editable,
  error,
  onCommentChange
}: {
  part: ContextChipPart
  index: number
  total: number
  editable: boolean
  error: string | null
  onCommentChange: (value: string) => void
}): React.JSX.Element {
  const lineRange = formatContextChipLineRange(part)
  const location = [part.path, lineRange].filter(Boolean).join(' · ')
  const commentLabel = total > 1 ? `Comment (${location || `part ${index + 1}`})` : 'Comment'
  return (
    <Stack gap="xs">
      {location && (
        <Text size="xs" fw={600} className="!text-foreground-secondary">
          {location}
        </Text>
      )}
      <pre className="m-0 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md border border-foreground-secondary/20 bg-background p-3 text-xs text-foreground select-text">
        {part.text}
      </pre>
      <ContextChipPartComment
        comment={part.comment ?? ''}
        label={commentLabel}
        editable={editable}
        error={error}
        onChange={onCommentChange}
      />
    </Stack>
  )
}

function ContextChipModalBody({
  chip,
  commentError,
  onClose,
  onUpdate,
  onRemove
}: {
  chip: ContextChipData
  commentError: string | null
  onClose: () => void
  onUpdate?: (partIndex: number, value: string) => void
  onRemove?: () => void
}): React.JSX.Element {
  return (
    <Stack gap="md">
      <Group gap="xs" align="center" wrap="wrap">
        <Text size="xs" fw={600} className="!text-foreground-secondary">
          Source
        </Text>
        <ContextChipSourceLink chip={chip} onNavigate={onClose} />
      </Group>
      {chip.parts.map((part, index) => (
        <ContextChipPartView
          key={`${chip.id}-${index}`}
          part={part}
          index={index}
          total={chip.parts.length}
          editable={Boolean(onUpdate)}
          error={commentError}
          onCommentChange={(value) => onUpdate?.(index, value)}
        />
      ))}
      {onRemove && (
        <Group justify="flex-end">
          <Button
            type="button"
            className="!bg-danger !text-foreground"
            onClick={() => {
              onRemove()
              onClose()
            }}
          >
            Remove
          </Button>
        </Group>
      )}
    </Stack>
  )
}

export function ContextChipModal({
  chip,
  opened,
  onClose,
  onUpdate,
  onRemove
}: {
  chip: ContextChipData
  opened: boolean
  onClose: () => void
  onUpdate?: (chip: ContextChipData) => void
  onRemove?: () => void
}): React.JSX.Element {
  const [commentError, setCommentError] = useState<string | null>(null)
  const updateComment = (partIndex: number, value: string): void => {
    if (!onUpdate) return
    const nextChip: ContextChipData = {
      ...chip,
      parts: chip.parts.map((part, index) =>
        index === partIndex ? { ...part, comment: value || undefined } : part
      )
    }
    const issue = contextChipIssue(nextChip)
    if (issue) {
      setCommentError(issue)
      return
    }
    setCommentError(null)
    onUpdate(nextChip)
  }
  const close = (): void => {
    setCommentError(null)
    onClose()
  }
  return (
    <Modal
      opened={opened}
      onClose={close}
      size="lg"
      title={
        <Group gap="xs" wrap="nowrap">
          <ContextChipIcon kind={chip.kind} />
          <Text fw={600} size="sm">
            {chip.label}
          </Text>
        </Group>
      }
      classNames={{
        content:
          '!border !border-foreground-secondary/30 !bg-background-secondary !text-foreground',
        header: '!bg-background-secondary !text-foreground',
        close: '!text-foreground hover:!bg-background'
      }}
    >
      <ContextChipModalBody
        chip={chip}
        commentError={commentError}
        onClose={close}
        onUpdate={onUpdate ? updateComment : undefined}
        onRemove={onRemove}
      />
    </Modal>
  )
}

function ContextChipNodeView({
  node,
  selected,
  updateAttributes,
  deleteNode
}: NodeViewProps): React.JSX.Element | null {
  const [opened, setOpened] = useState(false)
  const wrapper = useRef<HTMLSpanElement>(null)
  const chip = node.attrs.chip as ContextChipData | null
  useEffect(() => {
    const element = wrapper.current
    if (!element) return
    const open = (): void => setOpened(true)
    element.addEventListener(openContextChipEvent, open)
    return () => element.removeEventListener(openContextChipEvent, open)
  }, [])
  if (!chip) return null
  return (
    <NodeViewWrapper
      as="span"
      ref={wrapper}
      contentEditable={false}
      data-context-chip-node={chip.id}
      className="mx-0.5 inline-block align-baseline"
    >
      <button
        type="button"
        title={chip.source.title}
        className={`inline-flex max-w-full cursor-pointer items-center gap-1 rounded border border-foreground-secondary/40 bg-background px-1.5 py-0.5 text-sm text-foreground hover:bg-foreground/10 focus-visible:outline focus-visible:outline-1 focus-visible:outline-foreground ${selected ? 'ring-1 ring-foreground' : ''}`}
        onClick={(event) => {
          event.preventDefault()
          event.stopPropagation()
          setOpened(true)
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          event.stopPropagation()
          setOpened(true)
        }}
      >
        <ContextChipIcon kind={chip.kind} />
        <span className="truncate">{chip.label}</span>
      </button>
      <ContextChipModal
        chip={chip}
        opened={opened}
        onClose={() => setOpened(false)}
        onUpdate={(nextChip) => updateAttributes({ chip: nextChip })}
        onRemove={deleteNode}
      />
    </NodeViewWrapper>
  )
}

function parseChipAttribute(element: HTMLElement): { chip: ContextChipData } | false {
  const raw = element.getAttribute('data-context-chip')
  if (!raw) return false
  try {
    const parsed = contextChipSchema.safeParse(JSON.parse(raw))
    return parsed.success ? { chip: parsed.data } : false
  } catch {
    return false
  }
}

export const ContextChip = Node.create({
  name: 'contextChip',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({
    chip: { default: null }
  }),
  parseHTML: () => [
    {
      tag: 'span[data-context-chip]',
      getAttrs: (element) => (element instanceof HTMLElement ? parseChipAttribute(element) : false)
    }
  ],
  renderHTML: ({ node }) => {
    const chip = node.attrs.chip as ContextChipData | null
    if (!chip) return ['span', { 'data-context-chip': '' }, '']
    return [
      'span',
      {
        'data-context-chip': JSON.stringify(chip),
        'data-context-chip-id': chip.id,
        'data-context-chip-kind': chip.kind,
        'data-context-chip-label': chip.label
      },
      `[${chip.label}]`
    ]
  },
  renderText: ({ node }) => {
    const chip = node.attrs.chip as ContextChipData | null
    return chip ? `[${chip.label}]` : ''
  },
  addNodeView: () => ReactNodeViewRenderer(ContextChipNodeView)
})
