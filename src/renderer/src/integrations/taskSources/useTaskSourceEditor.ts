import { taskDraftChanges, type TaskDraftChange } from './taskDraftChanges'
import { useUndo } from '../../components/undo/useUndo'
import { z } from 'zod'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTabGuard, useTabDraft } from '../../components/workbench/tabContext'
import { convertHtmlToMarkdown } from '../../utils/convertHtmlToMarkdown'
import type { WorkItemContentEditor } from '../../components/workItems/WorkItemContentFields'
import {
  type TaskEditOptions,
  type TaskUploadField,
  taskEditSchema,
  taskPriorityNumber
} from '../../../../shared/integrations/taskSources/metadata'
import { taskSourceNames } from '../../../../shared/integrations/taskSources/externalTask'
import { projectStore } from '../../components/workbench/entityStores'
import { taskDate } from '../../../../shared/integrations/taskSources/date'
import { taskEditorContent, sameTaskContent } from './taskContent'
import {
  changedMetadata,
  metadataDraft,
  sameMetadata,
  taskMetadataSchema,
  type TaskMetadata,
  type TaskItem
} from './metadataDraft'
import type { TaskSourceControls } from './useTaskSourceControls'

export interface TaskSourceEditor extends WorkItemContentEditor {
  metadata: TaskMetadata
  updateMetadata: (patch: Partial<TaskMetadata>) => void
  changes: TaskDraftChange[]
  lastField: React.RefObject<string>
  dirty: boolean
  remoteChanges: RemoteChange[]
  uploaded: TaskUploadField[]
  retry: boolean
  uploading: boolean
  error: string | null
  upload: () => Promise<string | null>
  discard: () => void
}

const editorDraftSchema = z.object({
  baseline: taskEditSchema.shape.baseline,
  content: z.object({ name: z.string(), description: z.string() }),
  initialMetadata: taskMetadataSchema,
  metadata: taskMetadataSchema
})
type TaskEditorDraft = z.infer<typeof editorDraftSchema>

function remoteDraft(item: TaskItem): TaskEditorDraft {
  const current = metadataDraft(item)
  return {
    baseline: current.baseline,
    content: taskEditorContent(item),
    initialMetadata: current.value,
    metadata: current.value
  }
}

function pendingDraft(item: TaskItem, current: TaskEditorDraft): TaskEditorDraft {
  const command = item.task.pendingEdit?.command
  if (!command || item.task.pendingEdit?.mappingEvent) return current
  const initialMetadata = {
    status: command.baseline.status,
    labels: command.baseline.labels ?? current.metadata.labels,
    priority:
      command.baseline.priority === undefined
        ? current.metadata.priority
        : taskPriorityNumber(command.baseline.priority),
    assigneeIds: command.baseline.assigneeIds ?? current.metadata.assigneeIds,
    dueDate:
      command.baseline.dueDate === undefined
        ? current.metadata.dueDate
        : taskDate(command.baseline.dueDate)
  }
  return {
    baseline: command.baseline,
    content: taskEditorContent(command),
    initialMetadata,
    metadata: {
      status: command.status ?? initialMetadata.status,
      labels: command.labels ?? initialMetadata.labels,
      priority: command.priority === undefined ? initialMetadata.priority : command.priority,
      assigneeIds: command.assigneeIds ?? initialMetadata.assigneeIds,
      dueDate: command.dueDate === undefined ? initialMetadata.dueDate : taskDate(command.dueDate)
    }
  }
}

type Field = TaskUploadField['field']
export interface RemoteChange {
  field: Field
  conflict: boolean
}
function differences(value: TaskEditorDraft, base: TaskEditorDraft): Set<Field> {
  const fields = new Set(Object.keys(changedMetadata(value.metadata, base.metadata)) as Field[])
  if (value.content.name !== base.content.name) fields.add('name')
  if (value.content.description !== base.content.description) fields.add('description')
  return fields
}

export function useTaskSourceEditor(
  item: TaskItem,
  run: TaskSourceControls['run'],
  statusLocked: boolean,
  members: TaskEditOptions['members']
): TaskSourceEditor {
  const perform = useUndo()
  const [uploaded, setUploaded] = useState<TaskUploadField[]>([])
  const waiting = item.task.pendingEdit?.mappingEvent ? undefined : item.task.pendingEdit
  const current = useMemo(() => remoteDraft(item), [item])
  const fallback = useMemo(() => pendingDraft(item, current), [item, current])
  const [stored, setStored] = useTabDraft(
    `tracker-content:${item.task.vendor}:${item.task.accountId}:${item.task.listId}:${item.task.id}`,
    editorDraftSchema,
    fallback
  )
  const normalized = statusLocked
    ? {
        ...stored,
        initialMetadata: { ...stored.initialMetadata, status: current.metadata.status },
        metadata: { ...stored.metadata, status: current.metadata.status }
      }
    : stored
  const baselineContent = useMemo(() => taskEditorContent(stored.baseline), [stored.baseline])
  const dirty =
    Boolean(waiting) ||
    ((!sameTaskContent(normalized.content, baselineContent) ||
      !sameMetadata(normalized.metadata, normalized.initialMetadata)) &&
      (!sameTaskContent(normalized.content, current.content) ||
        !sameMetadata(normalized.metadata, current.metadata)))
  const draft = dirty ? normalized : current
  const changes = dirty
    ? taskDraftChanges(
        {
          baseline: { ...draft.baseline, description: baselineContent.description },
          ...draft.content,
          ...changedMetadata(draft.metadata, draft.initialMetadata)
        },
        members
      )
    : []
  const lastField = useRef('name')
  const isDirty = useRef(dirty)
  const latest = useRef(draft)
  useLayoutEffect(() => {
    latest.current = draft
    isDirty.current = dirty
  }, [draft, dirty])
  const [error, setError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const pending = useRef<Promise<string | null> | null>(null)
  const base = {
    ...draft,
    content: dirty ? baselineContent : current.content,
    metadata: draft.initialMetadata
  }
  const local = differences(draft, base)
  const remaining = differences(draft, current)
  const remoteChanges = [...differences(current, base)]
    .filter((field) => remaining.has(field))
    .map((field) => ({ field, conflict: local.has(field) }))
  const update = (next: TaskEditorDraft, field?: string): void => {
    if (field) {
      lastField.current = field
      setUploaded([])
    }
    latest.current = next
    setStored(next)
  }
  const discard = async (): Promise<string | null> => {
    if (waiting) {
      const reply = await run({ action: 'discardEdit', workItemId: item.id })
      if (!reply.ok) return reply.error
    }
    update(current)
    setUploaded([])
    setError(null)
    return null
  }
  const discardWithUndo = (): void => {
    const removed = latest.current
    void perform({
      message: 'Draft discarded',
      seconds: 30,
      run: discard,
      undo: async () => {
        if (isDirty.current) return 'Another draft is open.'
        update(removed)
        return null
      }
    })
  }
  const upload = (): Promise<string | null> => {
    if (pending.current) return pending.current
    const submitted = latest.current
    setUploaded([])
    setUploading(true)
    const submit = async (): Promise<string | null> => {
      return await (async () => {
        if (!submitted.content.name.trim()) return 'Work item name is required'
        const { baseline, metadata, initialMetadata } = submitted
        const initialContent = taskEditorContent(baseline)
        const content = {
          name: submitted.content.name.trim(),
          description:
            submitted.content.description === initialContent.description
              ? baseline.description
              : await convertHtmlToMarkdown(submitted.content.description)
        }
        const reply = await run({
          action: 'edit',
          workItemId: item.id,
          association: {
            taskId: item.task.id,
            accountId: item.task.accountId,
            listId: item.task.listId
          },
          baseline,
          ...content,
          ...changedMetadata(metadata, initialMetadata)
        })
        if (!reply.ok) return reply.error
        const saved = reply.items.find(({ id }) => id === item.id)
        if (!saved) return 'Uploaded task was not returned. Refresh before retrying.'
        setUploaded(reply.fields)
        const next = remoteDraft(saved)
        const unchanged =
          sameTaskContent(latest.current.content, submitted.content) &&
          sameMetadata(latest.current.metadata, submitted.metadata)
        update(
          unchanged
            ? next
            : { ...next, content: latest.current.content, metadata: latest.current.metadata }
        )
        return null
      })().catch(() => {
        return 'Changes could not be uploaded.'
      })
    }
    const result = submit().then((failure) => {
      pending.current = null
      setUploading(false)
      setError(failure)
      return failure
    })
    pending.current = result
    return result
  }
  useTabGuard('task-content', {
    dirty,
    describe: () => ({
      id: `task:${item.id}`,
      name: item.name,
      type: 'Tracker change',
      project: projectStore.get(item.projectId)?.name,
      changes: changes.map(({ label }) => ({ label }))
    }),
    uploadTo: taskSourceNames[item.task.vendor].label,
    save: upload,
    keep: () => null,
    discard
  })
  return {
    ...draft.content,
    metadata: draft.metadata,
    setName: (name) =>
      update({ ...latest.current, content: { ...latest.current.content, name } }, 'name'),
    setDescription: (description) =>
      update(
        { ...latest.current, content: { ...latest.current.content, description } },
        'description'
      ),
    updateMetadata: (patch) =>
      update(
        { ...latest.current, metadata: { ...latest.current.metadata, ...patch } },
        Object.keys(patch)[0]
      ),
    changes,
    lastField,
    dirty,
    remoteChanges,
    uploaded,
    uploading,
    retry: Boolean(waiting || error),
    error:
      waiting?.state === 'conflict' &&
      !remoteChanges.some((change) => change.conflict) &&
      waiting.error?.startsWith('This task changed in ')
        ? null
        : (error ?? waiting?.error ?? null),
    upload,
    discard: discardWithUndo
  }
}
