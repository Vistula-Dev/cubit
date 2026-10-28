import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTabGuard, useTabValue } from '../../components/tabContext'
import { convertHtmlToMarkdown } from '../../utils/convertHtmlToMarkdown'
import type { WorkItemContentEditor } from '../../components/WorkItemContentFields'
import { clickUpEditorContent, sameClickUpContent, type ClickUpContent } from './clickUpContent'
import type { ClickUpSnapshot, useClickUp } from './useClickUp'

export interface ClickUpWorkItemEditor extends WorkItemContentEditor {
  status: string
  setStatus: (status: string) => void
  dirty: boolean
  changed: boolean
  uploading: boolean
  error: string | null
  upload: () => Promise<string | null>
  discard: () => void
}

interface ClickUpEditorDraft {
  baseline: ClickUpContent
  content: ClickUpContent
}

export function useClickUpWorkItemEditor(
  item: ClickUpSnapshot['items'][number],
  run: ReturnType<typeof useClickUp>['run'],
  statusLocked: boolean
): ClickUpWorkItemEditor {
  const current = useMemo(
    () => ({
      name: item.name,
      description: item.description,
      status: item.task.status
    }),
    [item.name, item.description, item.task.status]
  )
  const fallback = useMemo(
    () =>
      item.task.pendingEdit
        ? {
            baseline: item.task.pendingEdit.command.baseline,
            content: clickUpEditorContent({
              ...item.task.pendingEdit.command,
              status:
                item.task.pendingEdit.command.status ??
                item.task.pendingEdit.command.baseline.status
            })
          }
        : { baseline: current, content: clickUpEditorContent(current) },
    [current, item.task.pendingEdit]
  )
  const [stored, setStored] = useTabValue<ClickUpEditorDraft>(
    `clickup-content:${item.task.accountId}:${item.task.listId}:${item.task.id}`,
    fallback
  )
  const storedBaseline = useMemo(
    () => (statusLocked ? { ...stored.baseline, status: current.status } : stored.baseline),
    [stored.baseline, statusLocked, current.status]
  )
  const storedContent = statusLocked
    ? { ...stored.content, status: current.status }
    : stored.content
  const storedInitial = useMemo(() => clickUpEditorContent(storedBaseline), [storedBaseline])
  const dirty = !sameClickUpContent(storedContent, storedInitial)
  const baseline = dirty ? storedBaseline : current
  const initial = useMemo(() => clickUpEditorContent(baseline), [baseline])
  const draft = dirty ? storedContent : initial
  const latest = useRef(draft)
  useLayoutEffect(() => {
    latest.current = draft
  }, [draft])
  const [error, setError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const pending = useRef<Promise<string | null> | null>(null)
  const changed = !sameClickUpContent(current, baseline)
  const update = (content: ClickUpContent): void => {
    latest.current = content
    setStored({ baseline, content })
  }
  const discard = (): void => {
    latest.current = clickUpEditorContent(current)
    setStored({ baseline: current, content: latest.current })
    setError(null)
  }
  const upload = (): Promise<string | null> => {
    if (pending.current) return pending.current
    const submitted = { ...latest.current }
    setUploading(true)
    const result = (async (): Promise<string | null> => {
      try {
        if (!submitted.name.trim()) throw new Error('Work item name is required')
        const content = {
          name: submitted.name.trim(),
          description:
            submitted.description === initial.description
              ? baseline.description
              : await convertHtmlToMarkdown(submitted.description)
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
          ...(!statusLocked && submitted.status !== baseline.status
            ? { status: submitted.status }
            : {})
        })
        if (!reply.ok) throw new Error(reply.error)
        const saved = reply.items.find(({ id }) => id === item.id)
        if (!saved) throw new Error('Uploaded task was not returned. Refresh before retrying.')
        const savedContent = { ...content, status: saved.task.status }
        setStored({
          baseline: savedContent,
          content: sameClickUpContent(latest.current, submitted)
            ? clickUpEditorContent(savedContent)
            : latest.current
        })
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
    ...draft,
    setName: (name) => update({ ...latest.current, name }),
    setDescription: (description) => update({ ...latest.current, description }),
    setStatus: (status) => update({ ...latest.current, status }),
    dirty,
    changed,
    uploading,
    error,
    upload,
    discard
  }
}
