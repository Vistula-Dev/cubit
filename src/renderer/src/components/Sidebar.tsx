import {
  ActionIcon,
  Group,
  Menu,
  Modal,
  Popover,
  Progress,
  Stack,
  Text,
  TextInput,
  Tooltip
} from '@mantine/core'
import {
  BellIcon,
  CaretDownIcon,
  CaretRightIcon,
  ChatCircleTextIcon,
  ClockIcon,
  CoinsIcon,
  DotsThreeIcon,
  FoldersIcon,
  GearSixIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  UserCircleIcon,
  WarningCircleIcon
} from '@phosphor-icons/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Conversation } from '../../../shared/conversations'
import { providerNames, type ProviderStatus } from '../../../shared/providers'
import { Project } from '../models/Project'
import { WorkItem } from '../models/WorkItem'
import { getKanbanColumn } from '../models/kanban'
import { useSavedState } from '../utils/useSavedState'
import { useSettings } from '../utils/useSettings'
import type { TabContent } from '../models/workspaceTabs'
import { startWorkspaceDrag } from '../models/workspaceDrag'
import ProviderSettings from './ProviderSettings'
import {
  avatarTextColor,
  getConversationState,
  latestMessage,
  matchesConversation,
  type SidebarConversationState
} from './sidebarState'

interface SidebarProps {
  conversations: Conversation[]
  currentConversationId: string | null
  inboxSelected: boolean
  newProjectSelected: boolean
  currentProjectId: string | null
  currentWorkItemId: string | null
  onDeleteConversation: (conversation: Conversation) => void
  onNewProject: () => void
  onOpenConversation: (conversation: Conversation, permanent?: boolean) => void
  onOpenInbox: (permanent?: boolean) => void
  onOpenProject: (project: Project, permanent?: boolean) => void
  onOpenWorkItem: (workItem: WorkItem, permanent?: boolean) => void
  onRenameConversation: (conversation: Conversation) => void
  projects: Project[]
  workItems: WorkItem[]
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/)
  if (words.length > 3)
    return words
      .slice(0, 3)
      .map((word) => word[0])
      .join('')
  return words
    .map((word) => word[0])
    .join('')
    .toUpperCase()
}

function NavigationRow({
  children,
  content,
  depth = 0,
  end,
  expanded,
  label,
  onClick,
  onToggle,
  selected = false,
  trailing
}: {
  children?: React.ReactNode
  content?: TabContent
  depth?: number
  end?: React.ReactNode
  expanded?: boolean
  label: string
  onClick: (permanent?: boolean) => void
  onToggle?: (open: boolean) => void
  selected?: boolean
  trailing?: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="group flex min-w-0 items-center rounded-sm">
      <button
        aria-current={selected ? 'page' : undefined}
        aria-expanded={expanded}
        className={`sidebar-button flex min-w-0 flex-1 items-center gap-1.5 rounded-sm py-1 pr-1 text-left text-xs ${selected ? 'ring-1 ring-inset ring-foreground-secondary' : ''}`}
        data-sidebar-row
        draggable={!!content}
        onDragStart={(event) => {
          if (content) startWorkspaceDrag(event.dataTransfer, { content })
        }}
        onClick={() => onClick(false)}
        onDoubleClick={() => onClick(true)}
        onKeyDown={(event) => {
          if (event.altKey || event.ctrlKey || event.metaKey) return
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            event.stopPropagation()
            if (!event.repeat) onClick(event.key === 'Enter')
            return
          }
          if (!onToggle || (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft')) return
          event.preventDefault()
          event.stopPropagation()
          onToggle(event.key === 'ArrowRight')
        }}
        style={{ paddingLeft: 8 + depth * 14 }}
        type="button"
      >
        {children}
        <Tooltip label={label} openDelay={500}>
          <span className="min-w-0 flex-1 truncate">{label}</span>
        </Tooltip>
        {end && <span className="ml-auto flex shrink-0 items-center gap-1">{end}</span>}
      </button>
      {trailing}
    </div>
  )
}

function ConversationStatus({
  state
}: {
  state: SidebarConversationState | null
}): React.JSX.Element | null {
  if (!state) return null
  const label =
    state === 'attention' ? 'Needs attention' : state === 'working' ? 'Working' : 'Unread'
  return (
    <Tooltip label={label} classNames={{ tooltip: '!bg-background !text-foreground' }}>
      <span
        role="img"
        aria-label={label}
        className="flex size-4 shrink-0 items-center justify-center"
      >
        {state === 'attention' ? (
          <WarningCircleIcon aria-hidden className="text-kanban-attention" size={14} />
        ) : state === 'working' ? (
          <GearSixIcon
            aria-hidden
            className="animate-spin motion-reduce:animate-none text-foreground"
            size={14}
          />
        ) : (
          <span className="size-2 rounded-full bg-foreground" />
        )}
      </span>
    </Tooltip>
  )
}

function WorkItemStage({ workItem }: { workItem: WorkItem }): React.JSX.Element {
  const lifecycle = workItem.lifecycleState
  const column = getKanbanColumn(lifecycle)
  return (
    <Tooltip label={lifecycle} classNames={{ tooltip: '!bg-background !text-foreground' }}>
      <span
        role="img"
        aria-label={`Work item stage: ${lifecycle}`}
        className="flex size-4 shrink-0 items-center justify-center"
      >
        <span
          className="size-2.5 rounded-full"
          style={{ backgroundColor: column.badgeColor ?? column.color }}
        />
      </span>
    </Tooltip>
  )
}

function ConversationRow({
  conversation,
  grouped,
  onDelete,
  onOpen,
  onRename,
  project,
  selected,
  seen,
  workItem
}: {
  conversation: Conversation
  grouped: boolean
  onDelete: () => void
  onOpen: (permanent?: boolean) => void
  onRename: () => void
  project?: Project
  selected: boolean
  seen?: string
  workItem?: WorkItem
}): React.JSX.Element {
  const state = getConversationState(conversation, seen)
  return (
    <NavigationRow
      content={{
        kind: 'conversation',
        entityId: conversation.id,
        projectId: conversation.projectId
      }}
      depth={grouped ? 2 : 0}
      end={
        state || workItem ? (
          <>
            <ConversationStatus state={state} />
            {workItem && <WorkItemStage workItem={workItem} />}
          </>
        ) : undefined
      }
      label={conversation.title}
      onClick={onOpen}
      selected={selected}
      trailing={
        <Menu position="right-start" withinPortal>
          <Menu.Target>
            <ActionIcon
              aria-label={`Manage ${conversation.title}`}
              className="sidebar-button opacity-0 group-hover:opacity-100 focus:opacity-100"
              size="xs"
              variant="subtle"
            >
              <DotsThreeIcon aria-hidden size={15} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown className="!bg-background-secondary">
            <Menu.Item className="sidebar-button" onClick={onRename}>
              Rename
            </Menu.Item>
            <Menu.Item
              className="sidebar-button"
              disabled={conversation.status === 'active' || conversation.status === 'starting'}
              onClick={onDelete}
            >
              Delete
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      }
    >
      {!grouped && project && (
        <span
          aria-label={`Project: ${project.name}`}
          className="flex size-5 shrink-0 items-center justify-center rounded-sm text-[9px]"
          style={{ backgroundColor: project.color, color: avatarTextColor(project.color) }}
        >
          {initials(project.name)}
        </span>
      )}
      {!grouped && !project && <ChatCircleTextIcon aria-hidden className="shrink-0" size={14} />}
    </NavigationRow>
  )
}

function UsageLimit({
  name,
  resetsAt,
  usedPercent
}: {
  name: string
  resetsAt?: number | null
  usedPercent: number
}): React.JSX.Element {
  const detail = `${name}: ${usedPercent}% used`
  return (
    <Stack gap={2}>
      <Text size="sm">{name}</Text>
      <Tooltip label={detail}>
        <div aria-label={detail} role="group" tabIndex={0}>
          <Progress
            aria-label={detail}
            classNames={{ root: '!bg-background' }}
            color="var(--color-foreground-secondary)"
            value={Math.min(100, usedPercent)}
          />
        </div>
      </Tooltip>
      {resetsAt != null && (
        <Text c="dimmed" size="xs">
          Resets {new Date(resetsAt * 1000).toLocaleString()}
        </Text>
      )}
    </Stack>
  )
}

function UsagePanel({ opened }: { opened: boolean }): React.JSX.Element {
  const [statuses, setStatuses] = useState<ProviderStatus[]>([])
  useEffect(() => {
    if (!opened) return
    void window.api.providers
      .request({ action: 'status' })
      .then((reply) => setStatuses(reply.statuses))
      .catch(() => setStatuses([]))
  }, [opened])
  const available = statuses
    .map((status) => {
      const groups = status.allowance?.rateLimitsByLimitId
      const buckets =
        groups && Object.keys(groups).length
          ? groups
          : status.allowance?.rateLimits
            ? { usage: status.allowance.rateLimits }
            : {}
      return {
        status,
        windows: Object.entries(buckets).flatMap(([bucket, limits]) =>
          (['primary', 'secondary'] as const).flatMap((window) =>
            limits[window]
              ? [
                  {
                    name: `${bucket === 'usage' || bucket === status.id ? '' : `${bucket} · `}${status.id === 'codex' ? (window === 'primary' ? '5h limit' : 'Weekly limit') : window === 'primary' ? 'Primary limit' : 'Secondary limit'}`,
                    ...limits[window]
                  }
                ]
              : []
          )
        )
      }
    })
    .filter(({ windows }) => windows.length)
  return (
    <Stack gap="md" w={260}>
      <Text fw={600}>Usage</Text>
      {available.length ? (
        available.map(({ status, windows }) => (
          <Stack gap="xs" key={status.id}>
            <Text fw={600} size="sm">
              {providerNames[status.id]}
            </Text>
            {windows.map((window) => (
              <UsageLimit key={window.name} {...window} />
            ))}
          </Stack>
        ))
      ) : (
        <Text size="sm">No usage information is available.</Text>
      )}
    </Stack>
  )
}

function SearchModal({
  conversations,
  onClose,
  onOpenConversation,
  onOpenProject,
  onOpenWorkItem,
  opened,
  projects,
  workItems
}: Pick<
  SidebarProps,
  | 'conversations'
  | 'onOpenConversation'
  | 'onOpenProject'
  | 'onOpenWorkItem'
  | 'projects'
  | 'workItems'
> & {
  onClose: () => void
  opened: boolean
}): React.JSX.Element {
  const [query, setQuery] = useState('')
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(closeTimer.current), [])
  const text = query.trim().toLocaleLowerCase()
  const matches = (value: string): boolean => value.toLocaleLowerCase().includes(text)
  const results = text
    ? [
        ...projects
          .filter(({ name, description }) => matches(name) || matches(description))
          .map((item) => ({
            id: item.id,
            label: item.name,
            kind: 'Project',
            open: (permanent?: boolean) => onOpenProject(item, permanent)
          })),
        ...workItems
          .filter(({ name, description }) => matches(name) || matches(description))
          .map((item) => ({
            id: item.id,
            label: item.name,
            kind: 'Task',
            open: (permanent?: boolean) => onOpenWorkItem(item, permanent)
          })),
        ...conversations
          .filter((item) => matchesConversation(item, text))
          .map((item) => ({
            id: item.id,
            label: item.title,
            kind: 'Conversation',
            open: (permanent?: boolean) => onOpenConversation(item, permanent)
          }))
      ]
    : []
  return (
    <Modal onClose={onClose} opened={opened} title="Search" size="lg">
      <TextInput
        aria-label="Search projects, tasks, and conversations"
        data-autofocus
        leftSection={<MagnifyingGlassIcon aria-hidden size={16} />}
        onChange={(event) => setQuery(event.currentTarget.value)}
        placeholder="Search projects, tasks, and conversations"
        value={query}
      />
      <Stack gap={2} mt="sm">
        {results.map((result) => (
          <NavigationRow
            key={result.id}
            label={`${result.kind} · ${result.label}`}
            onClick={(permanent) => {
              clearTimeout(closeTimer.current)
              result.open(permanent)
              if (permanent) onClose()
              else closeTimer.current = setTimeout(onClose, 350)
            }}
          />
        ))}
        {text && !results.length && <Text size="sm">No results</Text>}
      </Stack>
    </Modal>
  )
}

function ConversationModeButton({
  icon,
  label,
  onClick,
  selected
}: {
  icon: React.ReactNode
  label: string
  onClick: () => void
  selected: boolean
}): React.JSX.Element {
  return (
    <Tooltip label={label}>
      <ActionIcon
        aria-label={label}
        aria-pressed={selected}
        className="sidebar-button"
        onClick={onClick}
        size="md"
        variant="subtle"
      >
        {icon}
      </ActionIcon>
    </Tooltip>
  )
}

export default function Sidebar(props: SidebarProps): React.JSX.Element {
  const {
    conversations,
    currentConversationId,
    currentProjectId,
    currentWorkItemId,
    inboxSelected,
    newProjectSelected,
    onDeleteConversation,
    onNewProject,
    onOpenConversation,
    onOpenInbox,
    onOpenProject,
    onOpenWorkItem,
    onRenameConversation,
    projects,
    workItems
  } = props
  const { reply: settingsReply, request: settingsRequest } = useSettings()
  const grouped = settingsReply.settings['sidebar.groupByProject']
  const setGrouped = (value: boolean): void => {
    void settingsRequest({ action: 'patch', patch: { 'sidebar.groupByProject': value } })
  }
  const [expandedConversations, setExpandedConversations] = useSavedState<string[]>(
    'sidebar-conversation-groups',
    []
  )
  const [expandedProjects, setExpandedProjects] = useSavedState<string[]>(
    'sidebar-project-groups',
    []
  )
  const [seen, setSeen] = useSavedState<Record<string, string>>('sidebar-seen-messages', {})
  const [dragSplit, setDragSplit] = useState<number | null>(null)
  const split = dragSplit ?? settingsReply.settings['sidebar.split']
  const setSplit = (value: number): void => {
    void settingsRequest({ action: 'patch', patch: { 'sidebar.split': value } })
  }
  const [searchOpen, setSearchOpen] = useState(false)
  const [usageOpen, setUsageOpen] = useState(false)
  const middle = useRef<HTMLDivElement>(null)
  const sorted = useMemo(
    () => [...conversations].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [conversations]
  )
  const toggle = (items: string[], id: string, setItems: (value: string[]) => void): void =>
    setItems(items.includes(id) ? items.filter((item) => item !== id) : [...items, id])
  const openConversation = (conversation: Conversation, permanent?: boolean): void => {
    const message = latestMessage(conversation)
    if (message) setSeen((current) => ({ ...current, [conversation.id]: message }))
    onOpenConversation(conversation, permanent)
  }
  useEffect(() => {
    const current = conversations.find(({ id }) => id === currentConversationId)
    const message = current && latestMessage(current)
    if (current && message && seen[current.id] !== message)
      setSeen((value) => ({ ...value, [current.id]: message }))
  }, [conversations, currentConversationId, seen, setSeen])
  useEffect(() => {
    const onShortcut = (event: KeyboardEvent): void => {
      if (
        ['k', 'p'].includes(event.key.toLowerCase()) &&
        (event.ctrlKey || event.metaKey) &&
        !event.shiftKey
      ) {
        event.preventDefault()
        setSearchOpen(true)
      }
    }
    window.addEventListener('keydown', onShortcut)
    return () => window.removeEventListener('keydown', onShortcut)
  }, [])
  return (
    <aside
      aria-label="Main navigation"
      className="flex min-h-0 flex-col overflow-hidden rounded-sm border border-foreground-secondary/20 bg-background-secondary p-2"
      style={{ gridRow: '1 / -1' }}
      onKeyDown={(event) => {
        if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return
        const rows = [
          ...event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-sidebar-row]')
        ]
        const index = rows.indexOf(document.activeElement as HTMLButtonElement)
        if (index < 0) return
        event.preventDefault()
        rows[
          Math.max(0, Math.min(rows.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))
        ]?.focus()
      }}
    >
      <Text fw={700} px="xs" py={4} size="md" ta="center">
        AI Agile
      </Text>
      <Group gap="xs" wrap="nowrap">
        <TextInput
          aria-label="Search"
          aria-keyshortcuts={navigator.platform.startsWith('Mac') ? 'Meta+P' : 'Control+P'}
          className="min-w-0 flex-1"
          classNames={{ input: '!border-foreground-secondary/40 !bg-background !text-foreground' }}
          leftSection={<MagnifyingGlassIcon aria-hidden size={14} />}
          onClick={() => setSearchOpen(true)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') setSearchOpen(true)
          }}
          placeholder="Search"
          radius="xl"
          readOnly
          size="xs"
        />
        <Tooltip label="New Project">
          <ActionIcon
            aria-label="Create project"
            aria-pressed={newProjectSelected}
            className="sidebar-button shrink-0"
            onClick={onNewProject}
            variant="subtle"
          >
            <PlusIcon aria-hidden size={16} />
          </ActionIcon>
        </Tooltip>
      </Group>
      <div
        className="mt-2 grid min-h-0 flex-1"
        ref={middle}
        style={{ gridTemplateRows: `minmax(0, ${split}fr) 6px minmax(0, ${100 - split}fr)` }}
      >
        <section aria-label="Conversations" className="min-h-0 overflow-x-hidden overflow-y-auto">
          <Group justify="space-between" pl="xs" py={4} wrap="nowrap">
            <Text fw={600} size="sm">
              Conversations
            </Text>
            <Group gap={2} wrap="nowrap">
              <ConversationModeButton
                icon={<ClockIcon aria-hidden size={16} />}
                label="Recent conversations"
                onClick={() => setGrouped(false)}
                selected={!grouped}
              />
              <ConversationModeButton
                icon={<FoldersIcon aria-hidden size={16} />}
                label="Grouped conversations"
                onClick={() => setGrouped(true)}
                selected={grouped}
              />
            </Group>
          </Group>
          {grouped
            ? projects.map((project) => (
                <div key={project.id}>
                  <NavigationRow
                    expanded={expandedConversations.includes(project.id)}
                    label={project.name}
                    onClick={() =>
                      toggle(expandedConversations, project.id, setExpandedConversations)
                    }
                    onToggle={(open) =>
                      setExpandedConversations((items) =>
                        open
                          ? [...new Set([...items, project.id])]
                          : items.filter((id) => id !== project.id)
                      )
                    }
                  >
                    <span className="shrink-0">
                      {expandedConversations.includes(project.id) ? (
                        <CaretDownIcon size={12} />
                      ) : (
                        <CaretRightIcon size={12} />
                      )}
                    </span>
                  </NavigationRow>
                  {expandedConversations.includes(project.id) &&
                    sorted
                      .filter(({ projectId }) => projectId === project.id)
                      .map((conversation) => (
                        <ConversationRow
                          conversation={conversation}
                          grouped
                          key={conversation.id}
                          onDelete={() => onDeleteConversation(conversation)}
                          onOpen={(permanent) => openConversation(conversation, permanent)}
                          onRename={() => onRenameConversation(conversation)}
                          selected={currentConversationId === conversation.id}
                          seen={seen[conversation.id]}
                          workItem={workItems.find(({ id }) => id === conversation.workItemId)}
                        />
                      ))}
                </div>
              ))
            : sorted.map((conversation) => (
                <ConversationRow
                  conversation={conversation}
                  grouped={false}
                  key={conversation.id}
                  onDelete={() => onDeleteConversation(conversation)}
                  onOpen={(permanent) => openConversation(conversation, permanent)}
                  onRename={() => onRenameConversation(conversation)}
                  project={projects.find(({ id }) => id === conversation.projectId)}
                  selected={currentConversationId === conversation.id}
                  seen={seen[conversation.id]}
                  workItem={workItems.find(({ id }) => id === conversation.workItemId)}
                />
              ))}
        </section>
        <div
          aria-label="Resize Conversations and Projects"
          aria-orientation="horizontal"
          aria-valuenow={split}
          className="cursor-row-resize border-t border-foreground-secondary/20 hover:bg-foreground-secondary/20"
          onKeyDown={(event) => {
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault()
              setSplit(Math.max(15, Math.min(85, split + (event.key === 'ArrowDown' ? 5 : -5))))
            }
          }}
          onPointerDown={(event) => {
            setDragSplit(split)
            event.currentTarget.setPointerCapture(event.pointerId)
            event.preventDefault()
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId) && middle.current) {
              const box = middle.current.getBoundingClientRect()
              setDragSplit(
                Math.max(
                  15,
                  Math.min(85, Math.round(((event.clientY - box.top) / box.height) * 100))
                )
              )
            }
          }}
          onPointerUp={(event) => {
            if (dragSplit !== null) setSplit(dragSplit)
            setDragSplit(null)
            if (event.currentTarget.hasPointerCapture(event.pointerId))
              event.currentTarget.releasePointerCapture(event.pointerId)
          }}
          onPointerCancel={() => setDragSplit(null)}
          role="separator"
          tabIndex={0}
        />
        <section aria-label="Projects" className="min-h-0 overflow-x-hidden overflow-y-auto">
          <Text fw={600} px="xs" py={4} size="sm">
            Projects
          </Text>
          {projects.map((project) => (
            <div key={project.id}>
              <NavigationRow
                depth={0}
                content={{ kind: 'project', entityId: project.id }}
                expanded={expandedProjects.includes(project.id)}
                label={project.name}
                onClick={(permanent) => onOpenProject(project, permanent)}
                onToggle={(open) =>
                  setExpandedProjects((items) =>
                    open
                      ? [...new Set([...items, project.id])]
                      : items.filter((id) => id !== project.id)
                  )
                }
                selected={
                  currentProjectId === project.id && !currentWorkItemId && !currentConversationId
                }
                trailing={
                  <button
                    aria-label={`${expandedProjects.includes(project.id) ? 'Collapse' : 'Expand'} ${project.name}`}
                    className="sidebar-button rounded-sm px-1"
                    onClick={() => toggle(expandedProjects, project.id, setExpandedProjects)}
                    type="button"
                  >
                    {expandedProjects.includes(project.id) ? (
                      <CaretDownIcon size={12} />
                    ) : (
                      <CaretRightIcon size={12} />
                    )}
                  </button>
                }
              />
              {expandedProjects.includes(project.id) &&
                workItems
                  .filter(({ projectId }) => projectId === project.id)
                  .map((item) => (
                    <NavigationRow
                      depth={1}
                      content={{ kind: 'workItem', entityId: item.id }}
                      end={<WorkItemStage workItem={item} />}
                      key={item.id}
                      label={item.name}
                      onClick={(permanent) => onOpenWorkItem(item, permanent)}
                      selected={currentWorkItemId === item.id}
                    />
                  ))}
            </div>
          ))}
        </section>
      </div>
      <Group
        className="shrink-0 border-t border-foreground-secondary/20 pt-2"
        gap={2}
        justify="space-between"
        wrap="nowrap"
      >
        <Group gap={2} wrap="nowrap">
          <ProviderSettings compact />
          <Popover
            onChange={setUsageOpen}
            opened={usageOpen}
            position="top-start"
            shadow="md"
            withArrow
          >
            <Popover.Target>
              <ActionIcon
                aria-label="Usage"
                aria-pressed={usageOpen}
                className="sidebar-button"
                onClick={() => setUsageOpen((open) => !open)}
                size="lg"
                variant="subtle"
              >
                <CoinsIcon aria-hidden size={20} />
              </ActionIcon>
            </Popover.Target>
            <Popover.Dropdown className="!border-foreground-secondary/20 !bg-background-secondary !text-foreground">
              <UsagePanel opened={usageOpen} />
            </Popover.Dropdown>
          </Popover>
        </Group>
        <Group gap={2} wrap="nowrap">
          <Tooltip label="Inbox">
            <ActionIcon
              aria-label="Inbox"
              draggable
              onDragStart={(event) =>
                startWorkspaceDrag(event.dataTransfer, { content: { kind: 'inbox' } })
              }
              aria-pressed={inboxSelected}
              className="sidebar-button"
              onClick={() => onOpenInbox(false)}
              onDoubleClick={() => onOpenInbox(true)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                if (!event.repeat) onOpenInbox(event.key === 'Enter')
              }}
              size="lg"
              variant="subtle"
            >
              <BellIcon aria-hidden size={20} />
            </ActionIcon>
          </Tooltip>
          <ActionIcon
            aria-label="Account (coming soon)"
            className="sidebar-button"
            disabled
            size="lg"
            variant="subtle"
          >
            <UserCircleIcon aria-hidden size={20} />
          </ActionIcon>
        </Group>
      </Group>
      <SearchModal {...props} onClose={() => setSearchOpen(false)} opened={searchOpen} />
    </aside>
  )
}
