import { Button, Group, Stack, Text } from '@mantine/core'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { AttentionEntry } from '../../../../shared/attention'
import { ideaStore, projectStore, workItemStore } from '../workbench/entityStores'
import { inboxEntrySubject, inboxPopoverSlice } from './inboxEntry'
import { InboxEntryRow } from './InboxEntryRow'

export interface InboxPopoverProps {
  entries: AttentionEntry[]
  incomplete: boolean
  opened: boolean
  titleId?: string
  onOpenEntry: (entry: AttentionEntry) => void
  onOpenInbox: () => void
  onOpenBriefing: () => void
}

function useLiveTimestamp(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [active])
  return now
}

function useInboxEntityNames(): {
  projects: Map<string, string>
  workItems: Map<string, string>
  ideas: Map<string, string>
} {
  const projects = useSyncExternalStore(
    projectStore.subscribe,
    projectStore.getSnapshot,
    projectStore.getSnapshot
  )
  const workItems = useSyncExternalStore(
    workItemStore.subscribe,
    workItemStore.getSnapshot,
    workItemStore.getSnapshot
  )
  const ideas = useSyncExternalStore(
    ideaStore.subscribe,
    ideaStore.getSnapshot,
    ideaStore.getSnapshot
  )
  return useMemo(
    () => ({
      projects: new Map(projects.map(({ id, name }) => [id, name])),
      workItems: new Map(workItems.map(({ id, name }) => [id, name])),
      ideas: new Map(ideas.map(({ id, title }) => [id, title]))
    }),
    [projects, workItems, ideas]
  )
}

function InboxEntryList({
  entries,
  opened,
  onOpenEntry
}: {
  entries: AttentionEntry[]
  opened: boolean
  onOpenEntry: (entry: AttentionEntry) => void
}): React.JSX.Element {
  const names = useInboxEntityNames()
  const now = useLiveTimestamp(opened)
  const { visible, overflow } = inboxPopoverSlice(entries)
  return (
    <>
      <ul aria-label="Inbox entries" className="m-0 flex list-none flex-col gap-1 p-0">
        {visible.map((entry) => (
          <li key={entry.id}>
            <InboxEntryRow
              entry={entry}
              now={now}
              onOpen={onOpenEntry}
              projectName={entry.projectId ? names.projects.get(entry.projectId) : null}
              subjectName={inboxEntrySubject(entry, names)}
            />
          </li>
        ))}
      </ul>
      {overflow > 0 && (
        <Text className="px-2 text-foreground-secondary" size="xs">
          {overflow} more in Inbox
        </Text>
      )}
    </>
  )
}

function InboxPopoverBody({
  entries,
  incomplete,
  opened,
  onOpenEntry
}: {
  entries: AttentionEntry[]
  incomplete: boolean
  opened: boolean
  onOpenEntry: (entry: AttentionEntry) => void
}): React.JSX.Element {
  if (!entries.length) {
    return incomplete ? (
      <Text className="text-foreground-secondary" role="alert" size="sm">
        Could not read Inbox entries.
      </Text>
    ) : (
      <Text className="text-foreground-secondary" size="sm">
        Nothing needs you right now
      </Text>
    )
  }
  return (
    <Stack gap={6}>
      {incomplete && (
        <Text className="text-foreground-secondary" role="status" size="xs">
          Some Inbox entries could not be read.
        </Text>
      )}
      <InboxEntryList entries={entries} onOpenEntry={onOpenEntry} opened={opened} />
    </Stack>
  )
}

function FooterButton({
  onClick,
  children
}: {
  onClick: () => void
  children: string
}): React.JSX.Element {
  return (
    <Button
      className="!border !border-foreground-secondary/30 !bg-background !text-foreground hover:!bg-foreground-secondary/20"
      onClick={onClick}
      size="xs"
      variant="default"
    >
      {children}
    </Button>
  )
}

/** Compact Inbox preview opened from the sidebar bell without changing the active editor. */
export function InboxPopover({
  entries,
  incomplete,
  opened,
  titleId,
  onOpenEntry,
  onOpenInbox,
  onOpenBriefing
}: InboxPopoverProps): React.JSX.Element {
  return (
    <Stack className="w-80 max-w-[calc(100vw-24px)]" gap="sm">
      <Group justify="space-between" wrap="nowrap">
        <Text fw={600} id={titleId} size="sm">
          Inbox
        </Text>
        {entries.length > 0 && (
          <Text className="text-foreground-secondary" size="xs">
            {entries.length} open
          </Text>
        )}
      </Group>
      <InboxPopoverBody
        entries={entries}
        incomplete={incomplete}
        onOpenEntry={onOpenEntry}
        opened={opened}
      />
      <Group gap="xs" justify="flex-end" pt={4}>
        <FooterButton onClick={onOpenBriefing}>Daily briefing</FooterButton>
        <FooterButton onClick={onOpenInbox}>Open Inbox</FooterButton>
      </Group>
    </Stack>
  )
}
