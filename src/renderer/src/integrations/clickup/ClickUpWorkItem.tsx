import type { ReactNode } from 'react'
import type { WorkItem } from '../../models/WorkItem'
import { TaskSourceWorkItem } from '../taskSources/TaskSourceWorkItem'
import { ClickUpDeliveryEvidence } from './ClickUpDeliveryEvidence'
import { ClickUpScopeActions } from './ClickUpScopeActions'

/** A linked Work Item with the parts that only ClickUp tasks have. */
export function ClickUpWorkItem(props: {
  workItem: WorkItem
  children: ReactNode
}): React.JSX.Element {
  return (
    <TaskSourceWorkItem
      {...props}
      ScopeActions={ClickUpScopeActions}
      Delivery={ClickUpDeliveryEvidence}
    />
  )
}
