import { randomUUID } from 'node:crypto'
import { isConversationTurnActive } from '../../shared/conversations.ts'
import { isPlanningEstimatePending } from '../../shared/workItems/planning.ts'
import type { ProjectRequest, WorkItemData } from '../../shared/projects.ts'
import {
  getWorkItemLifecycle,
  type WorkItemLifecycle
} from '../../shared/workItems/workItemLifecycle.ts'
import {
  createWorkItemTimelineEntry,
  type WorkItemTimelineEntryInput
} from '../../shared/workItems/workItemTimeline.ts'
import type { PersistedAppState, PersistenceResult } from '../persistence/PersistenceService.ts'
import { rejectChange } from '../persistence/SavedState.ts'

type WorkItemCommand = Extract<
  ProjectRequest,
  {
    action: 'createWorkItem' | 'editWorkItem' | 'deleteWorkItem' | 'resetWorkItem' | 'moveWorkItem'
  }
>
type Command<Action extends WorkItemCommand['action']> = Extract<
  WorkItemCommand,
  { action: Action }
>
type StateChange = PersistenceResult<PersistedAppState>

const movedTo: Record<WorkItemLifecycle, WorkItemTimelineEntryInput> = {
  draft: { type: 'moved_to_draft', description: 'Moved to Draft.' },
  planning: { type: 'moved_to_planning', description: 'Moved to Planning.' },
  implementing: { type: 'moved_to_implementing', description: 'Moved to Implementing.' },
  review: { type: 'moved_to_review', description: 'Moved to Review.' },
  completed: { type: 'moved_to_complete', description: 'Moved to Complete.' }
}

function lifecycleOf(item: WorkItemData): WorkItemLifecycle {
  return getWorkItemLifecycle(item.timeline, item.implementationRuns)
}

type NewWorkItem = Pick<
  WorkItemData,
  'projectId' | 'name' | 'description' | 'assistanceMode' | 'ordering'
> &
  Partial<Omit<WorkItemData, 'timeline'>>

/** A Work Item on which nothing has happened yet. `created` says where it came from. */
export function newWorkItem(fields: NewWorkItem, created: string): WorkItemData {
  return {
    id: randomUUID(),
    timeline: [createWorkItemTimelineEntry({ type: 'work_item_created', description: created })],
    promotion: null,
    manualPlanningResult: null,
    workspace: null,
    implementationRuns: [],
    reviewRuns: [],
    ...fields
  }
}

/** The position after the last of the given Work Items. */
export function nextOrdering(items: Pick<WorkItemData, 'ordering'>[]): number {
  return Math.max(-1, ...items.map(({ ordering }) => ordering)) + 1
}

/** Applies the user's change of a Work Item to the saved state, or says why it is refused. */
export function applyWorkItemCommand(
  command: WorkItemCommand,
  state: PersistedAppState
): StateChange {
  if (command.action === 'createWorkItem') return createWorkItem(command, state)
  const item = state.workItems.find(({ id }) => id === command.workItemId)
  if (!item) return rejectChange('Work Item was not found.')
  switch (command.action) {
    case 'editWorkItem':
      return editWorkItem(command, item, state)
    case 'deleteWorkItem':
      return deleteWorkItem(item, state)
    case 'resetWorkItem':
      return resetWorkItem(item, state)
    case 'moveWorkItem':
      return moveWorkItem(command, item, state)
  }
}

function replaceItem(state: PersistedAppState, changed: WorkItemData): StateChange {
  return {
    ok: true,
    value: {
      ...state,
      workItems: state.workItems.map((item) => (item.id === changed.id ? changed : item))
    }
  }
}

function lifecyclePeers(
  state: PersistedAppState,
  project: string,
  lifecycle: WorkItemLifecycle
): WorkItemData[] {
  return state.workItems.filter(
    (item) => item.projectId === project && lifecycleOf(item) === lifecycle
  )
}

function createWorkItem(command: Command<'createWorkItem'>, state: PersistedAppState): StateChange {
  if (!state.projects.some(({ id }) => id === command.projectId))
    return rejectChange('Project was not found.')
  const lifecycle = command.assistanceMode ? 'draft' : command.lifecycleState
  const { projectId, name, description, assistanceMode } = command
  const ordering = nextOrdering(lifecyclePeers(state, projectId, lifecycle))
  const workItem = newWorkItem(
    { projectId, name, description, assistanceMode, ordering },
    'Work Item created.'
  )
  if (lifecycle !== 'draft') workItem.timeline.push(createWorkItemTimelineEntry(movedTo[lifecycle]))
  return { ok: true, value: { ...state, workItems: [...state.workItems, workItem] } }
}

function editWorkItem(
  command: Command<'editWorkItem'>,
  item: WorkItemData,
  state: PersistedAppState
): StateChange {
  if (item.name !== command.name || item.description !== command.description) {
    if (
      item.clickUpPublication?.state === 'uncertain' ||
      item.githubIssuePublication?.state === 'uncertain'
    )
      return rejectChange(
        'Reconcile the uncertain tracker publication before changing this Work Item.'
      )
    if (item.externalTask)
      return rejectChange('Edit shared content through the external task controls.')
  }
  return replaceItem(state, {
    ...item,
    name: command.name,
    description: command.description,
    assistanceMode: lifecycleOf(item) === 'draft' ? command.assistanceMode : item.assistanceMode
  })
}

function deleteWorkItem(item: WorkItemData, state: PersistedAppState): StateChange {
  if (state.workItems.some((other) => other.executionInput?.blockerWorkItemIds.includes(item.id)))
    return rejectChange(
      'This Work Item is a required code prerequisite. Review its dependent work before deleting it.'
    )
  if (
    [...item.implementationRuns, ...item.reviewRuns].some(
      ({ status }) => status === 'starting' || status === 'active'
    )
  )
    return rejectChange('Stop the active Run first.')
  if (
    isPlanningEstimatePending(item) ||
    state.conversations.some(
      ({ workItemId, turns }) => workItemId === item.id && isConversationTurnActive(turns.at(-1))
    )
  )
    return rejectChange('Stop the active planning conversation first.')
  return {
    ok: true,
    value: {
      ...state,
      workItems: state.workItems.filter(({ id }) => id !== item.id),
      conversations: state.conversations.filter(({ workItemId }) => workItemId !== item.id)
    }
  }
}

function resetWorkItem(item: WorkItemData, state: PersistedAppState): StateChange {
  if (lifecycleOf(item) === 'draft') return rejectChange('Work Item is already in Draft.')
  return replaceItem(state, {
    ...item,
    ordering: nextOrdering(lifecyclePeers(state, item.projectId, 'draft')),
    timeline: [
      ...item.timeline,
      createWorkItemTimelineEntry({ type: 'moved_to_draft', description: 'Reset to Draft.' })
    ]
  })
}

function moveWorkItem(
  command: Command<'moveWorkItem'>,
  moved: WorkItemData,
  state: PersistedAppState
): StateChange {
  const columns = Object.values(command.itemOrder)
  const ordering = new Map(columns.flatMap((ids) => ids.map((id, index) => [id, index] as const)))
  const visible = state.workItems.filter(
    ({ projectId, externalTask }) => projectId === moved.projectId && !externalTask?.archived
  )
  if (
    columns.flat().length !== visible.length ||
    ordering.size !== visible.length ||
    visible.some(({ id }) => !ordering.has(id))
  )
    return rejectChange('Invalid Work Item ordering.')
  if (moved.assistanceMode) return rejectChange('Assisted Work Items cannot be moved manually.')
  const timeline =
    lifecycleOf(moved) === command.lifecycleState
      ? moved.timeline
      : [...moved.timeline, createWorkItemTimelineEntry(movedTo[command.lifecycleState])]
  return {
    ok: true,
    value: {
      ...state,
      workItems: state.workItems.map((item) => ({
        ...item,
        ...(item.id === moved.id ? { timeline } : {}),
        ordering: ordering.get(item.id) ?? item.ordering
      }))
    }
  }
}
