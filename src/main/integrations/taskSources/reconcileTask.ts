import { taskContent, type RemoteTask } from './TaskSourceAdapter.ts'
import { remoteFields, type LinkedItem } from './externalTask.ts'

export function assignment(task: RemoteTask): string {
  return task.assignees
    .map(({ id }) => id)
    .sort((a, b) => a - b)
    .join(',')
}

/** Brings the external values of a linked Work Item up to date without adopting changed scope. */
export function reconcileTask(item: LinkedItem, task: RemoteTask): LinkedItem {
  const assigned = task.assignees.some(({ id }) => id === item.externalTask.accountId)
  const acknowledged = item.externalTask.keptAssignment === assignment(task)
  const description = taskContent(task).description
  const baseline =
    item.externalTask.pendingScope?.baseline ??
    item.externalTask.confirmedDescription ??
    item.description
  const changedScope = description !== baseline
  const moved =
    task.list.id !== item.externalTask.listId && !item.externalTask.listIds.includes(task.list.id)
  return {
    ...item,
    name: task.name,
    externalTask: {
      ...item.externalTask,
      ...remoteFields(task),
      ...(task.url ? { url: task.url } : {}),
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
