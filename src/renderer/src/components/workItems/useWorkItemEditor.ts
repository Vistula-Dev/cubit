import { useCallback, useState, useSyncExternalStore } from 'react'
import type { WorkItem } from '../../models/WorkItem'
import { projectStore, workItemStore } from '../workbench/entityStores'
import type { DraftDescription, TabGuard } from '../workbench/tabContext'
import type { SharedDraft } from '../workbench/SharedDraft'
import { sharedDraft } from '../workbench/useSharedDraft'

export interface WorkItemDraft {
  name: string
  description: string
  assistanceMode: boolean
}

export interface WorkItemEditor {
  draft: SharedDraft
  error: string | null
  save: () => Promise<string | null>
  discard: () => void
}

/** The tracker owns the name and description of a linked Work Item. */
function draftedFields(workItem: WorkItem): (keyof WorkItemDraft)[] {
  return workItem.externalTask ? ['assistanceMode'] : ['name', 'description', 'assistanceMode']
}

/** The drafted values that differ from the saved Work Item, as a save stores them. */
function unsavedChanges(draft: SharedDraft, workItem: WorkItem): Partial<WorkItemDraft> {
  return Object.fromEntries(
    draftedFields(workItem).flatMap((field) => {
      const value = draft.read(field)
      const stored = field === 'name' && typeof value === 'string' ? value.trim() : value
      return stored === undefined || stored === workItem[field] ? [] : [[field, stored]]
    })
  )
}

/** Why the shared draft cannot be saved as it is. */
function workItemSaveIssue(draft: SharedDraft, workItem: WorkItem): string | null {
  if (draft.refusedFields().length)
    return 'Use or discard your refused text before saving this Work Item.'
  // A hidden view can hold an older record than the one other views saved.
  const current = workItemStore.get(workItem.id) ?? workItem
  return unsavedChanges(draft, current).name === '' ? 'Work item name is required' : null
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
      ...(name === undefined ? [] : [{ label: 'Title' }]),
      ...(description === undefined
        ? []
        : [
            {
              label: 'Description',
              text: { saved: current.description, edited: description, html: true }
            }
          ]),
      ...(changes.assistanceMode === undefined ? [] : [{ label: 'Assistance mode' }])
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
export function useWorkItemEditor(
  workItem: WorkItem,
  onEdit: (changes: Partial<WorkItemDraft>) => Promise<string | null>
): WorkItemEditor {
  const draft = sharedDraft({ kind: 'workItem', id: workItem.id })
  const [error, setError] = useState<string | null>(null)
  const save = async (): Promise<string | null> => {
    const message = await draft.save(async () => {
      await draft.flush()
      const issue = workItemSaveIssue(draft, workItem)
      if (issue) return issue
      // A hidden view can hold an older record than the one other views saved.
      const current = workItemStore.get(workItem.id) ?? workItem
      const changes = unsavedChanges(draft, current)
      const submitted = Object.fromEntries(
        draftedFields(current).flatMap((field) => {
          const value = draft.read(field)
          return value === undefined ? [] : [[field, value]]
        })
      )
      const failure = Object.keys(changes).length ? await onEdit(changes) : null
      if (!failure && Object.keys(submitted).length) await draft.saved(submitted)
      return failure
    })
    setError(message)
    return message
  }
  const discard = useCallback(() => {
    void draft.discard()
    setError(null)
  }, [draft])
  return { draft, error, save, discard }
}
