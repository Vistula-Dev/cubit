import { z } from 'zod'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ComparedFieldDefinition } from '../CompareVersions'
import {
  useVersionComparison,
  type Resolution,
  type VersionComparison,
  type WriteResult
} from '../useVersionComparison'
import { projectStore } from '../workbench/entityStores'
import { useTabGuard, useTabDraft, type DraftChange } from '../workbench/tabContext'
import { sameValue } from '../../../../shared/sameValue'
import type { Project, ProjectChanges, ProjectReply } from '../../../../shared/projects'

// Drafts may be incomplete, so this is looser than the saved Project.
const projectDraftSchema = z.object({
  name: z.string(),
  description: z.string(),
  color: z.string(),
  delivery: z.enum(['local', 'github']).optional(),
  commitInstructions: z.string(),
  branchInstructions: z.string(),
  checks: z.array(z.object({ id: z.string(), name: z.string(), script: z.string() })),
  standardsFiles: z.array(z.string())
})
export type ProjectDraft = z.infer<typeof projectDraftSchema>
type ProjectField = keyof ProjectDraft

/** The edited fields, and the saved value from which the editing of each one started. */
const projectEditsSchema = z.object({
  changes: projectDraftSchema.partial(),
  base: projectDraftSchema.partial()
})
type ProjectEdits = z.infer<typeof projectEditsSchema>
const noEdits: ProjectEdits = { changes: {}, base: {} }

export type EditProject = (
  changes: ProjectChanges,
  base: ProjectChanges
) => Promise<ProjectReply<'edit'>>

export interface ProjectEditor {
  draft: ProjectDraft
  comparison: VersionComparison
  update: (fields: Partial<ProjectDraft>) => void
  error: string | null
  save: () => Promise<string | null>
}

export const projectFieldDefinitions: Record<ProjectField, ComparedFieldDefinition> = {
  name: { label: 'Name', text: 'line' },
  color: { label: 'Color', color: true },
  delivery: {
    label: 'Delivery',
    format: (delivery) =>
      delivery === 'local'
        ? 'Merge locally'
        : delivery === 'github'
          ? 'GitHub pull request'
          : 'Choose delivery'
  },
  description: { label: 'Description', text: 'rich' },
  commitInstructions: { label: 'Commit message instructions', text: 'plain' },
  branchInstructions: { label: 'Branch name instructions', text: 'plain' },
  standardsFiles: {
    label: 'Project standards',
    format: (files) => (files as ProjectDraft['standardsFiles']).join('\n')
  },
  checks: {
    label: 'Automated checks',
    format: (checks) =>
      (checks as ProjectDraft['checks']).map(({ name, script }) => `${name}: ${script}`).join('\n')
  }
}

function fieldsOf(values: Partial<ProjectDraft>): ProjectField[] {
  return Object.keys(values) as ProjectField[]
}

function pick(values: Partial<ProjectDraft>, fields: ProjectField[]): Partial<ProjectDraft> {
  return Object.fromEntries(
    fields.flatMap((field) => (values[field] === undefined ? [] : [[field, values[field]]]))
  )
}

function sameField(
  a: Partial<ProjectDraft>,
  b: Partial<ProjectDraft>,
  field: ProjectField
): boolean {
  return sameValue(a[field], b[field])
}

export function changedFields(
  saved: Partial<ProjectDraft>,
  edited: Partial<ProjectDraft>
): ProjectField[] {
  return fieldsOf(edited).filter((field) => !sameField(saved, edited, field))
}

/** The editable fields of a saved Project. */
export function projectDraft(project: Project): ProjectDraft {
  return {
    name: project.name,
    description: project.description,
    color: project.color,
    delivery: project.delivery,
    checks: project.checks,
    standardsFiles: project.standardsFiles ?? [],
    branchInstructions: project.branchInstructions,
    commitInstructions: project.commitInstructions
  }
}

function projectChanges(saved: ProjectDraft, edited: ProjectDraft): DraftChange[] {
  const changed = new Set(changedFields(saved, edited))
  return (Object.keys(projectFieldDefinitions) as ProjectField[])
    .filter((field) => changed.has(field))
    .map((field) => {
      const { label, text } = projectFieldDefinitions[field]
      if (text !== 'plain' && text !== 'rich') return { label }
      return {
        label,
        text: {
          saved: String(saved[field]),
          edited: String(edited[field]),
          html: text === 'rich'
        }
      }
    })
}

/** The changes as a save stores them. */
function normalize(changes: Partial<ProjectDraft>): Partial<ProjectDraft> {
  const { name, checks } = changes
  return {
    ...changes,
    ...(name !== undefined && { name: name.trim() }),
    ...(checks && {
      checks: checks.map((check) => ({
        ...check,
        name: check.name.trim(),
        script: check.script.trim()
      }))
    })
  }
}

function invalidReason({ name, checks }: Partial<ProjectDraft>): string | null {
  if (name === '') return 'Project name is required'
  if (checks?.some((check) => !check.name || !check.script))
    return 'Each check needs a name and a shell script'
  return null
}

/** Removes the edits that a save stored. Later edits stay and continue from the stored values. */
function settle(
  current: ProjectEdits,
  submitted: Partial<ProjectDraft>,
  stored: ProjectDraft
): ProjectEdits {
  const kept = fieldsOf(current.changes).filter(
    (field) => !(field in submitted) || !sameField(current.changes, submitted, field)
  )
  const continued = kept.filter((field) => field in submitted)
  return {
    changes: pick(current.changes, kept),
    base: { ...pick(current.base, kept), ...pick(stored, continued) }
  }
}

export function useProjectEditor(project: Project, onEdit: EditProject): ProjectEditor {
  const original = useMemo(() => projectDraft(project), [project])
  const [edits, setEdits] = useTabDraft('project-draft', projectEditsSchema, noEdits)
  const draft = useMemo(() => ({ ...original, ...edits.changes }), [original, edits])
  const current = useRef(edits)
  useLayoutEffect(() => {
    current.current = edits
  }, [edits])
  const [error, setError] = useState<string | null>(null)
  const queue = useRef<Promise<WriteResult> | null>(null)
  const replace = (next: ProjectEdits): void => {
    current.current = next
    setEdits(next)
  }
  const update = (fields: Partial<ProjectDraft>): void => {
    const { changes, base } = current.current
    const edited = { ...changes, ...fields }
    // The saved values are about to change during a save, so an equal value can still be an edit.
    const kept = queue.current ? fieldsOf(edited) : changedFields(original, edited)
    replace({
      changes: pick(edited, kept),
      base: pick({ ...pick(original, fieldsOf(fields)), ...base }, kept)
    })
  }
  const write = async (resolution?: Resolution): Promise<WriteResult> => {
    const { changes: drafted, base } = current.current
    // A later edit is not part of what the user decided, so it stays a draft.
    const submitted = { ...drafted, ...resolution?.mine }
    const saved = projectDraft(projectStore.get(project.id) ?? project)
    const edited = normalize(submitted)
    const changes: Partial<ProjectDraft> = {
      ...pick(edited, changedFields(saved, edited)),
      ...normalize(resolution?.values ?? {})
    }
    const invalid = invalidReason(changes)
    if (invalid) return { error: invalid }
    if (fieldsOf(changes).length) {
      const reply = await onEdit(changes, { ...base, ...resolution?.base })
      if (!reply.ok)
        return {
          error: reply.error,
          refused: reply.conflict && pick(submitted, reply.conflict as ProjectField[])
        }
    }
    replace(settle(current.current, submitted, { ...saved, ...changes }))
    return { error: null }
  }
  /** Runs one write at a time, so that a later one compares with what the earlier one stored. */
  const enqueue = (resolution?: Resolution): Promise<WriteResult> => {
    const previous = queue.current ?? Promise.resolve()
    const result = previous
      .catch(() => null)
      .then(() => write(resolution))
      .finally(() => {
        if (queue.current === result) queue.current = null
      })
    queue.current = result
    return result
  }
  const comparison = useVersionComparison(enqueue)
  const save = async (): Promise<string | null> => {
    const message = await comparison.save()
    setError(message)
    return message
  }
  useTabGuard('project-edit', {
    dirty: changedFields(original, edits.changes).length > 0,
    describe: () => ({
      id: `project:${project.id}`,
      name: project.name,
      type: 'Project',
      changes: projectChanges(original, draft)
    }),
    save,
    saveIssue: () => invalidReason(normalize(current.current.changes)),
    keep: () => null,
    discard: () => {
      replace(noEdits)
      setError(null)
    }
  })
  return { draft, comparison, update, save, error }
}
