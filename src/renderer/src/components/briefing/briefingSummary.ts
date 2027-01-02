import type { ActiveWork } from '../../../../shared/activeWork.ts'
import type { AttentionEntry } from '../../../../shared/attention.ts'
import type { ConversationSummary } from '../../../../shared/conversations.ts'
import type { Idea } from '../../../../shared/ideas/ideas.ts'
import { taskDate } from '../../../../shared/integrations/taskSources/date.ts'
import { dayBefore, localDay } from '../../../../shared/localDay.ts'
import type { Place } from '../../../../shared/place.ts'
import type { Project } from '../../../../shared/projects.ts'
import { getReviewChecks } from '../../../../shared/workItems/review.ts'
import type { Run } from '../../../../shared/workItems/runs.ts'
import { getWorkItemLifecycle } from '../../../../shared/workItems/workItemLifecycle.ts'
import {
  getCurrentWorkItemTimeline,
  latestTimelineEntry
} from '../../../../shared/workItems/workItemTimeline.ts'
import { getKanbanColumn } from '../../models/kanban.ts'
import type { TabContent } from '../../models/workbenchTabs.ts'
import type { WorkItem } from '../../models/WorkItem.ts'
import {
  inboxEntryPlace,
  inboxEntryState,
  inboxEntrySubject,
  inboxEntryTarget
} from '../inbox/inboxEntry.ts'

export type BriefingLink = { kind: 'place'; place: Place } | { kind: 'tab'; content: TabContent }

export type BriefingItemKind =
  'permission' | 'waiting' | 'failed' | 'due' | 'current' | 'working' | 'merged' | 'completed'

export interface BriefingItem {
  id: string
  kind: BriefingItemKind
  projectId: string | null
  title: string
  detail: string
  /** When it happened or began to wait. */
  since: string | null
  /** Null for an event whose open action is linked under Today. */
  link: BriefingLink | null
}

export interface BriefingGroup {
  /** Null for work without a Project. */
  projectId: string | null
  name: string
  items: BriefingItem[]
}

export interface Briefing {
  yesterday: BriefingGroup[]
  today: BriefingGroup[]
}

export interface BriefingRecords {
  projects: Pick<Project, 'id' | 'name'>[]
  workItems: WorkItem[]
  ideas: Pick<Idea, 'id' | 'title' | 'conversationIds'>[]
  conversations: ConversationSummary[]
  attention: AttentionEntry[]
  activeWork: ActiveWork[]
}

type Stage = 'implementation' | 'review'
const stageLabels: Record<Stage, string> = { implementation: 'Implementation', review: 'Review' }

interface FailedRun {
  stage: Stage
  run: Run
}

/** Something that keeps a Work Item from going on, until it is settled. */
interface Blocker {
  item: BriefingItem
  /** The Conversation that holds the failure, if it is not a check. */
  conversationId?: string
}

function workItemTab(entityId: string): BriefingLink {
  return { kind: 'tab', content: { kind: 'workItem', entityId } }
}

function conversationTab({ id, projectId }: ConversationSummary): BriefingLink {
  return { kind: 'tab', content: { kind: 'conversation', entityId: id, projectId } }
}

function attentionItem(entry: AttentionEntry, { workItems, ideas }: BriefingRecords): BriefingItem {
  const place = inboxEntryPlace(entry)
  const ideaIds = ideas.flatMap(({ id, conversationIds }) =>
    conversationIds.map((conversationId): [string, string] => [conversationId, id])
  )
  const content = inboxEntryTarget(entry, new Map(ideaIds))
  const state = inboxEntryState(entry)
  return {
    id: entry.id,
    kind:
      state === 'waitingForPermission' ? 'permission' : state === 'failed' ? 'failed' : 'waiting',
    projectId: entry.projectId,
    title: inboxEntrySubject(entry, {
      workItems: new Map(workItems.map(({ id, name }) => [id, name])),
      ideas: new Map(ideas.map(({ id, title }) => [id, title]))
    }),
    detail: entry.reason,
    since: entry.since,
    link: place ? { kind: 'place', place } : content && { kind: 'tab', content }
  }
}

function checkBlocker(workItem: WorkItem): Blocker | null {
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

function isFailed({ status }: Run): boolean {
  return status === 'failed' || status === 'interrupted'
}

/** The failed Run that the current stage of a Work Item still waits for. */
function openFailedRun({
  lifecycleState,
  timeline,
  implementationRuns,
  reviewRuns
}: WorkItem): FailedRun | null {
  const stage =
    lifecycleState === 'implementing'
      ? 'implementation'
      : lifecycleState === 'review'
        ? 'review'
        : null
  const run = (stage === 'review' ? reviewRuns : implementationRuns).at(-1)
  // A Run from before the Work Item returned to Draft no longer counts.
  const startedAt = getCurrentWorkItemTimeline(timeline)[0].timestamp
  return stage && run && isFailed(run) && Date.parse(run.startedAt) >= Date.parse(startedAt)
    ? { stage, run }
    : null
}

function failedRunItem(
  { stage, run }: FailedRun,
  workItem: WorkItem,
  conversation?: ConversationSummary
): BriefingItem {
  return {
    id: `run:${run.id}`,
    kind: 'failed',
    projectId: workItem.projectId,
    title: workItem.name,
    detail: `${stageLabels[stage]} ${run.status === 'failed' ? 'failed' : 'was interrupted'}`,
    since: run.finishedAt,
    link: conversation ? conversationTab(conversation) : workItemTab(workItem.id)
  }
}

function stageConversation(
  { id }: WorkItem,
  stage: Stage,
  conversations: ConversationSummary[]
): ConversationSummary | undefined {
  return conversations.find(({ workItemId, purpose }) => workItemId === id && purpose === stage)
}

function runBlocker(workItem: WorkItem, conversations: ConversationSummary[]): Blocker | null {
  const failed = openFailedRun(workItem)
  if (!failed) return null
  const conversation = stageConversation(workItem, failed.stage, conversations)
  return {
    item: failedRunItem(failed, workItem, conversation),
    conversationId: conversation?.id
  }
}

/** Planning has no Runs, so its Conversation tells whether it failed. */
function planningBlocker(workItem: WorkItem, conversations: ConversationSummary[]): Blocker | null {
  if (workItem.lifecycleState !== 'planning') return null
  const conversation = conversations.find(
    ({ workItemId, purpose }) =>
      workItemId === workItem.id && purpose !== 'implementation' && purpose !== 'review'
  )
  if (conversation?.status !== 'failed') return null
  return {
    item: {
      id: `planning:${workItem.id}`,
      kind: 'failed',
      projectId: workItem.projectId,
      title: workItem.name,
      detail: 'Planning failed',
      since: conversation.updatedAt,
      link: conversationTab(conversation)
    },
    conversationId: conversation.id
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

/** A merge also completes its Work Item, which is then not mentioned again. */
function finishedItem(workItem: WorkItem, day: string): BriefingItem | null {
  const { id: workItemId, projectId, name, timeline } = workItem
  const merge = latestTimelineEntry(
    timeline.filter(({ timestamp }) => localDay(timestamp) === day),
    'pull_request_merged'
  )
  if (merge)
    return {
      id: merge.id,
      kind: 'merged',
      projectId,
      title: name,
      detail: `Pull request #${merge.payload.number} merged`,
      since: merge.timestamp,
      link: { kind: 'place', place: { kind: 'pullRequest', projectId, workItemId } }
    }
  const untilThen = timeline.filter(({ timestamp }) => localDay(timestamp) <= day)
  const completion = untilThen.findLast(
    ({ type }) => type === 'task_completed' || type === 'moved_to_complete'
  )
  if (
    !completion ||
    localDay(completion.timestamp) !== day ||
    getWorkItemLifecycle(untilThen) !== 'completed'
  )
    return null
  return {
    id: completion.id,
    kind: 'completed',
    projectId,
    title: name,
    detail: 'Completed',
    since: completion.timestamp,
    link: workItemTab(workItemId)
  }
}

/** Runs that failed on a day and were settled since. Open ones are actions. */
function settledRunItems(
  workItem: WorkItem,
  day: string,
  conversations: ConversationSummary[]
): BriefingItem[] {
  const open = workItem.archivedAt ? null : openFailedRun(workItem)
  const runs = [
    ...workItem.implementationRuns.map((run): FailedRun => ({ stage: 'implementation', run })),
    ...workItem.reviewRuns.map((run): FailedRun => ({ stage: 'review', run }))
  ]
  return runs
    .filter(
      ({ run }) =>
        isFailed(run) &&
        run.id !== open?.run.id &&
        !!run.finishedAt &&
        localDay(run.finishedAt) === day
    )
    .map((failed) =>
      failedRunItem(failed, workItem, stageConversation(workItem, failed.stage, conversations))
    )
}

function groupByProject(
  items: BriefingItem[],
  projects: BriefingRecords['projects']
): BriefingGroup[] {
  return [...projects, { id: null, name: 'No Project' }].flatMap(({ id, name }) => {
    const own = items.filter(({ projectId }) => projectId === id)
    return own.length ? [{ projectId: id, name, items: own }] : []
  })
}

/** Derives the briefing of a local day from the current records. Nothing of it is saved. */
export function summarizeBriefing(records: BriefingRecords, today: string): Briefing {
  const yesterday = dayBefore(today)
  const { projects, workItems, conversations, attention } = records
  const current = [
    ...attention.map((entry) => attentionItem(entry, records)),
    ...workItemItems(records, today),
    ...agentItems(records)
  ]
  const history = [
    ...workItems.flatMap((item) => finishedItem(item, yesterday) ?? []),
    ...workItems.flatMap((item) => settledRunItems(item, yesterday, conversations))
  ]
  const stillOpen = current
    .filter(({ since }) => since && localDay(since) === yesterday)
    .map((action) => ({ ...action, link: null }))
  return {
    yesterday: groupByProject([...history, ...stillOpen], projects),
    today: groupByProject(current, projects)
  }
}
