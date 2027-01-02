import { EntityStore } from '../../components/workbench/entityStore'

/** The Projects whose last check of their pull requests failed. */
export const failedSyncs = new EntityStore<{ id: string }>()
