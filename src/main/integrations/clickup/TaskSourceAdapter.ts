import type { ClickUpClient } from './ClickUpClient.ts'
import type { ExternalTask } from '../../../shared/taskSources.ts'

export type TaskSourceClient = Pick<
  ClickUpClient,
  | 'account'
  | 'list'
  | 'task'
  | 'taskOptions'
  | 'create'
  | 'markerMatches'
  | 'assigned'
  | 'update'
  | 'postPR'
  | 'retryAt'
> &
  Partial<Pick<ClickUpClient, 'addDependency' | 'postOnce'>>
export interface TaskSourceCredentials {
  read(): Promise<{ account: { id: number; name: string } | null }>
  token(): Promise<string>
  save(token: string | null, account: { id: number; name: string } | null): Promise<void>
}
export type TaskSourceVendor = ExternalTask['vendor']
