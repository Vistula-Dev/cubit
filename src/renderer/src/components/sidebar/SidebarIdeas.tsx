import { savedFlag, savedIds } from '../../utils/savedValues'
import { ActionIcon, Button, Group, Text, Tooltip } from '@mantine/core'
import {
  CaretDownIcon,
  CaretRightIcon,
  ClockIcon,
  FoldersIcon,
  LightbulbIcon,
  PlusIcon
} from '@phosphor-icons/react'
import { useMemo } from 'react'
import type { Conversation } from '../../../../shared/conversations'
import type { Idea } from '../../../../shared/ideas'
import type { Project } from '../../../../shared/projects'
import { useSavedState } from '../../utils/useSavedState'
import { NavigationRow } from './SidebarNavigationRow'
import { SidebarModeButton } from './SidebarModeButton'
import {
  sidebarIdeaEntries,
  sidebarIdeaGroups,
  type SidebarIdeaEntry,
  type SidebarIdeaGroup
} from '../ideas/ideaNavigation'

export interface SidebarIdeasProps {
  ideas: Idea[]
  ideaConversations: Conversation[]
  projects: Project[]
  currentIdeaId: string | null
  ideasSelected: boolean
  onOpenIdea: (idea: Idea, permanent?: boolean) => void
  onOpenIdeas: () => void
}

function IdeaRow({
  entry,
  grouped,
  ...props
}: SidebarIdeasProps & { entry: SidebarIdeaEntry; grouped: boolean }): React.JSX.Element {
  return (
    <NavigationRow
      label={entry.idea.title}
      description={grouped ? undefined : (entry.project?.name ?? 'Personal')}
      content={{ kind: 'idea', entityId: entry.idea.id }}
      depth={grouped ? 1 : 0}
      selected={props.currentIdeaId === entry.idea.id}
      onClick={(permanent) => props.onOpenIdea(entry.idea, permanent)}
    >
      <LightbulbIcon aria-hidden className="shrink-0" size={14} />
    </NavigationRow>
  )
}

function IdeaGroup({
  group,
  open,
  onToggle,
  ...props
}: SidebarIdeasProps & {
  group: SidebarIdeaGroup
  open: boolean
  onToggle: () => void
}): React.JSX.Element {
  return (
    <div>
      <NavigationRow
        label={group.name}
        expanded={open}
        onClick={onToggle}
        onToggle={(next) => {
          if (next !== open) onToggle()
        }}
        end={
          <Text aria-hidden size="xs" className="!text-foreground-secondary">
            {group.entries.length}
          </Text>
        }
      >
        {open ? <CaretDownIcon aria-hidden size={12} /> : <CaretRightIcon aria-hidden size={12} />}
      </NavigationRow>
      {open &&
        group.entries.map((entry) => (
          <IdeaRow key={entry.idea.id} {...props} entry={entry} grouped />
        ))}
    </div>
  )
}

function IdeasHeading({
  grouped,
  setGrouped,
  ...props
}: SidebarIdeasProps & {
  grouped: boolean
  setGrouped: (value: boolean) => void
}): React.JSX.Element {
  return (
    <Group justify="space-between" pl="xs" py={4} wrap="nowrap">
      <Text fw={600} size="sm">
        Ideas
      </Text>
      <Group gap={2} wrap="nowrap">
        <SidebarModeButton
          icon={<ClockIcon aria-hidden size={16} />}
          label="Recent Ideas"
          onClick={() => setGrouped(false)}
          selected={!grouped}
        />
        <SidebarModeButton
          icon={<FoldersIcon aria-hidden size={16} />}
          label="Ideas by project"
          onClick={() => setGrouped(true)}
          selected={grouped}
        />
        <Tooltip label="New Idea">
          <ActionIcon
            className="sidebar-button"
            aria-label="New Idea"
            variant="subtle"
            onClick={props.onOpenIdeas}
          >
            <PlusIcon aria-hidden size={16} />
          </ActionIcon>
        </Tooltip>
      </Group>
    </Group>
  )
}

function IdeasList(props: SidebarIdeasProps & { grouped: boolean }): React.JSX.Element {
  const [collapsed, setCollapsed] = useSavedState('sidebar-idea-collapsed-groups', savedIds, [])
  const entries = useMemo(
    () => sidebarIdeaEntries(props.ideas, props.projects, props.ideaConversations),
    [props.ideas, props.projects, props.ideaConversations]
  )
  return (
    <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
      {!entries.length && (
        <Text size="xs" px="xs" pb="sm" className="!text-foreground-secondary">
          Start an Idea to explore a change.
        </Text>
      )}
      {props.grouped
        ? sidebarIdeaGroups(entries).map((group) => (
            <IdeaGroup
              key={group.id}
              {...props}
              group={group}
              open={!collapsed.includes(group.id)}
              onToggle={() =>
                setCollapsed((current) =>
                  current.includes(group.id)
                    ? current.filter((id) => id !== group.id)
                    : [...current, group.id]
                )
              }
            />
          ))
        : entries.map((entry) => (
            <IdeaRow key={entry.idea.id} {...props} entry={entry} grouped={false} />
          ))}
    </div>
  )
}

export function SidebarIdeas(props: SidebarIdeasProps): React.JSX.Element {
  const [grouped, setGrouped] = useSavedState('sidebar-ideas-grouped', savedFlag, false)
  return (
    <section aria-label="Ideas" className="flex min-h-0 flex-col">
      <IdeasHeading {...props} grouped={grouped} setGrouped={setGrouped} />
      <Button
        aria-current={props.ideasSelected ? 'page' : undefined}
        className="sidebar-button shrink-0 self-center"
        onClick={props.onOpenIdeas}
        size="compact-sm"
        variant="subtle"
      >
        All Ideas
      </Button>
      <IdeasList {...props} grouped={grouped} />
    </section>
  )
}
