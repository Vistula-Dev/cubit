import { formatRequirementNumber } from '../../../../shared/ideas/specificationIds.ts'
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

function readIds(data: FormData, name: string): string[] {
  return [
    ...new Set(
      String(data.get(name) ?? '')
        .split(',')
        .filter(Boolean)
    )
  ]
}

function readText(data: FormData, name: string): string {
  return String(data.get(name) ?? '').replace(/\r\n?/g, '\n')
}

export function readSpecification(form: HTMLFormElement, idea: Idea): SpecificationContent {
  const data = new FormData(form)
  return {
    problem: readText(data, 'problem'),
    intendedBehavior: readText(data, 'intendedBehavior'),
    constraints: readText(data, 'constraints'),
    nonGoals: readText(data, 'nonGoals'),
    sources: readSources(data, 'sources'),
    decisionIds: idea.findings
      .filter((finding) => finding.status === 'adopted')
      .map((finding) => finding.id),
    requirements: readIds(data, 'requirementIds').map((id) => ({
      id,
      number: Number(data.get(`${id}:number`)),
      text: readText(data, `${id}:text`),
      acceptanceCriteria: readIds(data, `${id}:criterionIds`).map((criterionId) => ({
        id: criterionId,
        number: Number(data.get(`${criterionId}:number`)),
        text: readText(data, `${criterionId}:text`),
        sources: readSources(data, `${criterionId}:sources`)
      })),
      sources: readSources(data, `${id}:sources`),
      decisionIds: readIds(data, `${id}:decisionIds`),
      questionIds: readIds(data, `${id}:questionIds`)
    }))
  }
}

type Requirement = SpecificationContent['requirements'][number]

function requirementChanges(saved: Requirement[], edited: Requirement[]): DraftChange[] {
  const text = (requirement: Requirement | undefined): string =>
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
