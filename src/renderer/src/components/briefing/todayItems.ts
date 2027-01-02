import type { ConversationSummary } from '../../../../shared/conversations.ts'
import { taskDate } from '../../../../shared/integrations/taskSources/date.ts'
import { getReviewChecks } from '../../../../shared/workItems/review.ts'
import {
  getCurrentWorkItemTimeline,
  type WorkItemTimelineEntry
} from '../../../../shared/workItems/workItemTimeline.ts'
import { getKanbanColumn } from '../../models/kanban.ts'
import type { WorkItem } from '../../models/WorkItem.ts'
import {
  ideaIdsByConversation,
  inboxEntryLink,
  inboxEntryState,
  inboxEntrySubject
} from '../inbox/inboxEntry.ts'
import {
  conversationTab,
  workItemTab,
  type BriefingItem,
  type BriefingRecords
} from './briefingItem.ts'
import { openStoppedRun, stageConversation, stoppedRunItem } from './runFailures.ts'

/** Something that keeps a Work Item from going on, until it is settled. */
interface Blocker {
  item: BriefingItem
  /** The Conversation that holds the failure, if it is not a check. */
  conversationId?: string
}

/** Entries that say how far planning got. Each one settles an earlier failure. */
const planningProgress: ReadonlySet<WorkItemTimelineEntry['type']> = new Set([
  'moved_to_planning',
  'planning_requested',
  'planning_started',
  'planning_failed',
  'implementation_plan_requested',
  'implementation_plan_ready',
  'implementation_plan_accepted',
  'implementation_plan_rejected'
])

function attentionItems({ attention, workItems, ideas }: BriefingRecords): BriefingItem[] {
  const ideasByConversation = ideaIdsByConversation(ideas)
  const names = {
    workItems: new Map(workItems.map(({ id, name }) => [id, name])),
    ideas: new Map(ideas.map(({ id, title }) => [id, title]))
  }
  return attention.map((entry) => {
    const state = inboxEntryState(entry)
    return {
      id: entry.id,
      kind:
        state === 'waitingForPermission' ? 'permission' : state === 'failed' ? 'failed' : 'waiting',
      projectId: entry.projectId,
      title: inboxEntrySubject(entry, names),
      detail: entry.reason,
      since: entry.since,
      link: inboxEntryLink(entry, ideasByConversation)
    }
  })
}

function checkBlocker(workItem: WorkItem): Blocker | null {
  // Work that went back to an earlier stage gets new checks at its next Review.
  if (workItem.lifecycleState !== 'review') return null
  const failed = getReviewChecks(getCurrentWorkItemTimeline(workItem.timeline)).flatMap(
    ({ result }) => (result?.outcome === 'fail' || result?.outcome === 'timeout' ? [result] : [])
  )
  if (!failed.length) return null
  const { checkId, finishedAt } = failed[0]
  return {
    item: {
      id: `checks:${workItem.id}`,
      kind: 'failed',
      projectId: workItem.projectId,
      title: workItem.name,
      detail: failed
        .map(({ name, outcome }) => `${name} ${outcome === 'timeout' ? 'timed out' : 'failed'}`)
        .join(', '),
      since: finishedAt,
      link: { kind: 'place', place: { kind: 'check', workItemId: workItem.id, checkId } }
    }
  }
}

function runBlocker(workItem: WorkItem, conversations: ConversationSummary[]): Blocker | null {
  const stopped = openStoppedRun(workItem)
  if (!stopped) return null
  const conversation = stageConversation(workItem, stopped.stage, conversations)
  return {
    item: stoppedRunItem(stopped, workItem, conversation),
    conversationId: conversation?.id
  }
}

/** Planning has no Runs. Its Conversation or the timeline tells whether it stopped. */
function planningBlocker(workItem: WorkItem, conversations: ConversationSummary[]): Blocker | null {
  if (workItem.lifecycleState !== 'planning') return null
  const conversation = conversations.find(
    ({ workItemId, purpose }) =>
      workItemId === workItem.id && purpose !== 'implementation' && purpose !== 'review'
  )
  const status = conversation?.status
  if (status === 'active' || status === 'starting') return null
  const last = getCurrentWorkItemTimeline(workItem.timeline).findLast(({ type }) =>
    planningProgress.has(type)
  )
  const interrupted = status === 'interrupted'
  const stopped = interrupted || status === 'failed'
  if (!stopped && last?.type !== 'planning_failed') return null
  return {
    item: {
      id: `planning:${workItem.id}`,
      kind: 'failed',
      projectId: workItem.projectId,
      title: workItem.name,
      detail: interrupted ? 'Planning was interrupted' : 'Planning failed',
      since: (stopped ? conversation?.updatedAt : last?.timestamp) ?? null,
      link: conversation ? conversationTab(conversation) : workItemTab(workItem.id)
    },
    conversationId: conversation?.id
  }
}

/** Blockers that the Inbox list does not already contain. */
function blockerItems(workItem: WorkItem, records: BriefingRecords): BriefingItem[] {
  const { conversations, attention } = records
  const listed = ({ conversationId }: Blocker): boolean =>
    attention.some(({ kind, source }) =>
      conversationId
        ? kind !== 'permission' && source.conversationId === conversationId
        : source.workItemId === workItem.id && !!source.checkId
    )
  return [
    checkBlocker(workItem),
    runBlocker(workItem, conversations),
    planningBlocker(workItem, conversations)
  ].flatMap((blocker) => (blocker && !listed(blocker) ? [blocker.item] : []))
}

function dueItem(workItem: WorkItem, today: string): BriefingItem | null {
  const dueDay = taskDate(workItem.externalTask?.dueDate)
  if (!dueDay || dueDay > today) return null
  const due = dueDay === today ? 'Due today' : `Overdue since ${dueDay}`
  return {
    id: `due:${workItem.id}`,
    kind: 'due',
    projectId: workItem.projectId,
    title: workItem.name,
    detail: `${due} · ${getKanbanColumn(workItem.lifecycleState).name}`,
    since: null,
    link: workItemTab(workItem.id)
  }
}

function currentItem(workItem: WorkItem, working: boolean): BriefingItem | null {
  if (workItem.lifecycleState === 'draft' && !working) return null
  const { name } = getKanbanColumn(workItem.lifecycleState)
  return {
    id: `current:${workItem.id}`,
    kind: working ? 'working' : 'current',
    projectId: workItem.projectId,
    title: workItem.name,
    detail: working ? `${name} · Agent working` : name,
    since: null,
    link: workItemTab(workItem.id)
  }
}

/** What Work Items ask for today: an action or a due task, or else that they are being worked on. */
function workItemItems(records: BriefingRecords, today: string): BriefingItem[] {
  const open = records.workItems.filter(
    ({ archivedAt, lifecycleState }) => !archivedAt && lifecycleState !== 'completed'
  )
  const blockers = new Map(open.map((item) => [item.id, blockerItems(item, records)]))
  const due = new Map(open.map((item) => [item.id, dueItem(item, today)]))
  const current = open.filter(
    ({ id }) =>
      !blockers.get(id)?.length &&
      !due.get(id) &&
      !records.attention.some(({ source }) => source.workItemId === id)
  )
  return [
    ...open.flatMap(({ id }) => blockers.get(id) ?? []),
    ...open.flatMap(({ id }) => due.get(id) ?? []),
    ...current.flatMap(
      (item) =>
        currentItem(
          item,
          records.activeWork.some(({ workItemId }) => workItemId === item.id)
        ) ?? []
    )
  ]
}

/** Agents that work outside a Work Item, once per Conversation or Idea. */
function agentItems({
  ideas,
  conversations,
  attention,
  activeWork
}: BriefingRecords): BriefingItem[] {
  const waiting = new Set(attention.map(({ source }) => source.conversationId))
  const items = activeWork.flatMap((work): BriefingItem[] => {
    if (work.workItemId || (work.conversationId && waiting.has(work.conversationId))) return []
    const conversation = conversations.find(({ id }) => id === work.conversationId)
    const idea = ideas.find(
      ({ id, conversationIds }) =>
        id === work.ideaId || (!!conversation && conversationIds.includes(conversation.id))
    )
    const source = idea ?? conversation
    if (!source) return []
    return [
      {
        id: `agent:${source.id}`,
        kind: 'working',
        projectId: work.projectId,
        title: source.title,
        detail: 'Agent working',
        since: null,
        link: idea
          ? { kind: 'tab', content: { kind: 'idea', entityId: idea.id } }
          : conversationTab(conversation!)
      }
    ]
  })
  return [...new Map(items.map((item) => [item.id, item])).values()]
}

/** Everything that waits or goes on now, each action once. */
export function todayItems(records: BriefingRecords, today: string): BriefingItem[] {
  return [...attentionItems(records), ...workItemItems(records, today), ...agentItems(records)]
}
