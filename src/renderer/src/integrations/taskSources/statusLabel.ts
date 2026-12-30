import type { TaskSyncEvent } from '../../../../shared/integrations/taskSources/externalTask'

export const stageLabels: Record<TaskSyncEvent, string> = {
  planning: 'Planning',
  implementing: 'Implementation',
  review: 'Review',
  completed: 'Completed'
}

export function statusLabel(value: string): string {
  return value.toLowerCase().replace(/(^|[\s_-])\p{L}/gu, (letter) => letter.toUpperCase())
}
