import { Anchor, Group } from '@mantine/core'
import { PaperclipIcon } from '@phosphor-icons/react'
import { useState, type Ref } from 'react'
import type { ContextChip as ContextChipData } from '../../../../shared/contextChips'
import { AssistantMarkdown } from '../AssistantMarkdown'
import {
  ContextChipIcon,
  ContextChipModal,
  ContextChipSourceLink
} from '../richTextEditor/ContextChip'
import { hasContextSourceLink } from './contextSourceNavigation'
import type { IdeaMessage } from '../ideas/discussions/ideaMessageContext'
import { IdeaMessageText } from '../ideas/discussions/IdeaMessageText'
import { MessageActions } from './MessageActions'

function SentContextChip({ chip }: { chip: ContextChipData }): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  const navigable = hasContextSourceLink(chip)
  return (
    <span
      data-sent-context-chip={chip.id}
      className="inline-flex max-w-full items-center gap-1 rounded border border-foreground-secondary/30 bg-background-secondary px-2 py-0.5 text-xs text-foreground"
    >
      <button
        type="button"
        title={chip.source.title}
        className="inline-flex min-w-0 cursor-pointer items-center gap-1 bg-transparent p-0 text-xs text-foreground hover:underline"
        onClick={() => setOpened(true)}
      >
        <ContextChipIcon kind={chip.kind} />
        <span className="truncate">{chip.label}</span>
      </button>
      {navigable && <ContextChipSourceLink chip={chip} compact />}
      <ContextChipModal chip={chip} opened={opened} onClose={() => setOpened(false)} />
    </span>
  )
}

function SentAttachments({
  names,
  onOpen
}: {
  names: string[]
  onOpen?: (index: number, name: string) => void
}): React.JSX.Element | null {
  if (!names.length) return null
  return (
    <Group gap="xs" justify="flex-end" mt="xs">
      {names.map((name, index) => (
        <Anchor
          key={`${index}-${name}`}
          className="!max-w-full !text-foreground-secondary hover:!text-foreground"
          component="button"
          disabled={!onOpen}
          onClick={() => onOpen?.(index, name)}
          size="xs"
        >
          <span className="inline-flex items-center gap-1 break-all text-left">
            <PaperclipIcon className="shrink-0" size={14} />
            {name}
          </span>
        </Anchor>
      ))}
    </Group>
  )
}

function InjectedPrompt({ content }: { content: string }): React.JSX.Element {
  return (
    <details>
      <summary className="cursor-pointer text-sm text-foreground-secondary">
        Show injected prompt
      </summary>
      <AssistantMarkdown className="chat-content" content={content} />
    </details>
  )
}

/** A message sent to the agent, with the context and files that went with it. */
export function UserMessage({
  content,
  context = [],
  attachmentNames = [],
  time,
  injected = false,
  bubble,
  ideaMessage,
  onOpenAttachment
}: {
  content: string
  context?: ContextChipData[]
  attachmentNames?: string[]
  /** Shown on hover. Missing when the time already stands next to the message. */
  time?: string
  /** Cubit wrote the message, not the user. */
  injected?: boolean
  bubble?: Ref<HTMLDivElement>
  ideaMessage?: IdeaMessage
  /** Missing until the attachments are saved. */
  onOpenAttachment?: (index: number, name: string) => void
}): React.JSX.Element {
  return (
    <div className="group ml-auto max-w-[85%]">
      <div ref={bubble} className="rounded-xl surface-secondary px-4 py-3 text-left">
        {injected ? (
          <InjectedPrompt content={content} />
        ) : (
          <IdeaMessageText message={ideaMessage} label="Your message">
            <AssistantMarkdown className="chat-content" content={content} />
          </IdeaMessageText>
        )}
      </div>
      {context.length > 0 && (
        <Group gap="xs" justify="flex-end" mt="xs">
          {context.map((chip) => (
            <SentContextChip key={chip.id} chip={chip} />
          ))}
        </Group>
      )}
      <SentAttachments names={attachmentNames} onOpen={onOpenAttachment} />
      {!injected && (
        <MessageActions
          align="flex-end"
          content={content}
          label="user"
          ideaMessage={ideaMessage}
          time={time}
        />
      )}
    </div>
  )
}
