import { IconButton } from '../IconButton'
import { ActionIcon, Button, Group, Menu, Text, Tooltip } from '@mantine/core'
import {
  CaretDownIcon,
  CaretRightIcon,
  ChatCircleTextIcon,
  ClockIcon,
  DotsThreeIcon,
  FoldersIcon,
  GearSixIcon
} from '@phosphor-icons/react'
import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  archiveBlockedReason,
  conversationWorkingMessage,
  type ConversationSummary
} from '../../../../shared/conversations'
import type { Project } from '../../../../shared/projects'
import { useActiveWork } from '../activeWork/useActiveWork'
import { useSettings } from '../workbench/useSettings'
import { ConversationStateIcon, SidebarConversationFilter } from './SidebarConversationFilter'
import { NavigationRow } from './SidebarNavigationRow'
import {
  avatarTextColor,
  conversationCountOrder,
  conversationStateLabels,
  countConversationStates,
  filterConversations,
  getConversationState,
  hasProjectConversationCounts,
  sortConversations,
  type ConversationCountKind,
  type ConversationFilter,
  type ProjectConversationCounts,
  type SidebarConversationState
} from './sidebarState'
import { useExpandedRows, type ExpandedRows } from './useExpandedRows'
import { useSeenMessages } from './useSeenMessages'
import { useUnsentConversations } from './useUnsentConversations'
import { StatusDot } from '../StatusDot'
import {
  conversationPurposeColor,
  workItemConversationPurpose
} from '../../models/conversationPurpose'

export interface SidebarConversationsProps {
  conversations: ConversationSummary[]
  currentConversationId: string | null
  onArchiveConversation: (conversation: ConversationSummary) => void
  onDeleteConversation: (conversation: ConversationSummary) => void
  onOpenConversation: (conversation: ConversationSummary, permanent?: boolean) => void
  onRenameConversation: (conversation: ConversationSummary) => void
  onRestoreConversation: (conversation: ConversationSummary) => void
  projects: Project[]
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

function StatusIndicator({
  label,
  children
}: {
  label: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <Tooltip label={label} classNames={{ tooltip: '!bg-background !text-foreground' }}>
      <span
        role="img"
        aria-label={label}
        className="flex size-4 shrink-0 items-center justify-center"
      >
        {children}
      </span>
    </Tooltip>
  )
}

function ConversationStatus({
  state
}: {
  state: SidebarConversationState
}): React.JSX.Element | null {
  const showWorking = state.working && !state.waitingForPermission && !state.failed
  if (!state.waitingForPermission && !state.failed && !showWorking && !state.unread) return null
  return (
    <>
      {state.waitingForPermission && (
        <StatusIndicator label={conversationStateLabels.waitingForPermission}>
          <ConversationStateIcon kind="waitingForPermission" size={14} />
        </StatusIndicator>
      )}
      {state.failed && (
        <StatusIndicator label={conversationStateLabels.failed}>
          <ConversationStateIcon kind="failed" size={14} />
        </StatusIndicator>
      )}
      {showWorking && (
        <StatusIndicator label="Working">
          <GearSixIcon
            aria-hidden
            className="animate-spin motion-reduce:animate-none text-foreground"
            size={14}
          />
        </StatusIndicator>
      )}
      {state.unread && (
        <StatusIndicator label={conversationStateLabels.unread}>
          <ConversationStateIcon kind="unread" size={12} />
        </StatusIndicator>
      )}
    </>
  )
}

function ProjectCountBadge({
  kind,
  count
}: {
  kind: ConversationCountKind
  count: number
}): React.JSX.Element {
  const label = conversationStateLabels[kind]
  return (
    <Tooltip label={label} classNames={{ tooltip: '!bg-background !text-foreground' }}>
      <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] leading-none text-foreground">
        <ConversationStateIcon kind={kind} size={12} />
        <span>{count}</span>
        <span className="sr-only"> {label}</span>
      </span>
    </Tooltip>
  )
}

function ProjectCounts({
  counts
}: {
  counts: ProjectConversationCounts
}): React.JSX.Element | null {
  if (!hasProjectConversationCounts(counts)) return null
  return (
    <>
      {conversationCountOrder.map((kind) =>
        counts[kind] > 0 ? <ProjectCountBadge key={kind} kind={kind} count={counts[kind]} /> : null
      )}
    </>
  )
}

interface ConversationMenuActions {
  onArchive: (conversation: ConversationSummary) => void
  onDelete: (conversation: ConversationSummary) => void
  onRename: (conversation: ConversationSummary) => void
  onRestore: (conversation: ConversationSummary) => void
}

interface ConversationMenuProps extends ConversationMenuActions {
  conversation: ConversationSummary
}

function ArchiveMenuItem({
  conversation,
  onArchive,
  onRestore
}: Pick<ConversationMenuProps, 'conversation' | 'onArchive' | 'onRestore'>): React.JSX.Element {
  // An estimate or a check works before or after a Turn, so the status does not show it.
  const working = useActiveWork().some(({ conversationId }) => conversationId === conversation.id)
  if (conversation.archivedAt)
    return (
      <Menu.Item className="sidebar-button" onClick={() => onRestore(conversation)}>
        Restore
      </Menu.Item>
    )
  const blocked =
    archiveBlockedReason(conversation) ?? (working ? conversationWorkingMessage : null)
  return (
    <Menu.Item
      className="sidebar-button"
      disabled={blocked !== null}
      onClick={() => onArchive(conversation)}
    >
      Archive
      {blocked && (
        <Text size="xs" maw={200}>
          {blocked}
        </Text>
      )}
    </Menu.Item>
  )
}

/** Mounts its menu on first use, because the sidebar can list many Conversations. */
function ConversationMenu({
  conversation,
  onArchive,
  onDelete,
  onRename,
  onRestore
}: ConversationMenuProps): React.JSX.Element {
  const [mounted, setMounted] = useState(false)
  const button = (
    <ActionIcon
      aria-expanded={false}
      aria-haspopup="menu"
      aria-label={`Manage ${conversation.title}`}
      className="sidebar-button opacity-0 group-hover:opacity-100 focus:opacity-100"
      size="xs"
      variant="subtle"
      onClick={() => setMounted(true)}
    >
      <DotsThreeIcon aria-hidden size={15} />
    </ActionIcon>
  )
  if (!mounted) return button
  return (
    <Menu position="right-start" withinPortal defaultOpened>
      <Menu.Target>{button}</Menu.Target>
      <Menu.Dropdown className="!bg-background-secondary">
        <Menu.Item className="sidebar-button" onClick={() => onRename(conversation)}>
          Rename
        </Menu.Item>
        <ArchiveMenuItem conversation={conversation} onArchive={onArchive} onRestore={onRestore} />
        <Menu.Item
          className="sidebar-button"
          disabled={conversation.status === 'active' || conversation.status === 'starting'}
          onClick={() => onDelete(conversation)}
        >
          Delete
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  )
}

interface ConversationRowProps extends ConversationMenuProps {
  grouped: boolean
  onOpen: (conversation: ConversationSummary, permanent?: boolean) => void
  project?: Project
  selected: boolean
  seen?: string
  unsent: boolean
}

const ConversationRow = memo(function ConversationRow({
  conversation,
  grouped,
  onOpen,
  project,
  selected,
  seen,
  unsent,
  ...menuActions
}: ConversationRowProps): React.JSX.Element {
  const state = getConversationState(conversation, seen)
  const hasStatus = state.waitingForPermission || state.failed || state.working || state.unread
  const purpose = workItemConversationPurpose(conversation)
  return (
    <NavigationRow
      content={{
        kind: 'conversation',
        entityId: conversation.id,
        projectId: conversation.projectId
      }}
      depth={grouped ? 2 : 0}
      end={
        hasStatus || purpose || unsent ? (
          <>
            {unsent && <span className="text-[10px] text-foreground-secondary">Draft</span>}
            <ConversationStatus state={state} />
            {purpose && (
              <StatusDot
                label={purpose}
                ariaLabel={`Conversation purpose: ${purpose}`}
                color={conversationPurposeColor(purpose)}
              />
            )}
          </>
        ) : undefined
      }
      label={conversation.title}
      onClick={(permanent) => onOpen(conversation, permanent)}
      selected={selected}
      trailing={<ConversationMenu conversation={conversation} {...menuActions} />}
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
})

interface ConversationGroupProps {
  project: Project
  expanded: boolean
  counts: ProjectConversationCounts
  onExpand: (expanded: boolean) => void
  children: React.ReactNode
}

function ConversationGroup({
  project,
  expanded,
  counts,
  onExpand,
  children
}: ConversationGroupProps): React.JSX.Element {
  return (
    <div>
      <NavigationRow
        end={
          !expanded && hasProjectConversationCounts(counts) ? (
            <ProjectCounts counts={counts} />
          ) : undefined
        }
        expanded={expanded}
        label={project.name}
        onClick={() => onExpand(!expanded)}
        onToggle={onExpand}
      >
        <span className="shrink-0">
          {expanded ? (
            <CaretDownIcon aria-hidden size={12} />
          ) : (
            <CaretRightIcon aria-hidden size={12} />
          )}
        </span>
      </NavigationRow>
      {expanded && children}
    </div>
  )
}

function ConversationsHeader({
  filter,
  grouped,
  onFilter,
  onGroup
}: {
  filter: ConversationFilter | null
  grouped: boolean
  onFilter: (filter: ConversationFilter | null) => void
  onGroup: (grouped: boolean) => void
}): React.JSX.Element {
  return (
    <Group justify="space-between" pl="xs" py={4} gap={4} wrap="nowrap">
      <Text fw={600} size="sm" className="min-w-0 truncate">
        Conversations
      </Text>
      <Group gap={2} wrap="nowrap" className="shrink-0">
        <SidebarConversationFilter filter={filter} onChange={onFilter} />
        <IconButton
          icon={<ClockIcon aria-hidden size={15} />}
          label="Recent conversations"
          onClick={() => onGroup(false)}
          aria-pressed={!grouped}
          size="sm"
        />
        <IconButton
          icon={<FoldersIcon aria-hidden size={15} />}
          label="Grouped conversations"
          onClick={() => onGroup(true)}
          aria-pressed={grouped}
          size="sm"
        />
      </Group>
    </Group>
  )
}

function FilteredEmptyState({
  filter,
  onClear
}: {
  filter: ConversationFilter
  onClear: () => void
}): React.JSX.Element {
  return (
    <div className="px-2 py-2">
      <Text size="xs" className="!text-foreground-secondary">
        No conversations match {conversationStateLabels[filter]}.
      </Text>
      <Button className="sidebar-button mt-1" onClick={onClear} size="compact-xs" variant="subtle">
        Clear filter
      </Button>
    </div>
  )
}

interface ConversationListProps {
  filter: ConversationFilter | null
  filteredCollapsed: string[]
  grouped: boolean
  groups: ExpandedRows
  onClearFilter: () => void
  onToggleFilteredGroup: (projectId: string, expanded: boolean) => void
  projects: Project[]
  renderRow: (conversation: ConversationSummary) => React.JSX.Element
  seen: Record<string, string>
  visible: ConversationSummary[]
}

function ConversationList({
  filter,
  filteredCollapsed,
  grouped,
  groups,
  onClearFilter,
  onToggleFilteredGroup,
  projects,
  renderRow,
  seen,
  visible
}: ConversationListProps): React.JSX.Element {
  if (!grouped) {
    if (filter && !visible.length) {
      return <FilteredEmptyState filter={filter} onClear={onClearFilter} />
    }
    return <>{visible.map(renderRow)}</>
  }
  const projectEntries = projects
    .map((project) => ({
      project,
      items: visible.filter(({ projectId }) => projectId === project.id)
    }))
    .filter(({ items }) => !filter || items.length > 0)
  if (filter && !projectEntries.length) {
    return <FilteredEmptyState filter={filter} onClear={onClearFilter} />
  }
  return (
    <>
      {projectEntries.map(({ project, items }) => {
        const expanded = filter ? !filteredCollapsed.includes(project.id) : groups.has(project.id)
        return (
          <ConversationGroup
            key={project.id}
            project={project}
            counts={countConversationStates(items, seen)}
            expanded={expanded}
            onExpand={(next) =>
              filter ? onToggleFilteredGroup(project.id, next) : groups.set(project.id, next)
            }
          >
            {items.map(renderRow)}
          </ConversationGroup>
        )
      })}
    </>
  )
}

type ConversationCallbacks = Pick<
  SidebarConversationsProps,
  | 'onArchiveConversation'
  | 'onDeleteConversation'
  | 'onOpenConversation'
  | 'onRenameConversation'
  | 'onRestoreConversation'
>

function useConversationActions(
  latest: ConversationCallbacks
): ConversationMenuActions & Pick<ConversationRowProps, 'onOpen'> {
  const callbacks = useRef(latest)
  useLayoutEffect(() => {
    callbacks.current = latest
  })
  return useMemo(
    () => ({
      onArchive: (conversation: ConversationSummary) =>
        callbacks.current.onArchiveConversation(conversation),
      onDelete: (conversation: ConversationSummary) =>
        callbacks.current.onDeleteConversation(conversation),
      onOpen: (conversation: ConversationSummary, permanent?: boolean) =>
        callbacks.current.onOpenConversation(conversation, permanent),
      onRename: (conversation: ConversationSummary) =>
        callbacks.current.onRenameConversation(conversation),
      onRestore: (conversation: ConversationSummary) =>
        callbacks.current.onRestoreConversation(conversation)
    }),
    []
  )
}

export function SidebarConversations({
  conversations,
  currentConversationId,
  onArchiveConversation,
  onDeleteConversation,
  onOpenConversation,
  onRenameConversation,
  onRestoreConversation,
  projects
}: SidebarConversationsProps): React.JSX.Element {
  const actions = useConversationActions({
    onArchiveConversation,
    onDeleteConversation,
    onOpenConversation,
    onRenameConversation,
    onRestoreConversation
  })
  const { reply, request } = useSettings()
  const grouped = reply.settings['sidebar.groupByProject']
  const groups = useExpandedRows('sidebar-conversation-groups')
  const seen = useSeenMessages(conversations, currentConversationId)
  const unsent = useUnsentConversations()
  const [filter, setFilter] = useState<ConversationFilter | null>(null)
  const [filteredCollapsed, setFilteredCollapsed] = useState<string[]>([])
  const sorted = useMemo(() => sortConversations(conversations), [conversations])
  const visible = useMemo(() => filterConversations(sorted, filter, seen), [sorted, filter, seen])
  const projectsById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])
  const handleFilter = (next: ConversationFilter | null): void => {
    setFilter(next)
    setFilteredCollapsed([])
  }
  const toggleFilteredGroup = (projectId: string, expanded: boolean): void =>
    setFilteredCollapsed((current) =>
      expanded ? current.filter((id) => id !== projectId) : [...current, projectId]
    )
  const renderRow = (conversation: ConversationSummary): React.JSX.Element => (
    <ConversationRow
      conversation={conversation}
      grouped={grouped}
      key={conversation.id}
      {...actions}
      project={projectsById.get(conversation.projectId ?? '')}
      selected={currentConversationId === conversation.id}
      seen={seen[conversation.id]}
      unsent={unsent.has(conversation.id)}
    />
  )
  return (
    <section aria-label="Conversations" className="min-h-0 overflow-x-hidden overflow-y-auto">
      <ConversationsHeader
        filter={filter}
        grouped={grouped}
        onFilter={handleFilter}
        onGroup={(value) =>
          void request({ action: 'patch', patch: { 'sidebar.groupByProject': value } })
        }
      />
      <ConversationList
        filter={filter}
        filteredCollapsed={filteredCollapsed}
        grouped={grouped}
        groups={groups}
        onClearFilter={() => handleFilter(null)}
        onToggleFilteredGroup={toggleFilteredGroup}
        projects={projects}
        renderRow={renderRow}
        seen={seen}
        visible={visible}
      />
    </section>
  )
}
