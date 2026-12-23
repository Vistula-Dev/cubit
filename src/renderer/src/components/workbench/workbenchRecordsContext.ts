import { createContext, useContext } from 'react'
import type { Conversation } from '../../../../shared/conversations'
import type { WorkItem } from '../../models/WorkItem'

/** The saved records of the workspace, which main-process events keep current. */
export interface WorkbenchRecords {
  conversations: Conversation[]
  workItems: WorkItem[]
}

export const WorkbenchRecordsContext = createContext<WorkbenchRecords | null>(null)

export function useWorkbenchRecords(): WorkbenchRecords {
  const records = useContext(WorkbenchRecordsContext)
  if (!records) throw new Error('Workspace records are unavailable.')
  return records
}
