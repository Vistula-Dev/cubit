import { createContext, useContext } from 'react'
import type { Conversation } from '../../../../shared/conversations'
import type { WorkItem } from '../../models/WorkItem'

/** The saved records of the workspace, which main-process events keep current. */
export interface WorkspaceRecords {
  conversations: Conversation[]
  workItems: WorkItem[]
}

export const WorkspaceRecordsContext = createContext<WorkspaceRecords | null>(null)

export function useWorkspaceRecords(): WorkspaceRecords {
  const records = useContext(WorkspaceRecordsContext)
  if (!records) throw new Error('Workspace records are unavailable.')
  return records
}
