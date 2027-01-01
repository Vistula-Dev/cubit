import { Text } from '@mantine/core'
import { useSyncExternalStore } from 'react'
import type { WorkItem } from '../../models/WorkItem'
import { savedFlag, savedText } from '../../utils/savedValues'
import { SavedRecordComparison } from '../SavedRecordComparison'
import { workItemStore } from '../workbench/entityStores'
import { useEntity } from '../workbench/useEntityStore'
import { saveOnBlur } from '../workbench/autosave'
import { RefusedDraftText } from '../workbench/RefusedDraftText'
import type { SharedDraft } from '../workbench/SharedDraft'
import { useTabGuard } from '../workbench/tabContext'
import { useSharedDraft } from '../workbench/useSharedDraft'
import {
  makeWorkItemGuard,
  unsavedChanges,
  useWorkItemUnsaved,
  workItemFieldDefinitions,
  type WorkItemDraft,
  type WorkItemEditor
} from './useWorkItemEditor'
import { WorkItemAssistanceToggle } from './WorkItemAssistanceToggle'
import { WorkItemDescriptionField } from './WorkItemContentFields'
import { WorkItemNameInput } from './WorkItemNameInput'

interface DraftFieldProps {
  workItem: WorkItem
  editor: WorkItemEditor
}

export function WorkItemDraftName({ workItem, editor }: DraftFieldProps): React.JSX.Element {
  const [name, setName] = useSharedDraft(editor.draft, 'name', savedText, workItem.name)
  return (
    <WorkItemNameInput
      value={name}
      onChange={setName}
      onBlur={saveOnBlur(() => void editor.save())}
    />
  )
}

export function WorkItemDraftDescription({ workItem, editor }: DraftFieldProps): React.JSX.Element {
  const [description, setDescription] = useSharedDraft(
    editor.draft,
    'description',
    savedText,
    workItem.description
  )
  return (
    <WorkItemDescriptionField
      value={description}
      onChange={setDescription}
      onSave={() => void editor.save()}
    />
  )
}

export function WorkItemDraftAssistance({ workItem, editor }: DraftFieldProps): React.JSX.Element {
  const [checked, setChecked] = useSharedDraft(
    editor.draft,
    'assistanceMode',
    savedFlag,
    workItem.assistanceMode
  )
  return (
    <WorkItemAssistanceToggle
      checked={checked}
      disabled={workItem.lifecycleState !== 'draft'}
      onChange={(assistanceMode) => {
        setChecked(assistanceMode)
        void editor.save()
      }}
    />
  )
}

/** Says that the Work Item has unsaved edits, and asks about them when its tab closes. */
export function WorkItemUnsavedLabel({
  workItem,
  editor
}: DraftFieldProps): React.JSX.Element | null {
  const dirty = useWorkItemUnsaved(editor.draft, workItem)
  useTabGuard('work-item-edit', makeWorkItemGuard(editor, workItem, dirty))
  // One truncated line, so that the label never moves the text below it.
  return dirty ? (
    <Text size="sm" truncate title="Unsaved changes" className="!text-foreground-secondary">
      · Unsaved changes
    </Text>
  ) : null
}

/** Compares the draft with a version saved elsewhere, and follows that version while it is open. */
export function WorkItemComparison({ workItem, editor }: DraftFieldProps): React.JSX.Element {
  const saved = useEntity(workItemStore, workItem.id) ?? workItem
  return (
    <SavedRecordComparison
      comparison={editor.comparison}
      name={saved.name}
      saved={(field) => saved[field as keyof WorkItemDraft]}
      definitions={workItemFieldDefinitions}
      drafted={editor.comparison.mine ? unsavedChanges(editor.draft, saved) : {}}
    />
  )
}

/** What needs the user's attention about the draft: refused text and failed local storage. */
export function WorkItemDraftNotices({
  workItem,
  draft
}: {
  workItem: WorkItem
  draft: SharedDraft
}): React.JSX.Element {
  const error = useSyncExternalStore(draft.subscribe, draft.error)
  return (
    <>
      <RefusedDraftText draft={draft} field="name" label="name" saved={workItem.name} />
      <RefusedDraftText
        draft={draft}
        field="description"
        label="description"
        saved={workItem.description}
        rich
      />
      {error && <Text role="alert">{error}</Text>}
    </>
  )
}
