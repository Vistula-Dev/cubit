import { useLayoutEffect, useMemo, useRef } from 'react'
import { useTabDraft, useTabGuard } from '../workbench/tabContext'
import type { Project } from '../../../../shared/projects'
import {
  changedFields,
  invalidReason,
  noEdits,
  normalize,
  projectChanges,
  projectDraft,
  projectEditsSchema,
  type ProjectDraft,
  type ProjectEdits,
  type ProjectSectionKey
} from './projectDraft'
import {
  useProjectSection,
  type EditProject,
  type ProjectEditsStore,
  type ProjectSection
} from './useProjectSection'

export interface ProjectEditor {
  draft: ProjectDraft
  sections: Record<ProjectSectionKey, ProjectSection>
}

export function useProjectEditor(project: Project, onEdit: EditProject): ProjectEditor {
  const original = useMemo(() => projectDraft(project), [project])
  const [edits, setEdits] = useTabDraft('project-draft', projectEditsSchema, noEdits)
  const draft = useMemo(() => ({ ...original, ...edits.changes }), [original, edits])
  const latest = useRef(edits)
  useLayoutEffect(() => {
    latest.current = edits
  }, [edits])
  const replace = (next: ProjectEdits): void => {
    latest.current = next
    setEdits(next)
  }
  const store: ProjectEditsStore = { project, original, edits, latest, replace, onEdit }
  const sections = {
    general: useProjectSection('general', store),
    commitInstructions: useProjectSection('commitInstructions', store),
    branchInstructions: useProjectSection('branchInstructions', store),
    standards: useProjectSection('standards', store),
    checks: useProjectSection('checks', store)
  }
  useTabGuard('project-edit', {
    dirty: changedFields(original, edits.changes).length > 0,
    describe: () => ({
      id: `project:${project.id}`,
      name: project.name,
      type: 'Project',
      changes: projectChanges(original, draft)
    }),
    save: async () => {
      const errors = await Promise.all(Object.values(sections).map(({ save }) => save()))
      return [...new Set(errors)].filter((error) => error !== null).join(' ') || null
    },
    saveIssue: () => invalidReason(normalize(latest.current.changes)),
    keep: () => null,
    discard: () => replace(noEdits)
  })
  return { draft, sections }
}
