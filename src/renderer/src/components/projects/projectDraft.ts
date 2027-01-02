import { z } from 'zod'
import type { ComparedFieldDefinition } from '../CompareVersions'
import type { DraftChange } from '../workbench/tabContext'
import { sameValue } from '../../../../shared/sameValue'
import { projectNameMaxLength, type Project } from '../../../../shared/projects'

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
export type ProjectField = keyof ProjectDraft

/** The edited fields, and the saved value from which the editing of each one started. */
export const projectEditsSchema = z.object({
  changes: projectDraftSchema.partial(),
  base: projectDraftSchema.partial()
})
export type ProjectEdits = z.infer<typeof projectEditsSchema>
export const noEdits: ProjectEdits = { changes: {}, base: {} }

export const projectFieldDefinitions: Record<ProjectField, ComparedFieldDefinition> = {
  name: { label: 'Name', text: 'line' },
  color: { label: 'Color', color: true },
  description: { label: 'Description', text: 'rich' },
  commitInstructions: { label: 'Commit message instructions', text: 'plain' },
  branchInstructions: { label: 'Branch naming instructions', text: 'plain' },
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

export interface ProjectSectionDefinition {
  title: string
  fields: ProjectField[]
  /** When Cubit starts to use a saved change, if that is not at once. */
  effect?: string
}

/** The parts of the Project settings that are saved independently, in the order of the view. */
export const projectSections = {
  general: { title: 'General', fields: ['name', 'description', 'color'] },
  commitInstructions: {
    title: projectFieldDefinitions.commitInstructions.label,
    fields: ['commitInstructions'],
    effect: 'Used for the next commit message'
  },
  branchInstructions: {
    title: projectFieldDefinitions.branchInstructions.label,
    fields: ['branchInstructions'],
    effect: 'Used for the next branch name'
  },
  standards: {
    title: projectFieldDefinitions.standardsFiles.label,
    fields: ['standardsFiles'],
    effect: 'Used from the next Review on'
  },
  checks: {
    title: projectFieldDefinitions.checks.label,
    fields: ['checks'],
    effect: 'Used the next time checks run'
  }
} satisfies Record<string, ProjectSectionDefinition>
export type ProjectSectionKey = keyof typeof projectSections

export function fieldsOf(values: Partial<ProjectDraft>): ProjectField[] {
  return Object.keys(values) as ProjectField[]
}

export function pick(values: Partial<ProjectDraft>, fields: ProjectField[]): Partial<ProjectDraft> {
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
    checks: project.checks,
    standardsFiles: project.standardsFiles ?? [],
    branchInstructions: project.branchInstructions,
    commitInstructions: project.commitInstructions
  }
}

export function projectChanges(saved: ProjectDraft, edited: ProjectDraft): DraftChange[] {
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
export function normalize(changes: Partial<ProjectDraft>): Partial<ProjectDraft> {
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

export function invalidReason({ name, checks }: Partial<ProjectDraft>): string | null {
  if (name === '') return 'Enter a Project name.'
  if (name && name.length > projectNameMaxLength)
    return `Shorten the Project name to ${projectNameMaxLength} characters.`
  if (checks?.some((check) => !check.name || !check.script))
    return 'Add a name and a shell script to every check.'
  return null
}

/** Replaces the edits of some fields and keeps all others. */
export function replaceEdits(
  current: ProjectEdits,
  fields: ProjectField[],
  edits: ProjectEdits
): ProjectEdits {
  const others = fieldsOf(current.changes).filter((field) => !fields.includes(field))
  return {
    changes: { ...pick(current.changes, others), ...edits.changes },
    base: { ...pick(current.base, others), ...edits.base }
  }
}

/** Removes the edits that a save stored. Later edits stay and continue from the stored values. */
export function settle(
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
