import { useCallback, useMemo, useState, useSyncExternalStore } from 'react'
import type { JsonValue } from '../../../../shared/drafts'
import type { ProjectReply, WorkItemChanges } from '../../../../shared/projects'
import type { WorkItem } from '../../models/WorkItem'
import type { ComparedFieldDefinition, FieldValues } from '../CompareVersions'
import {
  useVersionComparison,
  type VersionComparison,
  type WriteResult
} from '../useVersionComparison'
import type { DraftFieldHistory } from '../workbench/draftHistory'
import { projectStore, workItemStore } from '../workbench/entityStores'
import type { DraftDescription, TabGuard } from '../workbench/tabContext'
import type { SharedDraft } from '../workbench/SharedDraft'
import { sharedDraft } from '../workbench/useSharedDraft'

export interface WorkItemDraft {
  name: string
  description: string
  assistanceMode: boolean
}

export type EditWorkItem = (
  changes: WorkItemChanges,
  base: WorkItemChanges
) => Promise<ProjectReply<'editWorkItem'>>

export interface WorkItemEditor {
  draft: SharedDraft
  history: DraftFieldHistory
  comparison: VersionComparison
  error: string | null
  save: () => Promise<string | null>
  discard: () => void
}

/** The tracker owns the name and description of a linked Work Item. */
function draftedFields(workItem: WorkItem): (keyof WorkItemDraft)[] {
  return workItem.externalTask ? ['assistanceMode'] : ['name', 'description', 'assistanceMode']
}

export function canEditAssistance({ lifecycleState }: WorkItem): boolean {
  return lifecycleState === 'draft'
}

/** The saved values of the fields that can be edited now, which are the ones Undo may change. */
function editableValues(workItemId: string): Partial<WorkItemDraft> {
  const workItem = workItemStore.get(workItemId)
  if (!workItem) return {}
  return Object.fromEntries(
    draftedFields(workItem)
      .filter((field) => field !== 'assistanceMode' || canEditAssistance(workItem))
      .map((field) => [field, workItem[field]])
  )
}

function workItemHistory(draft: SharedDraft, workItemId: string): DraftFieldHistory {
  return {
    subscribe: draft.subscribe,
    canStep: (direction) => draft.canStep(direction, Object.keys(editableValues(workItemId))),
    step: (direction) => void draft.step(direction, () => ({ ...editableValues(workItemId) }))
  }
}

/** The drafted values that differ from the saved Work Item, as a save stores them. */
export function unsavedChanges(draft: SharedDraft, workItem: WorkItem): Partial<WorkItemDraft> {
  return Object.fromEntries(
    draftedFields(workItem).flatMap((field) => {
      const value = draft.read(field)
      const stored = field === 'name' && typeof value === 'string' ? value.trim() : value
      return stored === undefined || stored === workItem[field] ? [] : [[field, stored]]
    })
  )
}

export const workItemFieldDefinitions: Record<keyof WorkItemDraft, ComparedFieldDefinition> = {
  name: { label: 'Title', text: 'line' },
  description: { label: 'Description', text: 'rich' },
  assistanceMode: { label: 'Assistance mode', format: (value) => (value ? 'On' : 'Off') }
}

/** Why the shared draft cannot be saved as it is. */
function workItemSaveIssue(
  draft: SharedDraft,
  workItem: WorkItem,
  resolved?: FieldValues
): string | null {
  if (draft.refusedFields().length)
    return 'Use or discard your refused text before saving this Work Item.'
  // A hidden view can hold an older record than the one other views saved.
  const current = workItemStore.get(workItem.id) ?? workItem
  const changes = { ...unsavedChanges(draft, current), ...resolved }
  return changes.name?.trim() === '' ? 'Work item name is required' : null
}

export function makeWorkItemGuard(
  { draft, save, discard }: WorkItemEditor,
  workItem: WorkItem,
  dirty: boolean
): TabGuard {
  return {
    dirty,
    describe: () => describeWorkItemDraft(draft, workItem),
    save,
    saveIssue: () => workItemSaveIssue(draft, workItem),
    // The main process keeps the draft, except for text that it refused.
    get keep() {
      if (draft.refusedFields().length) return undefined
      return async () => {
        await draft.flush()
        return draft.refusedFields().length
          ? 'Use or discard your refused text first.'
          : draft.error()
      }
    },
    discard
  }
}

/** What any view of the Work Item has changed, for asking whether to keep it. */
function describeWorkItemDraft(draft: SharedDraft, workItem: WorkItem): DraftDescription {
  const current = workItemStore.get(workItem.id) ?? workItem
  const changes = unsavedChanges(draft, current)
  const name = changes.name ?? draft.refusedValue('name')
  const description = changes.description ?? draft.refusedValue('description')
  return {
    id: `work-item:${current.id}`,
    name: current.name,
    type: 'Work Item',
    shared: true,
    project: projectStore.get(current.projectId)?.name,
    changes: [
      ...(name === undefined ? [] : [{ label: workItemFieldDefinitions.name.label }]),
      ...(description === undefined
        ? []
        : [
            {
              label: workItemFieldDefinitions.description.label,
              text: { saved: current.description, edited: description, html: true }
            }
          ]),
      ...(changes.assistanceMode === undefined
        ? []
        : [{ label: workItemFieldDefinitions.assistanceMode.label }])
    ]
  }
}

/** Whether any view of the Work Item holds edits. Redraws only when the answer changes. */
export function useWorkItemUnsaved(draft: SharedDraft, workItem: WorkItem): boolean {
  return useSyncExternalStore(
    draft.subscribe,
    () =>
      draft.refusedFields().length > 0 || Object.keys(unsavedChanges(draft, workItem)).length > 0
  )
}

/** Saves and discards the shared draft. It does not read the text, so typing never redraws it. */
export function useWorkItemEditor(workItem: WorkItem, onEdit: EditWorkItem): WorkItemEditor {
  const draft = sharedDraft({ kind: 'workItem', id: workItem.id })
  const history = useMemo(() => workItemHistory(draft, workItem.id), [draft, workItem.id])
  const [error, setError] = useState<string | null>(null)
  const comparison = useVersionComparison(async (resolution) => {
    const result: WriteResult = { error: null }
    result.error = await draft.save(async () => {
      await draft.flush()
      const issue = workItemSaveIssue(draft, workItem, resolution?.values)
      if (issue) return issue
      // A hidden view can hold an older record than the one other views saved.
      const current = workItemStore.get(workItem.id) ?? workItem
      const changes = { ...unsavedChanges(draft, current), ...resolution?.values }
      const collect = (read: (field: string) => JsonValue | undefined): FieldValues =>
        Object.fromEntries(
          draftedFields(current).flatMap((field) => {
            const value = read(field)
            return value === undefined ? [] : [[field, value]]
          })
        )
      const submitted = { ...collect((field) => draft.read(field)), ...resolution?.mine }
      if (Object.keys(changes).length) {
        const base = { ...collect((field) => draft.base(field)), ...resolution?.base }
        const reply = await onEdit(changes, base)
        if (!reply.ok) {
          if (reply.conflict)
            result.refused = Object.fromEntries(
              reply.conflict.map((field) => [field, submitted[field]])
            )
          return reply.error
        }
      }
      if (Object.keys(submitted).length) await draft.saved(submitted)
      return null
    })
    return result
  })
  const save = async (): Promise<string | null> => {
    const message = await comparison.save()
    setError(message)
    return message
  }
  const discard = useCallback(() => {
    void draft.discard()
    setError(null)
  }, [draft])
  return { draft, history, comparison, error, save, discard }
}
