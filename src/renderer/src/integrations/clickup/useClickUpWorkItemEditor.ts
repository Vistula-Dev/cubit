import { z } from 'zod'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTabGuard, useTabValue } from '../../components/tabContext'
import { convertHtmlToMarkdown } from '../../utils/convertHtmlToMarkdown'
import type { WorkItemContentEditor } from '../../components/WorkItemContentFields'
import { clickUpEditSchema } from '../../../../shared/integrations/clickup/metadata'
import { clickUpPriorities } from '../../../../shared/integrations/clickup/metadata'
import { clickUpDate } from '../../../../shared/integrations/clickup/date'
import { clickUpEditorContent, sameClickUpContent } from './clickUpContent'
import {
  metadataDraft,
  sameMetadata,
  type ClickUpMetadata,
  type ClickUpTaskItem
} from './clickUpMetadata'
import type { useClickUp } from './useClickUp'

export interface ClickUpWorkItemEditor extends WorkItemContentEditor {
  metadata: ClickUpMetadata
  updateMetadata: (patch: Partial<ClickUpMetadata>) => void
  dirty: boolean
  changed: boolean
  uploading: boolean
  error: string | null
  upload: () => Promise<string | null>
  discard: () => void
}

const editorMetadataSchema = z.object({
  status: z.string(),
  priority: z.number().nullable(),
  assigneeIds: z.array(z.number()),
  dueDate: z.string(),
  labels: z.array(z.string())
})
const editorDraftSchema = z.object({
  baseline: clickUpEditSchema.shape.baseline,
  content: z.object({ name: z.string(), description: z.string() }),
  initialMetadata: editorMetadataSchema,
  metadata: editorMetadataSchema
})
type ClickUpEditorDraft = z.infer<typeof editorDraftSchema>

function remoteDraft(item: ClickUpTaskItem): ClickUpEditorDraft {
  const current = metadataDraft(item)
  return {
    baseline: current.baseline,
    content: clickUpEditorContent(item),
    initialMetadata: current.value,
    metadata: current.value
  }
}

function pendingDraft(item: ClickUpTaskItem, current: ClickUpEditorDraft): ClickUpEditorDraft {
  const command = item.task.pendingEdit?.command
  if (!command) return current
  const priorityIndex = clickUpPriorities.indexOf(
    command.baseline.priority as (typeof clickUpPriorities)[number]
  )
  const initialMetadata = {
    status: command.baseline.status,
    labels: command.baseline.labels ?? current.metadata.labels,
    priority:
      command.baseline.priority === undefined
        ? current.metadata.priority
        : priorityIndex < 0
          ? null
          : priorityIndex + 1,
    assigneeIds: command.baseline.assigneeIds ?? current.metadata.assigneeIds,
    dueDate:
      command.baseline.dueDate === undefined
        ? current.metadata.dueDate
        : clickUpDate(command.baseline.dueDate)
  }
  return {
    baseline: command.baseline,
    content: clickUpEditorContent(command),
    initialMetadata,
    metadata: {
      status: command.status ?? initialMetadata.status,
      labels: command.labels ?? initialMetadata.labels,
      priority: command.priority === undefined ? initialMetadata.priority : command.priority,
      assigneeIds: command.assigneeIds ?? initialMetadata.assigneeIds,
      dueDate:
        command.dueDate === undefined ? initialMetadata.dueDate : clickUpDate(command.dueDate)
    }
  }
}

export function useClickUpWorkItemEditor(
  item: ClickUpTaskItem,
  run: ReturnType<typeof useClickUp>['run'],
  statusLocked: boolean
): ClickUpWorkItemEditor {
  const current = useMemo(() => remoteDraft(item), [item])
  const fallback = useMemo(() => pendingDraft(item, current), [item, current])
  const [stored, setStored] = useTabValue(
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
  const dirty =
    (!sameClickUpContent(normalized.content, clickUpEditorContent(normalized.baseline)) ||
      !sameMetadata(normalized.metadata, normalized.initialMetadata)) &&
    (!sameClickUpContent(normalized.content, current.content) ||
      !sameMetadata(normalized.metadata, current.metadata))
  const draft = dirty ? normalized : current
  const latest = useRef(draft)
  useLayoutEffect(() => {
    latest.current = draft
  }, [draft])
  const [error, setError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const pending = useRef<Promise<string | null> | null>(null)
  const changed =
    !sameClickUpContent(current.baseline, draft.baseline) ||
    !sameMetadata(current.metadata, draft.initialMetadata)
  const update = (next: ClickUpEditorDraft): void => {
    latest.current = next
    setStored(next)
  }
  const discard = (): void => {
    update(current)
    setError(null)
  }
  const upload = (): Promise<string | null> => {
    if (pending.current) return pending.current
    const submitted = latest.current
    setUploading(true)
    const result = (async (): Promise<string | null> => {
      try {
        if (!submitted.content.name.trim()) throw new Error('Work item name is required')
        const { baseline, metadata, initialMetadata } = submitted
        const initialContent = clickUpEditorContent(baseline)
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
          ...(JSON.stringify([...metadata.labels].sort()) !==
          JSON.stringify([...initialMetadata.labels].sort())
            ? { labels: metadata.labels }
            : {}),
          ...(!statusLocked && metadata.status !== initialMetadata.status
            ? { status: metadata.status }
            : {}),
          ...(metadata.priority !== initialMetadata.priority
            ? { priority: metadata.priority }
            : {}),
          // ClickUp anchors dates without a time at 04:00 local time.
          ...(metadata.dueDate !== initialMetadata.dueDate
            ? {
                dueDate: metadata.dueDate
                  ? new Date(`${metadata.dueDate}T04:00:00`).getTime()
                  : null
              }
            : {}),
          ...(!sameMetadata(
            { ...initialMetadata, assigneeIds: metadata.assigneeIds },
            initialMetadata
          )
            ? { assigneeIds: metadata.assigneeIds }
            : {})
        })
        if (!reply.ok) throw new Error(reply.error)
        const saved = reply.items.find(({ id }) => id === item.id)
        if (!saved) throw new Error('Uploaded task was not returned. Refresh before retrying.')
        const next = remoteDraft(saved)
        const unchanged =
          sameClickUpContent(latest.current.content, submitted.content) &&
          sameMetadata(latest.current.metadata, submitted.metadata)
        update(
          unchanged
            ? next
            : { ...next, content: latest.current.content, metadata: latest.current.metadata }
        )
        setError(null)
        return null
      } catch (cause) {
        const message =
          cause instanceof Error ? cause.message : 'ClickUp changes could not be uploaded.'
        setError(message)
        return message
      }
    })().finally(() => {
      pending.current = null
      setUploading(false)
    })
    pending.current = result
    return result
  }
  useTabGuard('clickup-content', { dirty, saveLabel: 'Upload', save: upload, discard })
  return {
    ...draft.content,
    metadata: draft.metadata,
    setName: (name) => update({ ...latest.current, content: { ...latest.current.content, name } }),
    setDescription: (description) =>
      update({ ...latest.current, content: { ...latest.current.content, description } }),
    updateMetadata: (patch) =>
      update({ ...latest.current, metadata: { ...latest.current.metadata, ...patch } }),
    dirty,
    changed,
    uploading,
    error,
    upload,
    discard
  }
}
