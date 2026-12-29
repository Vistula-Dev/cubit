import { savedFlag, savedText } from '../../utils/savedValues'
import { useLayoutEffect, useRef, useState } from 'react'
import { useTabGuard, useTabDraft } from '../workbench/tabContext'
import { projectStore } from '../workbench/entityStores'
import type { WorkItem } from '../../models/WorkItem'

export interface WorkItemDraft {
  name: string
  description: string
  assistanceMode: boolean
}

export interface WorkItemEditor extends WorkItemDraft {
  setName: (name: string) => void
  setDescription: (description: string) => void
  setAssistanceMode: (assistanceMode: boolean) => void
  error: string | null
  save: () => Promise<string | null>
}

export function useWorkItemEditor(
  workItem: WorkItem,
  onEdit: (draft: WorkItemDraft) => Promise<string | null>
): WorkItemEditor {
  const [name, setNameValue] = useTabDraft('work-item-name', savedText, workItem.name)
  const [description, setDescriptionValue] = useTabDraft(
    'work-item-description',
    savedText,
    workItem.description
  )
  const [assistanceMode, setAssistanceModeValue] = useTabDraft(
    'work-item-assistance',
    savedFlag,
    workItem.assistanceMode
  )
  const [error, setError] = useState<string | null>(null)
  const draft = useRef<WorkItemDraft>({ name, description, assistanceMode })
  useLayoutEffect(() => {
    draft.current = { name, description, assistanceMode }
  }, [name, description, assistanceMode])
  const setName = (name: string): void => {
    draft.current.name = name
    setNameValue(name)
  }
  const setDescription = (description: string): void => {
    draft.current.description = description
    setDescriptionValue(description)
  }
  const setAssistanceMode = (assistanceMode: boolean): void => {
    draft.current.assistanceMode = assistanceMode
    setAssistanceModeValue(assistanceMode)
  }
  const queue = useRef<Promise<string | null> | null>(null)
  const save = (): Promise<string | null> => {
    const originalName = workItem.externalTask ? workItem.name : draft.current.name
    const next = {
      ...draft.current,
      name: originalName.trim(),
      description: workItem.externalTask ? workItem.description : draft.current.description
    }
    if (
      !queue.current &&
      next.name === workItem.name &&
      next.description === workItem.description &&
      next.assistanceMode === workItem.assistanceMode
    ) {
      setError(null)
      if (originalName !== next.name) setName(next.name)
      return Promise.resolve(null)
    }
    const result: Promise<string | null> = (queue.current ?? Promise.resolve(null))
      .then(async () => {
        if (!next.name) return 'Work item name is required'
        return onEdit(next)
      })
      .then((message) => {
        setError(message)
        if (!message && draft.current.name === originalName) setName(next.name)
        return message
      })
      .finally(() => {
        if (queue.current === result) queue.current = null
      })
    queue.current = result
    return result
  }
  const nameChanged = !workItem.externalTask && name !== workItem.name
  const descriptionChanged = !workItem.externalTask && description !== workItem.description
  const assistanceChanged = assistanceMode !== workItem.assistanceMode
  useTabGuard('work-item-edit', {
    dirty: nameChanged || descriptionChanged || assistanceChanged,
    describe: () => ({
      id: `work-item:${workItem.id}`,
      name: workItem.name,
      type: 'Work Item',
      project: projectStore.get(workItem.projectId)?.name,
      changes: [
        ...(nameChanged ? [{ label: 'Title' }] : []),
        ...(descriptionChanged
          ? [
              {
                label: 'Description',
                text: { saved: workItem.description, edited: description, html: true }
              }
            ]
          : []),
        ...(assistanceChanged ? [{ label: 'Assistance mode' }] : [])
      ]
    }),
    save,
    discard: () => {
      setName(workItem.name)
      setDescription(workItem.description)
      setAssistanceMode(workItem.assistanceMode)
      setError(null)
    }
  })
  return {
    name,
    setName,
    description,
    setDescription,
    assistanceMode,
    setAssistanceMode,
    error,
    save
  }
}
