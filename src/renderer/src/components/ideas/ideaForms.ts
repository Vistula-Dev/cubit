import type {
  Idea,
  IdeaSource,
  SpecificationContent,
  SpecificationRevision
} from '../../../../shared/ideas/ideas'
import type { DraftChange } from '../workbench/tabContext'

export function sourceKey(source: IdeaSource): string {
  return `${source.conversationId}/${source.turnId}/${source.messageId}`
}

export function readSources(data: FormData, name: string): IdeaSource[] {
  return String(data.get(name) ?? '')
    .split(',')
    .filter(Boolean)
    .map((key) => {
      const [conversationId, turnId, messageId] = key.split('/')
      return { conversationId, turnId, messageId }
    })
}

export function readSpecification(form: HTMLFormElement, idea: Idea): SpecificationContent {
  const data = new FormData(form)
  return {
    problem: String(data.get('problem')),
    intendedBehavior: String(data.get('intendedBehavior')),
    constraints: String(data.get('constraints')),
    nonGoals: String(data.get('nonGoals')),
    sources: readSources(data, 'sources'),
    decisionIds: idea.findings
      .filter((finding) => finding.status === 'adopted')
      .map((finding) => finding.id),
    requirements: String(data.get('requirementIds'))
      .split(',')
      .map((id) => ({
        id,
        text: String(data.get(`${id}:text`)),
        acceptanceCriteria: String(data.get(`${id}:criteria`))
          .split('\n')
          .map((text) => text.trim())
          .filter(Boolean),
        sources: readSources(data, `${id}:sources`)
      }))
  }
}

type Requirement = SpecificationContent['requirements'][number]

function requirementChanges(saved: Requirement[], edited: Requirement[]): DraftChange[] {
  const text = (requirement: Requirement | undefined): string =>
    requirement
      ? [
          requirement.text.trim(),
          ...requirement.acceptanceCriteria.map((item) => `• ${item}`)
        ].join('\n')
      : ''
  const changes = edited.flatMap((requirement, index): DraftChange[] => {
    const previous = saved.find(({ id }) => id === requirement.id)
    const label = `Requirement ${index + 1}`
    const versions = { saved: text(previous), edited: text(requirement) }
    if (!previous) return [{ label: `${label} (added)`, text: versions }]
    return [
      ...(versions.saved !== versions.edited ? [{ label, text: versions }] : []),
      ...(JSON.stringify(previous.sources) !== JSON.stringify(requirement.sources)
        ? [{ label: `${label} evidence` }]
        : [])
    ]
  })
  const removed = saved.flatMap((requirement, index): DraftChange[] =>
    edited.some(({ id }) => id === requirement.id)
      ? []
      : [
          {
            label: `Saved requirement ${index + 1} (removed)`,
            text: { saved: text(requirement), edited: '' }
          }
        ]
  )
  return [...changes, ...removed]
}

/** Names what a specification draft changes, including Idea context its revision lacks. */
export function specificationChanges(
  content: SpecificationContent,
  idea: Idea,
  revision: SpecificationRevision | undefined
): DraftChange[] {
  const saved = revision?.content
  const field = (
    label: string,
    key: 'problem' | 'intendedBehavior' | 'constraints' | 'nonGoals'
  ): DraftChange[] => {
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
