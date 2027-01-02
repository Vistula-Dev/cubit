import { dayBefore, localDay } from '../../../../shared/localDay.ts'
import type { Briefing, BriefingGroup, BriefingItem, BriefingRecords } from './briefingItem.ts'
import { todayItems } from './todayItems.ts'
import { historyItems } from './yesterdayItems.ts'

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
  const current = todayItems(records, today)
  const stillOpen = current
    .filter(({ since }) => since && localDay(since) === yesterday)
    .map((action): BriefingItem => ({ ...action, stillOpen: true }))
  return {
    yesterday: groupByProject(
      [...historyItems(records, yesterday), ...stillOpen],
      records.projects
    ),
    today: groupByProject(current, records.projects)
  }
}
