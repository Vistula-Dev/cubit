import { useId, useRef, useState, type RefObject } from 'react'
import {
  useVersionComparison,
  type Resolution,
  type VersionComparison,
  type WriteResult
} from '../useVersionComparison'
import { useStateBetweenPresses } from '../useStateBetweenPresses'
import type { SaveState } from '../SaveStatus'
import { projectStore } from '../workbench/entityStores'
import type { Project, ProjectChanges, ProjectReply } from '../../../../shared/projects'
import {
  changedFields,
  fieldsOf,
  invalidReason,
  normalize,
  pick,
  projectDraft,
  projectSections,
  replaceEdits,
  settle,
  type ProjectDraft,
  type ProjectEdits,
  type ProjectField,
  type ProjectSectionDefinition,
  type ProjectSectionKey
} from './projectDraft'

export type EditProject = (
  changes: ProjectChanges,
  base: ProjectChanges
) => Promise<ProjectReply<'edit'>>

/** The draft that all sections of one view edit. */
export interface ProjectEditsStore {
  project: Project
  original: ProjectDraft
  edits: ProjectEdits
  /** The newest edits, also those that were not drawn yet. */
  latest: RefObject<ProjectEdits>
  replace: (edits: ProjectEdits) => void
  onEdit: EditProject
}

/** What the last attempt to save a section came to. A successful one leaves nothing. */
type SaveAttempt = 'saving' | 'invalid' | { error: string } | null

/** A part of the Project settings that is saved independently of the others. */
export interface ProjectSection {
  /** The element to reveal when the user asks for this section. */
  id: string
  /** The element that says why the section is not saved. */
  reasonId: string
  title: string
  effect?: string
  /** Null while the user is editing and no save was tried yet. */
  state: SaveState | null
  comparison: VersionComparison
  update: (fields: Partial<ProjectDraft>) => void
  save: () => Promise<string | null>
}

function saveState(
  attempt: SaveAttempt,
  original: ProjectDraft,
  changes: Partial<ProjectDraft>
): SaveState | null {
  if (attempt === 'saving') return { status: 'saving' }
  if (!changedFields(original, changes).length) return { status: 'saved' }
  if (!attempt) return null
  if (attempt !== 'invalid')
    return { status: 'notSaved', reason: attempt.error, invalidInput: false }
  const reason = invalidReason(normalize(changes))
  return reason ? { status: 'notSaved', reason, invalidInput: true } : null
}

/** The state of edits that the tab restored, which no save of this view has tried. */
function restoredAttempt(original: ProjectDraft, changes: Partial<ProjectDraft>): SaveAttempt {
  if (!changedFields(original, changes).length) return null
  return invalidReason(normalize(changes)) ? 'invalid' : { error: 'Your last edits are only here.' }
}

export function useProjectSection(
  key: ProjectSectionKey,
  { project, original, edits, latest, replace, onEdit }: ProjectEditsStore
): ProjectSection {
  const id = useId()
  const { title, fields, effect }: ProjectSectionDefinition = projectSections[key]
  const changes = pick(edits.changes, fields)
  const [attempt, setAttempt] = useState(() => restoredAttempt(original, changes))
  const queue = useRef<Promise<WriteResult> | null>(null)
  const update = (edited: Partial<ProjectDraft>): void => {
    const { changes: previous, base } = latest.current
    const unedited = !changedFields(original, pick(previous, fields)).length
    const next = { ...pick(previous, fields), ...edited }
    // The saved values are about to change during a save, so an equal value can still be an edit.
    const kept = queue.current ? fieldsOf(next) : changedFields(original, next)
    replace(
      replaceEdits(latest.current, fields, {
        changes: pick(next, kept),
        base: pick({ ...pick(original, fieldsOf(edited)), ...base }, kept)
      })
    )
    const corrected = !invalidReason(normalize(pick(next, kept)))
    // A problem is over once its edits are gone or valid, so later typing must not show it again.
    setAttempt((current) =>
      current !== 'saving' && (unedited || (current === 'invalid' && corrected)) ? null : current
    )
  }
  const write = async (resolution?: Resolution): Promise<WriteResult> => {
    const { changes: drafted, base } = latest.current
    // A later edit is not part of what the user decided, so it stays a draft.
    const submitted = { ...pick(drafted, fields), ...resolution?.mine }
    const saved = projectDraft(projectStore.get(project.id) ?? project)
    const edited = normalize(submitted)
    const changed: Partial<ProjectDraft> = {
      ...pick(edited, changedFields(saved, edited)),
      ...normalize(resolution?.values ?? {})
    }
    const invalid = invalidReason(changed)
    if (invalid) {
      setAttempt('invalid')
      return { error: invalid }
    }
    if (fieldsOf(changed).length) {
      setAttempt('saving')
      const reply = await onEdit(changed, { ...pick(base, fields), ...resolution?.base })
      if (!reply.ok) {
        setAttempt({ error: reply.error })
        return {
          error: reply.error,
          refused: reply.conflict && pick(submitted, reply.conflict as ProjectField[])
        }
      }
    }
    replace(settle(latest.current, submitted, { ...saved, ...changed }))
    setAttempt(null)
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
  const state = useStateBetweenPresses(saveState(attempt, original, changes))
  return {
    id,
    reasonId: `${id}-reason`,
    title,
    effect,
    state,
    comparison,
    update,
    save: comparison.save
  }
}
