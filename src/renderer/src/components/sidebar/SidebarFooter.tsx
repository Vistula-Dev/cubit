import { ActionIcon, Group, Popover, Tooltip } from '@mantine/core'
import { BellIcon, CoinsIcon, UserCircleIcon } from '@phosphor-icons/react'
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import type { AttentionEntry } from '../../../../shared/attention'
import { startWorkbenchDrag } from '../../models/workbenchDrag'
import type { TabContent } from '../../models/workbenchTabs'
import { isMac } from '../../utils/platform'
import { inboxBellLabel, inboxEntryPlace, inboxEntryTarget } from '../inbox/inboxEntry'
import { InboxPopover } from '../inbox/InboxPopover'
import { useAttention } from '../inbox/useAttention'
import { useOpenPlace, type OpenPlace } from '../navigation/placeContext'
import { AppUpdateButton } from '../settings/AppUpdateButton'
import { SettingsDialog } from '../settings/SettingsDialog'
import { UsagePanel } from '../settings/UsagePanel'
import { ideaStore } from '../workbench/entityStores'
import {
  formatCommandShortcut,
  getCommandDefinition
} from '../workbench/workbenchCommandDefinitions'

export interface SidebarFooterProps {
  inboxSelected: boolean
  onOpenInbox: (permanent?: boolean) => void
  onOpenTab?: (content: TabContent, permanent?: boolean) => void
}

const inboxShortcut = getCommandDefinition('go.inbox').shortcut
const inboxTooltipLabel = inboxShortcut
  ? `Inbox (${formatCommandShortcut(inboxShortcut, isMac)})`
  : 'Inbox'

function openAttentionEntry(
  entry: AttentionEntry,
  openPlace: OpenPlace,
  onOpenTab?: (content: TabContent, permanent?: boolean) => void
): void {
  const place = inboxEntryPlace(entry)
  if (place) {
    void openPlace(place)
    return
  }
  const ideaByConversation = new Map<string, string>()
  for (const idea of ideaStore.getSnapshot()) {
    for (const conversationId of idea.conversationIds)
      ideaByConversation.set(conversationId, idea.id)
  }
  const target = inboxEntryTarget(entry, ideaByConversation)
  if (target) onOpenTab?.(target, true)
}

function UsageButton(): React.JSX.Element {
  const [opened, setOpened] = useState(false)
  return (
    <Popover onChange={setOpened} opened={opened} position="top-start" shadow="md" withArrow>
      <Tooltip label="Usage">
        <Popover.Target>
          <ActionIcon
            aria-label="Usage"
            aria-pressed={opened}
            className="sidebar-button"
            onClick={() => setOpened((open) => !open)}
            size="lg"
            variant="subtle"
          >
            <CoinsIcon aria-hidden size={20} />
          </ActionIcon>
        </Popover.Target>
      </Tooltip>
      <Popover.Dropdown className="!border-foreground-secondary/20 !bg-background-secondary !text-foreground">
        <UsagePanel opened={opened} />
      </Popover.Dropdown>
    </Popover>
  )
}

interface InboxPopoverActions {
  close: (restoreFocus: boolean) => void
  toggle: () => void
  capturePointer: () => void
  clearPointer: () => void
  cancelDrag: () => void
}

function useInboxPopoverControl(
  opened: boolean,
  setOpened: (opened: boolean) => void,
  bellRef: React.RefObject<HTMLButtonElement | null>,
  dropdownRef: React.RefObject<HTMLDivElement | null>,
  onOpenInbox: () => void
): InboxPopoverActions {
  const previousFocus = useRef<HTMLElement | null>(null)
  const capturedByPointer = useRef(false)
  const restoreOnClose = useRef(false)
  const wasOpened = useRef(false)
  const openFullInbox = useEffectEvent(onOpenInbox)

  useEffect(() => {
    if (!opened) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        restoreOnClose.current = true
        setOpened(false)
        return
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === 'y'
      ) {
        event.preventDefault()
        event.stopPropagation()
        restoreOnClose.current = false
        previousFocus.current = null
        setOpened(false)
        openFullInbox()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [opened, setOpened])

  useEffect(() => {
    const closing = wasOpened.current && !opened
    wasOpened.current = opened
    if (!closing) return
    const target = restoreOnClose.current ? previousFocus.current : null
    previousFocus.current = null
    restoreOnClose.current = false
    if (!target?.isConnected) return
    const frame = window.requestAnimationFrame(() => {
      const active = document.activeElement
      const movedElsewhere =
        active instanceof HTMLElement &&
        active !== document.body &&
        active !== bellRef.current &&
        !dropdownRef.current?.contains(active)
      if (!movedElsewhere && target.isConnected) target.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [opened, bellRef, dropdownRef])

  const close = (restoreFocus: boolean): void => {
    restoreOnClose.current = restoreFocus
    if (!restoreFocus) previousFocus.current = null
    setOpened(false)
  }

  return {
    close,
    toggle: () => {
      if (opened) {
        close(true)
        return
      }
      if (capturedByPointer.current) {
        capturedByPointer.current = false
      } else {
        previousFocus.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : bellRef.current
      }
      setOpened(true)
    },
    capturePointer: () => {
      if (opened) return
      previousFocus.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null
      capturedByPointer.current = true
    },
    clearPointer: () => {
      capturedByPointer.current = false
    },
    cancelDrag: () => {
      capturedByPointer.current = false
      previousFocus.current = null
      restoreOnClose.current = false
      setOpened(false)
    }
  }
}

function InboxBellIcon({ count }: { count: number }): React.JSX.Element {
  return (
    <>
      <BellIcon aria-hidden size={20} />
      {count > 0 && (
        <span
          aria-hidden
          className="pointer-events-none absolute top-0.5 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] leading-none font-semibold text-foreground"
        >
          {count}
        </span>
      )}
    </>
  )
}

function InboxBellTarget({
  actions,
  bellRef,
  count,
  inboxSelected,
  opened
}: {
  actions: InboxPopoverActions
  bellRef: React.RefObject<HTMLButtonElement | null>
  count: number
  inboxSelected: boolean
  opened: boolean
}): React.JSX.Element {
  return (
    <Tooltip
      disabled={opened}
      events={{ hover: true, focus: true, touch: true }}
      label={inboxTooltipLabel}
    >
      <Popover.Target>
        <ActionIcon
          aria-current={inboxSelected ? 'page' : undefined}
          aria-expanded={opened}
          aria-haspopup="dialog"
          aria-label={inboxBellLabel(count)}
          className="sidebar-button relative !overflow-visible"
          draggable
          onClick={actions.toggle}
          onDragStart={(event) => {
            actions.cancelDrag()
            startWorkbenchDrag(event.dataTransfer, { content: { kind: 'inbox' } })
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            actions.clearPointer()
            if (event.repeat) event.preventDefault()
          }}
          onMouseDown={actions.capturePointer}
          ref={bellRef}
          size="lg"
          variant="subtle"
        >
          <InboxBellIcon count={count} />
        </ActionIcon>
      </Popover.Target>
    </Tooltip>
  )
}

function InboxButton({
  inboxSelected,
  onOpenInbox,
  onOpenTab
}: SidebarFooterProps): React.JSX.Element {
  const { entries, incomplete, count } = useAttention()
  const openPlace = useOpenPlace()
  const [opened, setOpened] = useState(false)
  const titleId = useId()
  const bellRef = useRef<HTMLButtonElement>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const actions = useInboxPopoverControl(opened, setOpened, bellRef, dropdownRef, () =>
    onOpenInbox(true)
  )

  return (
    <Popover
      onChange={(next) => {
        if (!next) actions.close(true)
      }}
      opened={opened}
      position="right-end"
      returnFocus={false}
      shadow="md"
      transitionProps={{ duration: 0 }}
      trapFocus
      withArrow
    >
      <InboxBellTarget
        actions={actions}
        bellRef={bellRef}
        count={count}
        inboxSelected={inboxSelected}
        opened={opened}
      />
      <Popover.Dropdown
        aria-labelledby={titleId}
        className="!border-foreground-secondary/20 !bg-background-secondary !text-foreground"
        ref={dropdownRef}
      >
        <InboxPopover
          entries={entries}
          incomplete={incomplete}
          onOpenEntry={(entry) => {
            actions.close(false)
            openAttentionEntry(entry, openPlace, onOpenTab)
          }}
          onOpenInbox={() => {
            actions.close(false)
            onOpenInbox(true)
          }}
          opened={opened}
          titleId={titleId}
        />
      </Popover.Dropdown>
    </Popover>
  )
}

function AccountButton(): React.JSX.Element {
  return (
    <Tooltip events={{ hover: true, focus: true, touch: true }} label="Account — coming soon">
      <ActionIcon
        aria-disabled="true"
        aria-label="Account — coming soon"
        className="sidebar-button !bg-transparent !text-foreground-secondary/70"
        data-disabled
        onClick={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') event.preventDefault()
        }}
        size="lg"
        variant="subtle"
      >
        <UserCircleIcon aria-hidden size={20} />
      </ActionIcon>
    </Tooltip>
  )
}

export function SidebarFooter(props: SidebarFooterProps): React.JSX.Element {
  return (
    <Group
      className="shrink-0 border-t border-foreground-secondary/20 pt-2"
      gap={2}
      justify="space-between"
      wrap="nowrap"
    >
      <Group gap={2} wrap="nowrap">
        <SettingsDialog />
        <UsageButton />
        <AppUpdateButton />
      </Group>
      <Group gap={2} wrap="nowrap">
        <InboxButton {...props} />
        <AccountButton />
      </Group>
    </Group>
  )
}
