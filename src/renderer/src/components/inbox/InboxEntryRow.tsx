import { Group, Stack, Text, UnstyledButton } from '@mantine/core'
import { ClockIcon } from '@phosphor-icons/react'
import type { AttentionEntry } from '../../../../shared/attention'
import { ConversationStateIcon } from '../sidebar/SidebarConversationFilter'
import { formatWaitingTime, inboxEntryState } from './inboxEntry'

export interface InboxEntryRowProps {
  entry: AttentionEntry
  projectName?: string | null
  subjectName?: string | null
  now?: number
  onOpen: (entry: AttentionEntry) => void
}

function EntryStatusIcon({ entry }: { entry: AttentionEntry }): React.JSX.Element {
  const state = inboxEntryState(entry)
  return (
    <span className="mt-0.5 flex size-3.5 shrink-0 items-center justify-center">
      {state ? (
        <ConversationStateIcon kind={state} size={state === 'unread' ? 12 : 14} />
      ) : (
        <ClockIcon aria-hidden className="text-foreground-secondary" size={14} />
      )}
    </span>
  )
}

function EntryMetaLine({
  projectName,
  subject,
  since,
  waiting
}: {
  projectName?: string | null
  subject: string
  since: string
  waiting: string
}): React.JSX.Element {
  return (
    <Group gap={6} justify="space-between" wrap="nowrap">
      <Text className="min-w-0 truncate text-foreground-secondary" size="xs">
        {projectName ? (
          <>
            <span className="font-medium text-foreground">{projectName}</span>{' '}
            <span aria-hidden>·</span>{' '}
          </>
        ) : null}
        <span>{subject}</span>
      </Text>
      <time
        className="shrink-0 text-xs text-foreground-secondary"
        dateTime={since}
        title={new Date(since).toLocaleString()}
      >
        {waiting}
      </time>
    </Group>
  )
}

/** One attention item row, shared between the bell popover and the full Inbox view. */
export function InboxEntryRow({
  entry,
  projectName,
  subjectName,
  now,
  onOpen
}: InboxEntryRowProps): React.JSX.Element {
  const subject = subjectName?.trim() || entry.title
  const waiting = formatWaitingTime(entry.since, now)
  return (
    <UnstyledButton
      className="block w-full rounded-sm border border-transparent px-2 py-1.5 text-left hover:border-foreground-secondary/20 hover:bg-background focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground"
      onClick={() => onOpen(entry)}
      type="button"
    >
      <Group align="flex-start" gap="xs" wrap="nowrap">
        <EntryStatusIcon entry={entry} />
        <Stack className="min-w-0 flex-1" gap={2}>
          <EntryMetaLine
            projectName={projectName}
            since={entry.since}
            subject={subject}
            waiting={waiting}
          />
          <Text className="line-clamp-2 text-foreground" size="xs">
            {entry.reason}
          </Text>
          {entry.note && (
            <Text className="text-foreground-secondary" size="xs">
              {entry.note}
            </Text>
          )}
        </Stack>
      </Group>
    </UnstyledButton>
  )
}
