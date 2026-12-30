import {
  taskSyncEvents,
  type TaskSourceList,
  type TaskSourceVendor,
  type TaskSyncEvent
} from '../../../shared/integrations/taskSources/externalTask.ts'
import {
  taskProgressUpdateEntrySchema,
  taskPullRequestCommentEntrySchema,
  type TaskProgressUpdateEntry,
  type TaskPullRequestCommentEntry,
  type TaskUpdateReference,
  type WorkItemTimelineEntry
} from '../../../shared/workItems/workItemTimeline.ts'
import type { LinkedItem } from './externalTask.ts'
import type { RemoteTask } from './TaskSourceAdapter.ts'

export function singleLine(value: string, max: number): string {
  const collapsed = value.replace(/\s+/g, ' ').trim()
  if (collapsed.length <= max) return collapsed
  return `${collapsed.slice(0, max - 1).trimEnd()}…`
}

export function sanitizeReason(reason: string | null): string | null {
  if (!reason) return null
  const text = singleLine(reason, 500)
  return text || null
}

export function taskUpdateReference(item: LinkedItem): TaskUpdateReference {
  return {
    id: item.externalTask.id,
    name: singleLine(item.name || item.externalTask.id, 200) || item.externalTask.id,
    url: item.externalTask.url
  }
}

export function parseMappingEvent(event: string): { stage: TaskSyncEvent; target: string } | null {
  const colon = event.indexOf(':')
  if (colon < 0) return null
  const stage = event.slice(0, colon)
  const target = event.slice(colon + 1)
  if (!target || !taskSyncEvents.includes(stage as TaskSyncEvent)) return null
  return { stage: stage as TaskSyncEvent, target }
}

function mappedLabels(list: TaskSourceList, labels: readonly string[] | undefined): string[] {
  const mapped = Object.values(list.mappings)
  return (labels ?? []).filter((label) => mapped.includes(label))
}

export function previousMappedValue(
  mappedField: 'status' | 'labels',
  list: TaskSourceList,
  source: { status: string; labels?: string[] }
): string | null {
  if (mappedField === 'status') return source.status || null
  const present = mappedLabels(list, source.labels)
  return present.length ? present.join(', ') : null
}

export function hasMappedTarget(
  mappedField: 'status' | 'labels',
  list: TaskSourceList,
  remote: RemoteTask,
  target: string
): boolean {
  if (mappedField === 'status') return remote.status === target
  const present = mappedLabels(list, remote.labels)
  return present.length === 1 && present[0] === target
}

export function alreadySetReason(mappedField: 'status' | 'labels', target: string): string {
  return mappedField === 'labels'
    ? `Label "${target}" is already set.`
    : `Status is already "${target}".`
}

export function failedProgressUpdates(
  timeline: readonly WorkItemTimelineEntry[],
  service: TaskSourceVendor,
  taskId: string
): TaskProgressUpdateEntry[] {
  return timeline.filter(
    (entry): entry is TaskProgressUpdateEntry =>
      entry.type === 'task_progress_updated' &&
      entry.payload.result === 'failed' &&
      entry.payload.service === service &&
      entry.payload.task.id === taskId
  )
}

export function findFailedProgressUpdate(
  timeline: readonly WorkItemTimelineEntry[],
  service: TaskSourceVendor,
  taskId: string,
  stage: TaskSyncEvent,
  nextValue: string
): TaskProgressUpdateEntry | undefined {
  return failedProgressUpdates(timeline, service, taskId).findLast(
    ({ payload }) => payload.stage === stage && payload.nextValue === nextValue
  )
}

export function findUnresolvedComment(
  timeline: readonly WorkItemTimelineEntry[],
  service: TaskSourceVendor,
  taskId: string,
  pullRequestUrl: string
): TaskPullRequestCommentEntry | undefined {
  return timeline.findLast(
    (entry): entry is TaskPullRequestCommentEntry =>
      entry.type === 'task_pull_request_comment' &&
      entry.payload.result !== 'posted' &&
      entry.payload.service === service &&
      entry.payload.task.id === taskId &&
      entry.payload.pullRequestUrl === pullRequestUrl
  )
}

export function progressUpdateDescription(
  serviceLabel: string,
  payload: TaskProgressUpdateEntry['payload']
): string {
  const fieldWord = payload.field === 'labels' ? 'label' : 'status'
  const from = payload.previousValue ?? 'none'
  const base = `${serviceLabel} ${fieldWord} for ${payload.task.name} (${from} -> ${payload.nextValue})`
  if (payload.result === 'sent') return singleLine(`${base}: sent.`, 300)
  if (payload.result === 'skipped')
    return singleLine(
      payload.reason ? `${base}: skipped (${payload.reason})` : `${base}: skipped.`,
      300
    )
  return singleLine(
    payload.reason ? `${base}: failed (${payload.reason})` : `${base}: failed.`,
    300
  )
}

export function pullRequestCommentDescription(
  serviceLabel: string,
  payload: TaskPullRequestCommentEntry['payload']
): string {
  const base = `${serviceLabel} pull request comment for ${payload.task.name} (${payload.pullRequestUrl})`
  if (payload.result === 'posted') return singleLine(`${base}: Posted.`, 300)
  if (payload.result === 'not_confirmed') return singleLine(`${base}: Not confirmed.`, 300)
  return singleLine(
    payload.reason ? `${base}: Not posted: ${payload.reason}` : `${base}: Not posted.`,
    300
  )
}

export function upsertProgressUpdateEntry(
  timeline: readonly WorkItemTimelineEntry[],
  serviceLabel: string,
  payload: TaskProgressUpdateEntry['payload'],
  options: { entryId?: string; timestamp?: string } = {}
): { timeline: WorkItemTimelineEntry[]; entry: TaskProgressUpdateEntry } {
  const timestamp = options.timestamp ?? new Date().toISOString()
  const existing = options.entryId
    ? timeline.find(
        (entry): entry is TaskProgressUpdateEntry =>
          entry.id === options.entryId && entry.type === 'task_progress_updated'
      )
    : findFailedProgressUpdate(
        timeline,
        payload.service,
        payload.task.id,
        payload.stage,
        payload.nextValue
      )
  if (existing) {
    const mergedPayload: TaskProgressUpdateEntry['payload'] = {
      ...payload,
      previousValue: existing.payload.previousValue,
      reason: sanitizeReason(payload.reason)
    }
    const updated = taskProgressUpdateEntrySchema.parse({
      id: existing.id,
      timestamp,
      type: 'task_progress_updated',
      description: progressUpdateDescription(serviceLabel, mergedPayload),
      payload: mergedPayload
    })
    return {
      timeline: timeline.map((entry) => (entry.id === existing.id ? updated : entry)),
      entry: updated
    }
  }
  const cleanPayload: TaskProgressUpdateEntry['payload'] = {
    ...payload,
    reason: sanitizeReason(payload.reason)
  }
  const created = taskProgressUpdateEntrySchema.parse({
    id: crypto.randomUUID(),
    timestamp,
    type: 'task_progress_updated',
    description: progressUpdateDescription(serviceLabel, cleanPayload),
    payload: cleanPayload
  })
  return { timeline: [...timeline, created], entry: created }
}

export function upsertPullRequestCommentEntry(
  timeline: readonly WorkItemTimelineEntry[],
  serviceLabel: string,
  payload: TaskPullRequestCommentEntry['payload'],
  options: { entryId?: string; timestamp?: string } = {}
): { timeline: WorkItemTimelineEntry[]; entry: TaskPullRequestCommentEntry } {
  const timestamp = options.timestamp ?? new Date().toISOString()
  const existing = options.entryId
    ? timeline.find(
        (entry): entry is TaskPullRequestCommentEntry =>
          entry.id === options.entryId && entry.type === 'task_pull_request_comment'
      )
    : findUnresolvedComment(timeline, payload.service, payload.task.id, payload.pullRequestUrl)
  const cleanPayload: TaskPullRequestCommentEntry['payload'] = {
    ...payload,
    reason: sanitizeReason(payload.reason)
  }
  if (existing) {
    const updated = taskPullRequestCommentEntrySchema.parse({
      id: existing.id,
      timestamp,
      type: 'task_pull_request_comment',
      description: pullRequestCommentDescription(serviceLabel, cleanPayload),
      payload: cleanPayload
    })
    return {
      timeline: timeline.map((entry) => (entry.id === existing.id ? updated : entry)),
      entry: updated
    }
  }
  const created = taskPullRequestCommentEntrySchema.parse({
    id: crypto.randomUUID(),
    timestamp,
    type: 'task_pull_request_comment',
    description: pullRequestCommentDescription(serviceLabel, cleanPayload),
    payload: cleanPayload
  })
  return { timeline: [...timeline, created], entry: created }
}

export function hasUnresolvedUpdateFailure(
  timeline: readonly WorkItemTimelineEntry[],
  service: TaskSourceVendor,
  taskId: string
): boolean {
  return timeline.some(
    (entry) =>
      (entry.type === 'task_progress_updated' &&
        entry.payload.service === service &&
        entry.payload.task.id === taskId &&
        entry.payload.result === 'failed') ||
      (entry.type === 'task_pull_request_comment' &&
        entry.payload.service === service &&
        entry.payload.task.id === taskId &&
        entry.payload.result !== 'posted')
  )
}
