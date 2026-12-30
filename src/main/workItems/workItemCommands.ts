import { assertUnchanged } from '../EditConflict.ts'
import { UserFacingError } from '../UserFacingError.ts'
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
import type { PersistedAppState } from '../persistence/PersistenceService.ts'

// Checks and pushes can outlive a Conversation Turn. Track only live operations.
const busyItems = new Map<string, number>()
export async function trackWorkItemOperation<T>(
  id: string,
  operation: () => Promise<T>
): Promise<T> {
  busyItems.set(id, (busyItems.get(id) ?? 0) + 1)
  try {
    return await operation()
  } finally {
    const remaining = (busyItems.get(id) ?? 1) - 1
    if (remaining) busyItems.set(id, remaining)
    else busyItems.delete(id)
  }
}

type WorkItemCommand = Extract<
  ProjectRequest,
  {
    action:
      | 'archiveWorkItem'
      | 'restoreWorkItem'
      | 'createWorkItem'
      | 'editWorkItem'
      | 'deleteWorkItem'
      | 'moveWorkItem'
  }
>
type Command<Action extends WorkItemCommand['action']> = Extract<
  WorkItemCommand,
  { action: Action }
>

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

/** Applies the user's change of a Work Item to the saved state, or throws why it is refused. */
export function applyWorkItemCommand(
  command: WorkItemCommand,
  state: PersistedAppState
): PersistedAppState {
  if (command.action === 'createWorkItem') return createWorkItem(command, state)
  const item = state.workItems.find(({ id }) => id === command.workItemId)
  if (!item) throw new UserFacingError('Work Item was not found.')
  switch (command.action) {
    case 'archiveWorkItem':
      if (item.archivedAt) throw new UserFacingError('Work Item is already archived.')
      assertCanArchive(item, state)
      return replaceItem(state, { ...item, archivedAt: new Date().toISOString() })
    case 'restoreWorkItem':
      return replaceItem(state, restoreItem(item, state, command.undo))
    case 'editWorkItem':
      return editWorkItem(command, item, state)
    case 'deleteWorkItem':
      return deleteWorkItem(item, state)
    case 'moveWorkItem':
      return moveWorkItem(command, item, state)
  }
}

function replaceItem(state: PersistedAppState, changed: WorkItemData): PersistedAppState {
  return {
    ...state,
    workItems: state.workItems.map((item) => (item.id === changed.id ? changed : item))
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

function createWorkItem(
  command: Command<'createWorkItem'>,
  state: PersistedAppState
): PersistedAppState {
  if (!state.projects.some(({ id }) => id === command.projectId))
    throw new UserFacingError('Project was not found.')
  const lifecycle = command.assistanceMode ? 'draft' : command.lifecycleState
  const { projectId, name, description, assistanceMode } = command
  const ordering = nextOrdering(lifecyclePeers(state, projectId, lifecycle))
  const workItem = newWorkItem(
    { projectId, name, description, assistanceMode, ordering },
    'Work Item created.'
  )
  if (lifecycle !== 'draft') workItem.timeline.push(createWorkItemTimelineEntry(movedTo[lifecycle]))
  return { ...state, workItems: [...state.workItems, workItem] }
}

function editWorkItem(
  command: Command<'editWorkItem'>,
  item: WorkItemData,
  state: PersistedAppState
): PersistedAppState {
  const { name = item.name, description = item.description } = command
  if (item.name !== name || item.description !== description) {
    if (
      item.clickUpPublication?.state === 'uncertain' ||
      item.githubIssuePublication?.state === 'uncertain'
    )
      throw new UserFacingError(
        'Reconcile the uncertain tracker publication before changing this Work Item.'
      )
    if (item.externalTask)
      throw new UserFacingError('Edit shared content through the external task controls.')
  }
  const { assistanceMode } = command
  assertUnchanged(
    { name: item.name, description: item.description, assistanceMode: item.assistanceMode },
    { name, description, assistanceMode },
    command.base
  )
  return replaceItem(state, {
    ...item,
    name,
    description,
    assistanceMode:
      lifecycleOf(item) === 'draft'
        ? (command.assistanceMode ?? item.assistanceMode)
        : item.assistanceMode
  })
}

export function assertCanArchive(item: WorkItemData, state: PersistedAppState): void {
  if (
    busyItems.has(item.id) ||
    isPlanningEstimatePending(item) ||
    [...item.implementationRuns, ...item.reviewRuns].some(
      ({ status }) => status === 'starting' || status === 'active'
    ) ||
    state.conversations.some(
      ({ workItemId, turns }) => workItemId === item.id && isConversationTurnActive(turns.at(-1))
    )
  )
    throw new UserFacingError('Stop the agent first')
}

export function restoreItem(
  item: WorkItemData,
  state: PersistedAppState,
  undo = false
): WorkItemData {
  if (!item.archivedAt) return item
  const ordering = undo
    ? item.ordering
    : nextOrdering(
        lifecyclePeers(state, item.projectId, lifecycleOf(item)).filter((peer) => !peer.archivedAt)
      )
  const restored = { ...item, ordering }
  delete restored.archivedAt
  return restored
}

function deleteWorkItem(item: WorkItemData, state: PersistedAppState): PersistedAppState {
  if (state.workItems.some((other) => other.executionInput?.blockerWorkItemIds.includes(item.id)))
    throw new UserFacingError(
      'This Work Item is a required code prerequisite. Review its dependent work before deleting it.'
    )
  if (
    [...item.implementationRuns, ...item.reviewRuns].some(
      ({ status }) => status === 'starting' || status === 'active'
    )
  )
    throw new UserFacingError('Stop the active Run first.')
  if (
    isPlanningEstimatePending(item) ||
    state.conversations.some(
      ({ workItemId, turns }) => workItemId === item.id && isConversationTurnActive(turns.at(-1))
    )
  )
    throw new UserFacingError('Stop the active planning conversation first.')
  return {
    ...state,
    workItems: state.workItems.filter(({ id }) => id !== item.id),
    conversations: state.conversations.filter(({ workItemId }) => workItemId !== item.id)
  }
}

function moveWorkItem(
  command: Command<'moveWorkItem'>,
  moved: WorkItemData,
  state: PersistedAppState
): PersistedAppState {
  const columns = Object.values(command.itemOrder)
  const ordering = new Map(columns.flatMap((ids) => ids.map((id, index) => [id, index] as const)))
  const visible = state.workItems.filter(
    ({ projectId, archivedAt }) => projectId === moved.projectId && !archivedAt
  )
  if (
    moved.archivedAt ||
    columns.flat().length !== visible.length ||
    ordering.size !== visible.length ||
    visible.some(({ id }) => !ordering.has(id))
  )
    throw new UserFacingError('Invalid Work Item ordering.')
  if (moved.assistanceMode)
    throw new UserFacingError('Assisted Work Items cannot be moved manually.')
  const timeline =
    lifecycleOf(moved) === command.lifecycleState
      ? moved.timeline
      : [...moved.timeline, createWorkItemTimelineEntry(movedTo[command.lifecycleState])]
  return {
    ...state,
    workItems: state.workItems.map((item) => ({
      ...item,
      ...(item.id === moved.id ? { timeline } : {}),
      ordering: ordering.get(item.id) ?? item.ordering
    }))
  }
}
