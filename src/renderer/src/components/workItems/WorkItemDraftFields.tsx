import { Alert, Button, Group, Text } from '@mantine/core'
import { useSyncExternalStore } from 'react'
import type { WorkItem } from '../../models/WorkItem'
import { savedFlag, savedText } from '../../utils/savedValues'
import { secondaryClass } from '../controlClasses'
import { SavedRecordComparison } from '../SavedRecordComparison'
import { workItemStore } from '../workbench/entityStores'
import { useEntity } from '../workbench/useEntityStore'
import { saveOnBlur } from '../workbench/autosave'
import { DraftHistoryScope } from '../workbench/DraftHistoryScope'
import type { SharedDraft } from '../workbench/SharedDraft'
import { useTabGuard } from '../workbench/tabContext'
import { useSharedDraft } from '../workbench/useSharedDraft'
import {
  canEditAssistance,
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
    <DraftHistoryScope history={editor.history}>
      <WorkItemNameInput
        value={name}
        onChange={setName}
        onBlur={saveOnBlur(() => void editor.save())}
      />
    </DraftHistoryScope>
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
    <DraftHistoryScope history={editor.history}>
      <WorkItemDescriptionField
        value={description}
        onChange={setDescription}
        onSave={() => void editor.save()}
        sharedHistory
      />
    </DraftHistoryScope>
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
    <DraftHistoryScope history={editor.history}>
      <WorkItemAssistanceToggle
        checked={checked}
        disabled={!canEditAssistance(workItem)}
        onChange={(assistanceMode) => {
          setChecked(assistanceMode)
          void editor.save()
        }}
      />
    </DraftHistoryScope>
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

function plainText(html: string): string {
  return new DOMParser().parseFromString(html, 'text/html').body.innerText.trim()
}

function RefusedText({
  draft,
  field,
  workItem
}: {
  draft: SharedDraft
  field: 'name' | 'description'
  workItem: WorkItem
}): React.JSX.Element | null {
  const text = useSyncExternalStore(draft.subscribe, () => draft.refusedValue(field))
  if (text === undefined) return null
  return (
    <Alert
      role="alert"
      title={`Another window changed the ${field} first`}
      classNames={{
        root: '!bg-background-secondary',
        title: '!text-foreground',
        message: '!text-foreground'
      }}
    >
      <Text size="sm" className="max-h-40 overflow-auto whitespace-pre-wrap">
        {field === 'description' ? plainText(text) : text}
      </Text>
      <Group gap="xs" mt="xs">
        <Button
          size="xs"
          className={secondaryClass}
          onClick={() => {
            draft.setValue(field, text, workItem[field])
            draft.dismissRefused(field)
          }}
        >
          Use my text
        </Button>
        <Button size="xs" className={secondaryClass} onClick={() => draft.dismissRefused(field)}>
          Discard my text
        </Button>
      </Group>
    </Alert>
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
      <RefusedText draft={draft} field="name" workItem={workItem} />
      <RefusedText draft={draft} field="description" workItem={workItem} />
      {error && <Text role="alert">{error}</Text>}
    </>
  )
}
