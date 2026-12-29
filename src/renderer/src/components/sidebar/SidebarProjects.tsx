import { Text } from '@mantine/core'
import { CaretDownIcon, CaretRightIcon } from '@phosphor-icons/react'
import type { Project } from '../../../../shared/projects'
import type { WorkItem } from '../../models/WorkItem'
import { NavigationRow } from './SidebarNavigationRow'
import { useExpandedRows } from './useExpandedRows'
import { WorkItemStage } from '../workItems/WorkItemStage'

export interface SidebarProjectsProps {
  currentConversationId: string | null
  currentProjectId: string | null
  currentWorkItemId: string | null
  onOpenProject: (project: Project, permanent?: boolean) => void
  onOpenWorkItem: (workItem: WorkItem, permanent?: boolean) => void
  projects: Project[]
  workItems: WorkItem[]
}

function ProjectRow({
  project,
  expanded,
  onExpand,
  ...props
}: SidebarProjectsProps & {
  project: Project
  expanded: boolean
  onExpand: (expanded: boolean) => void
}): React.JSX.Element {
  return (
    <NavigationRow
      depth={0}
      content={{ kind: 'project', entityId: project.id }}
      expanded={expanded}
      label={project.name}
      onClick={(permanent) => props.onOpenProject(project, permanent)}
      onToggle={onExpand}
      selected={
        props.currentProjectId === project.id &&
        !props.currentWorkItemId &&
        !props.currentConversationId
      }
      trailing={
        <button
          aria-label={`${expanded ? 'Collapse' : 'Expand'} ${project.name}`}
          className="sidebar-button rounded-sm px-1"
          onClick={() => onExpand(!expanded)}
          type="button"
        >
          {expanded ? <CaretDownIcon size={12} /> : <CaretRightIcon size={12} />}
        </button>
      }
    />
  )
}

export function SidebarProjects(props: SidebarProjectsProps): React.JSX.Element {
  const groups = useExpandedRows('sidebar-project-groups')
  return (
    <section aria-label="Projects" className="min-h-0 overflow-x-hidden overflow-y-auto">
      <Text fw={600} px="xs" py={4} size="sm">
        Projects
      </Text>
      {props.projects.map((project) => (
        <div key={project.id}>
          <ProjectRow
            {...props}
            project={project}
            expanded={groups.has(project.id)}
            onExpand={(expanded) => groups.set(project.id, expanded)}
          />
          {groups.has(project.id) &&
            props.workItems
              .filter(({ projectId, archivedAt }) => projectId === project.id && !archivedAt)
              .map((item) => (
                <NavigationRow
                  depth={1}
                  content={{ kind: 'workItem', entityId: item.id }}
                  end={<WorkItemStage workItem={item} />}
                  key={item.id}
                  label={item.name}
                  onClick={(permanent) => props.onOpenWorkItem(item, permanent)}
                  selected={props.currentWorkItemId === item.id}
                />
              ))}
        </div>
      ))}
    </section>
  )
}
