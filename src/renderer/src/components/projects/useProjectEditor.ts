import { z } from 'zod'
import { useLayoutEffect, useRef, useState } from 'react'
import { useTabGuard, useTabValue } from '../workbench/tabContext'
import type { Project } from '../../../../shared/projects'

// Drafts may be incomplete, so this is looser than the saved Project.
const projectDraftSchema = z.object({
  name: z.string(),
  description: z.string(),
  color: z.string(),
  commitInstructions: z.string(),
  checks: z.array(z.object({ id: z.string(), name: z.string(), script: z.string() })),
  standardsFiles: z.array(z.string())
})
export type ProjectDraft = z.infer<typeof projectDraftSchema>

export type EditProject = (draft: ProjectDraft) => Promise<string | null>

export interface ProjectEditor {
  draft: ProjectDraft
  update: (fields: Partial<ProjectDraft>) => void
  error: string | null
  save: () => Promise<string | null>
}

export function useProjectEditor(project: Project, onEdit: EditProject): ProjectEditor {
  const original: ProjectDraft = {
    name: project.name,
    description: project.description,
    color: project.color,
    checks: project.checks,
    standardsFiles: project.standardsFiles ?? [],
    commitInstructions: project.commitInstructions
  }
  const [draft, setDraft] = useTabValue('project-draft', projectDraftSchema, original)
  const current = useRef(draft)
  useLayoutEffect(() => {
    current.current = draft
  }, [draft])
  const [error, setError] = useState<string | null>(null)
  const queue = useRef<Promise<string | null> | null>(null)
  const update = (fields: Partial<ProjectDraft>): void => {
    current.current = { ...current.current, ...fields }
    setDraft(current.current)
  }
  const save = (): Promise<string | null> => {
    const snapshot = current.current
    const next = {
      ...snapshot,
      name: snapshot.name.trim(),
      checks: snapshot.checks.map((check) => ({
        ...check,
        name: check.name.trim(),
        script: check.script.trim()
      }))
    }
    if (!queue.current && JSON.stringify(next) === JSON.stringify(original)) {
      setError(null)
      if (JSON.stringify(snapshot) !== JSON.stringify(next)) {
        current.current = next
        setDraft(next)
      }
      return Promise.resolve(null)
    }
    const result: Promise<string | null> = (queue.current ?? Promise.resolve(null))
      .then(async () => {
        if (!next.name) return 'Project name is required'
        if (next.checks.some((check) => !check.name.trim() || !check.script.trim()))
          return 'Each check needs a name and a shell script'
        try {
          return await onEdit(next)
        } catch {
          return 'Project could not be saved. Try again.'
        }
      })
      .then((message) => {
        setError(message)
        if (!message && current.current === snapshot) {
          current.current = next
          setDraft(next)
        }
        return message
      })
      .finally(() => {
        if (queue.current === result) queue.current = null
      })
    queue.current = result
    return result
  }
  useTabGuard('project-edit', {
    dirty: JSON.stringify(draft) !== JSON.stringify(original),
    save,
    discard: () => {
      current.current = original
      setDraft(original)
      setError(null)
    }
  })
  return { draft, update, save, error }
}
