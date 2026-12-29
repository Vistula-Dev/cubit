import { z } from 'zod'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTabGuard, useTabDraft, type DraftChange } from '../workbench/tabContext'
import type { Project } from '../../../../shared/projects'

// Drafts may be incomplete, so this is looser than the saved Project.
const projectDraftSchema = z.object({
  name: z.string(),
  description: z.string(),
  color: z.string(),
  commitInstructions: z.string(),
  branchInstructions: z.string(),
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

function sameChecks(a: ProjectDraft['checks'], b: ProjectDraft['checks']): boolean {
  return (
    a.length === b.length &&
    a.every((check, index) => {
      const other = b[index]
      return check.id === other.id && check.name === other.name && check.script === other.script
    })
  )
}

function projectChanges(saved: ProjectDraft, edited: ProjectDraft): DraftChange[] {
  const changes: DraftChange[] = []
  if (saved.name !== edited.name) changes.push({ label: 'Name' })
  if (saved.color !== edited.color) changes.push({ label: 'Color' })
  if (saved.description !== edited.description)
    changes.push({
      label: 'Description',
      text: { saved: saved.description, edited: edited.description, html: true }
    })
  if (saved.commitInstructions !== edited.commitInstructions)
    changes.push({
      label: 'Commit message instructions',
      text: { saved: saved.commitInstructions, edited: edited.commitInstructions }
    })
  if (saved.branchInstructions !== edited.branchInstructions)
    changes.push({
      label: 'Branch name instructions',
      text: { saved: saved.branchInstructions, edited: edited.branchInstructions }
    })
  if (
    saved.standardsFiles.length !== edited.standardsFiles.length ||
    saved.standardsFiles.some((file, index) => file !== edited.standardsFiles[index])
  )
    changes.push({ label: 'Project standards' })
  if (!sameChecks(saved.checks, edited.checks)) changes.push({ label: 'Automated checks' })
  return changes
}

function sameDraft(a: ProjectDraft, b: ProjectDraft): boolean {
  return !projectChanges(a, b).length
}

export function useProjectEditor(project: Project, onEdit: EditProject): ProjectEditor {
  const original: ProjectDraft = useMemo(
    () => ({
      name: project.name,
      description: project.description,
      color: project.color,
      checks: project.checks,
      standardsFiles: project.standardsFiles ?? [],
      branchInstructions: project.branchInstructions,
      commitInstructions: project.commitInstructions
    }),
    [project]
  )
  const [draft, setDraft] = useTabDraft('project-draft', projectDraftSchema, original)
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
    if (!queue.current && sameDraft(next, original)) {
      setError(null)
      if (!sameDraft(snapshot, next)) {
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
        return onEdit(next)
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
    dirty: !sameDraft(draft, original),
    describe: () => ({
      id: `project:${project.id}`,
      name: project.name,
      type: 'Project',
      changes: projectChanges(original, draft)
    }),
    save,
    discard: () => {
      current.current = original
      setDraft(original)
      setError(null)
    }
  })
  return { draft, update, save, error }
}
