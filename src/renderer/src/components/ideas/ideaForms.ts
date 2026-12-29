import { formatRequirementNumber } from '../../../../shared/ideas/specificationIds.ts'
import type { Idea, IdeaSource, SpecificationRevision } from '../../../../shared/ideas/ideas'
import type {
  SpecificationDraft,
  SpecificationDraftRequirement,
  SpecificationTextField
} from '../../../../shared/ideas/specificationDraft'
import type { DraftChange } from '../workbench/tabContext'

export function sourceKey(source: IdeaSource): string {
  return `${source.conversationId}/${source.turnId}/${source.messageId}`
}

export function parseSources(keys: string[]): IdeaSource[] {
  return keys.map((key) => {
    const [conversationId, turnId, messageId] = key.split('/')
    return { conversationId, turnId, messageId }
  })
}

export function readSources(data: FormData, name: string): IdeaSource[] {
  return parseSources(
    String(data.get(name) ?? '')
      .split(',')
      .filter(Boolean)
  )
}

function requirementChanges(
  saved: SpecificationDraftRequirement[],
  edited: SpecificationDraftRequirement[]
): DraftChange[] {
  const text = (requirement: SpecificationDraftRequirement | undefined): string =>
    requirement
      ? [
          requirement.text.trim(),
          ...requirement.acceptanceCriteria.map((item) => `• ${item.text.trim()}`)
        ].join('\n')
      : ''
  const changes = edited.flatMap((requirement): DraftChange[] => {
    const previous = saved.find(({ id }) => id === requirement.id)
    const label = `Requirement ${formatRequirementNumber(requirement.number)}`
    const versions = { saved: text(previous), edited: text(requirement) }
    if (!previous) return [{ label: `${label} (added)`, text: versions }]
    return [
      ...(versions.saved !== versions.edited ? [{ label, text: versions }] : []),
      ...(versions.saved === versions.edited &&
      JSON.stringify(previous.acceptanceCriteria) !== JSON.stringify(requirement.acceptanceCriteria)
        ? [{ label: `${label} acceptance criteria` }]
        : []),
      ...(JSON.stringify(previous.sources) !== JSON.stringify(requirement.sources)
        ? [{ label: `${label} evidence` }]
        : [])
    ]
  })
  const removed = saved.flatMap((requirement): DraftChange[] =>
    edited.some(({ id }) => id === requirement.id)
      ? []
      : [
          {
            label: `Saved requirement ${formatRequirementNumber(requirement.number)} (removed)`,
            text: { saved: text(requirement), edited: '' }
          }
        ]
  )
  return [...changes, ...removed]
}

/** Names what a specification draft changes, including Idea context its revision lacks. */
export function specificationChanges(
  content: SpecificationDraft,
  idea: Idea,
  revision: SpecificationRevision | undefined
): DraftChange[] {
  const saved = revision?.content
  const field = (label: string, key: SpecificationTextField): DraftChange[] => {
    const text = { saved: saved?.[key] ?? '', edited: content[key] }
    // The schema trims the required fields only, and the dirty check follows it.
    const same =
      key === 'problem' || key === 'intendedBehavior'
        ? text.saved.trim() === text.edited.trim()
        : text.saved === text.edited
    return same ? [] : [{ label, text }]
  }
  const decisions = idea.findings
    .filter(({ id }) => content.decisionIds.includes(id))
    .map(({ id, text, sources }) => ({ id, text, sources }))
  const differs = (before: unknown, after: unknown): boolean =>
    JSON.stringify(before) !== JSON.stringify(after)
  return [
    ...field('Problem', 'problem'),
    ...field('Intended behavior', 'intendedBehavior'),
    ...requirementChanges(saved?.requirements ?? [], content.requirements),
    ...field('Constraints', 'constraints'),
    ...field('Non-goals', 'nonGoals'),
    ...(differs(saved?.sources ?? [], content.sources) ? [{ label: 'Evidence' }] : []),
    ...(differs(revision?.decisions ?? [], decisions) ? [{ label: 'Decisions' }] : []),
    ...(differs(revision?.questions ?? [], idea.questions) ? [{ label: 'Questions' }] : [])
  ]
}

export function discardedRevisionNote(type: string, saved: number | undefined): string {
  return saved
    ? `Discarding restores ${type} ${saved}.`
    : 'Nothing is saved yet. Discarding removes this draft.'
}
