import { IconButton } from '../IconButton'
import { z } from 'zod'
import { ActionIcon, Group, Menu, Text, Tooltip } from '@mantine/core'
import {
  CaretDownIcon,
  CaretRightIcon,
  ChatCircleTextIcon,
  ClockIcon,
  DotsThreeIcon,
  FoldersIcon,
  GearSixIcon,
  WarningCircleIcon
} from '@phosphor-icons/react'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ConversationSummary } from '../../../../shared/conversations'
import type { Project } from '../../../../shared/projects'
import { useSavedState } from '../../utils/useSavedState'
import { useSettings } from '../workbench/useSettings'
import { NavigationRow } from './SidebarNavigationRow'
import {
  avatarTextColor,
  getConversationState,
  latestMessage,
  type SidebarConversationState
} from './sidebarState'
import { useExpandedRows } from './useExpandedRows'
import { conversationPurposeColor } from '../../models/kanban'

const savedMessagesSchema = z.record(z.string(), z.string())

export interface SidebarConversationsProps {
  conversations: ConversationSummary[]
  currentConversationId: string | null
  onDeleteConversation: (conversation: ConversationSummary) => void
  onOpenConversation: (conversation: ConversationSummary, permanent?: boolean) => void
  onRenameConversation: (conversation: ConversationSummary) => void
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
          <WarningCircleIcon aria-hidden className="text-danger" size={14} />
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

function ConversationPurpose({
  purpose
}: {
  purpose: ConversationSummary['purpose']
}): React.JSX.Element {
  return (
    <Tooltip label={purpose} classNames={{ tooltip: '!bg-background !text-foreground' }}>
      <span
        role="img"
        aria-label={`Conversation purpose: ${purpose}`}
        className="flex size-4 shrink-0 items-center justify-center"
      >
        <span
          className="size-2.5 rounded-full"
          style={{ backgroundColor: conversationPurposeColor(purpose) }}
        />
      </span>
    </Tooltip>
  )
}

interface ConversationMenuProps {
  conversation: ConversationSummary
  onDelete: (conversation: ConversationSummary) => void
  onRename: (conversation: ConversationSummary) => void
}

/** Mounts its menu on first use, because the sidebar can list many Conversations. */
function ConversationMenu({
  conversation,
  onDelete,
  onRename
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
}

const ConversationRow = memo(function ConversationRow({
  conversation,
  grouped,
  onDelete,
  onOpen,
  onRename,
  project,
  selected,
  seen
}: ConversationRowProps): React.JSX.Element {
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
        state || conversation.workItemId ? (
          <>
            <ConversationStatus state={state} />
            {conversation.workItemId && <ConversationPurpose purpose={conversation.purpose} />}
          </>
        ) : undefined
      }
      label={conversation.title}
      onClick={(permanent) => onOpen(conversation, permanent)}
      selected={selected}
      trailing={
        <ConversationMenu conversation={conversation} onDelete={onDelete} onRename={onRename} />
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
})

interface ConversationGroupProps {
  project: Project
  expanded: boolean
  onExpand: (expanded: boolean) => void
  children: React.ReactNode
}

function ConversationGroup({
  project,
  expanded,
  onExpand,
  children
}: ConversationGroupProps): React.JSX.Element {
  return (
    <div>
      <NavigationRow
        expanded={expanded}
        label={project.name}
        onClick={() => onExpand(!expanded)}
        onToggle={onExpand}
      >
        <span className="shrink-0">
          {expanded ? <CaretDownIcon size={12} /> : <CaretRightIcon size={12} />}
        </span>
      </NavigationRow>
      {expanded && children}
    </div>
  )
}

function ConversationsHeader({
  grouped,
  onGroup
}: {
  grouped: boolean
  onGroup: (grouped: boolean) => void
}): React.JSX.Element {
  return (
    <Group justify="space-between" pl="xs" py={4} wrap="nowrap">
      <Text fw={600} size="sm">
        Conversations
      </Text>
      <Group gap={2} wrap="nowrap">
        <IconButton
          icon={<ClockIcon aria-hidden size={16} />}
          label="Recent conversations"
          onClick={() => onGroup(false)}
          aria-pressed={!grouped}
        />
        <IconButton
          icon={<FoldersIcon aria-hidden size={16} />}
          label="Grouped conversations"
          onClick={() => onGroup(true)}
          aria-pressed={grouped}
        />
      </Group>
    </Group>
  )
}

/** Remembers the last message read in each Conversation; the open one is always read. */
function useSeenMessages(
  conversations: ConversationSummary[],
  currentId: string | null
): Record<string, string> {
  const [seen, setSeen] = useSavedState('sidebar-seen-messages', savedMessagesSchema, {})
  useEffect(() => {
    const current = conversations.find(({ id }) => id === currentId)
    const message = current && latestMessage(current)
    if (current && message && seen[current.id] !== message)
      setSeen((value) => ({ ...value, [current.id]: message }))
  }, [conversations, currentId, seen, setSeen])
  return seen
}

export function SidebarConversations({
  conversations,
  currentConversationId,
  onDeleteConversation,
  onOpenConversation,
  onRenameConversation,
  projects
}: SidebarConversationsProps): React.JSX.Element {
  const callbacks = useRef({ onDeleteConversation, onOpenConversation, onRenameConversation })
  useLayoutEffect(() => {
    callbacks.current = { onDeleteConversation, onOpenConversation, onRenameConversation }
  }, [onDeleteConversation, onOpenConversation, onRenameConversation])
  const actions = useMemo(
    () => ({
      onDelete: (conversation: ConversationSummary) =>
        callbacks.current.onDeleteConversation(conversation),
      onOpen: (conversation: ConversationSummary, permanent?: boolean) =>
        callbacks.current.onOpenConversation(conversation, permanent),
      onRename: (conversation: ConversationSummary) =>
        callbacks.current.onRenameConversation(conversation)
    }),
    []
  )
  const { reply, request } = useSettings()
  const grouped = reply.settings['sidebar.groupByProject']
  const groups = useExpandedRows('sidebar-conversation-groups')
  const seen = useSeenMessages(conversations, currentConversationId)
  const sorted = useMemo(
    () => [...conversations].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [conversations]
  )
  const projectsById = useMemo(
    () => new Map(projects.map((project) => [project.id, project])),
    [projects]
  )
  const row = (conversation: ConversationSummary): React.JSX.Element => (
    <ConversationRow
      conversation={conversation}
      grouped={grouped}
      key={conversation.id}
      {...actions}
      project={projectsById.get(conversation.projectId ?? '')}
      selected={currentConversationId === conversation.id}
      seen={seen[conversation.id]}
    />
  )
  return (
    <section aria-label="Conversations" className="min-h-0 overflow-x-hidden overflow-y-auto">
      <ConversationsHeader
        grouped={grouped}
        onGroup={(value) =>
          void request({ action: 'patch', patch: { 'sidebar.groupByProject': value } })
        }
      />
      {grouped
        ? projects.map((project) => (
            <ConversationGroup
              key={project.id}
              project={project}
              expanded={groups.has(project.id)}
              onExpand={(expanded) => groups.set(project.id, expanded)}
            >
              {sorted.filter(({ projectId }) => projectId === project.id).map(row)}
            </ConversationGroup>
          ))
        : sorted.map(row)}
    </section>
  )
}
