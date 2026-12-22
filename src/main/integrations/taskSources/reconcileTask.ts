import type { RemoteTask } from './TaskSourceAdapter.ts'
import { assignment, remoteFields, type LinkedItem } from './externalTask.ts'

/** Marks a task that cannot be used now. Local work stays as it is. */
export function unavailable(item: LinkedItem, notice: string | null): LinkedItem {
  return { ...item, externalTask: { ...item.externalTask, availability: 'unavailable', notice } }
}

/** Records the Lists of a task. Several Projects taking it is a conflict until one is chosen. */
export function routed(item: LinkedItem, listIds: string[], projectIds: string[]): LinkedItem {
  const chosen = item.externalTask.keptRoute === `${projectIds.join(',')}:${item.projectId}`
  const conflict = (projectIds.length > 1 && !chosen) || !projectIds.includes(item.projectId)
  return {
    ...item,
    externalTask: {
      ...item.externalTask,
      listIds,
      availability: conflict ? 'conflict' : 'assigned',
      notice: conflict
        ? 'This task belongs to Lists feeding multiple Projects. Choose its Project.'
        : null
    }
  }
}

/** Brings the external values of a linked Work Item up to date without adopting changed scope. */
export function reconcileTask(item: LinkedItem, task: RemoteTask): LinkedItem {
  const assigned = task.assignees.some(({ id }) => id === item.externalTask.accountId)
  const acknowledged = item.externalTask.keptAssignment === assignment(task)
  const { description } = task
  const baseline =
    item.externalTask.pendingScope?.baseline ??
    item.externalTask.confirmedDescription ??
    item.description
  const changedScope = description !== baseline
  const moved =
    task.listId !== item.externalTask.listId && !item.externalTask.listIds.includes(task.listId)
  return {
    ...item,
    name: task.name,
    externalTask: {
      ...item.externalTask,
      ...remoteFields(task),
      confirmedDescription: description,
      pendingScope: changedScope
        ? {
            baseline,
            content: description,
            acceptedRevisionId: item.executionInput?.specificationRevisionId ?? null,
            detectedAt:
              item.externalTask.pendingScope?.content === description
                ? item.externalTask.pendingScope.detectedAt
                : new Date().toISOString()
          }
        : undefined,
      availability:
        moved || item.externalTask.availability === 'conflict'
          ? 'conflict'
          : assigned
            ? 'assigned'
            : 'unassigned',
      keptAssignment: assigned ? null : acknowledged ? assignment(task) : null,
      notice: moved
        ? 'This task moved to another List. Review the destination before continuing.'
        : item.externalTask.availability === 'conflict'
          ? item.externalTask.notice
          : assigned || acknowledged || item.externalTask.archived
            ? null
            : 'This task is no longer assigned to you. Keep working or stop and archive locally.'
    }
  }
}
