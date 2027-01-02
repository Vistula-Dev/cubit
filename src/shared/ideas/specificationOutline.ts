import { z } from 'zod'
import { ideaSourceKey, ideaSourceSchema } from './ideaEvidence.ts'
import type { Idea, IdeaSource } from './ideas.ts'
import type { SpecificationDraft, SpecificationTextField } from './specificationDraft.ts'
import type { SpecificationRecordId } from './specificationIds.ts'

/** Text that fits no section yet. It belongs to a draft, but never to a revision. */
export const awaitingTextSchema = z
  .object({
    text: z.string(),
    /** Empty for text from the objective, which no message holds. */
    sources: z.array(ideaSourceSchema)
  })
  .strict()
export type AwaitingText = z.infer<typeof awaitingTextSchema>

interface OutlineRequirement {
  text: string
  decisionId: string
  sources: IdeaSource[]
}

export interface SpecificationOutline extends Record<SpecificationTextField, string> {
  requirements: OutlineRequirement[]
  /** The evidence of the constraints and non-goals, which hold no links of their own. */
  sources: IdeaSource[]
  awaiting: AwaitingText[]
}

type SectionKind = SpecificationTextField | 'lead' | 'decision' | 'other'

interface Section {
  kind: SectionKind
  heading: string
  /** The depth of its Markdown heading. None for a label or the text before any heading. */
  level?: number
  lines: string[]
}

const kindsByName: Array<[RegExp, SectionKind]> = [
  [/^(problem|objective|goals?)$/, 'problem'],
  [/^intended behaviou?r$/, 'intendedBehavior'],
  [/^(key )?constraints?$/, 'constraints'],
  [/^(non-?\s?goals?|out of scope)$/, 'nonGoals'],
  [/^(decisions?( \d+)?|requirements?)$/, 'decision']
]

function kindOf(name: string): SectionKind | undefined {
  return kindsByName.find(([pattern]) => pattern.test(name.trim().toLowerCase()))?.[1]
}

interface Heading extends Pick<Section, 'kind' | 'heading' | 'level'> {
  /** What follows the name on the same line. */
  text: string
}

/** Reads `Name:` and `Name: text` if the name is known. */
function readLabel(line: string): Heading | undefined {
  const label = line.match(
    /^\s*(?:[-*]\s+)?(?:\*\*)?([A-Za-z][A-Za-z0-9 -]*?)(?:\*\*)?\s*:(?:\*\*)?\s*(.*)$/
  )
  const kind = label && kindOf(label[1])
  return kind ? { kind, heading: label[1].trim(), text: label[2] } : undefined
}

/** Also reads a Markdown heading, which may have any name. */
function readHeading(line: string): Heading | undefined {
  const markdown = line.match(/^ {0,3}(#{1,6})\s+(.+?)[\s#]*$/)
  if (!markdown) return readLabel(line)
  const level = markdown[1].length
  const heading = markdown[2].replace(/\*\*/g, '').replace(/:$/, '').trim()
  const known = readLabel(heading)
  return known
    ? { ...known, level }
    : { kind: kindOf(heading) ?? 'other', heading, level, text: '' }
}

/** Whether a heading only divides the known section that it stands in. */
function isSubheading(heading: Heading, section: Section): boolean {
  return (
    heading.kind === 'other' &&
    section.kind !== 'other' &&
    section.level !== undefined &&
    heading.level !== undefined &&
    heading.level > section.level
  )
}

function splitSections(text: string): Section[] {
  const sections: Section[] = [{ kind: 'lead', heading: '', lines: [] }]
  let fenced = false
  /** The section that goes on after a labelled line. */
  let interrupted: Section | undefined
  for (const line of text.split(/\r\n|\r|\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced
    const heading = fenced ? undefined : readHeading(line)
    const current = sections[sections.length - 1]
    if (heading && !isSubheading(heading, current)) {
      // Text goes on after a labelled line, but not after a Markdown heading.
      interrupted = heading.text && !heading.level ? (interrupted ?? current) : undefined
      sections.push({
        kind: heading.kind,
        heading: heading.heading,
        level: heading.level,
        lines: heading.text ? [heading.text] : []
      })
    } else if (interrupted && !line.trim()) {
      sections.push({ ...interrupted, lines: [] })
      interrupted = undefined
    } else current.lines.push(line)
  }
  return sections
}

function bodyOf(section: Section): string {
  return section.lines.join('\n').trim()
}

function withHeading(section: Section): string {
  return [section.heading, bodyOf(section)].filter(Boolean).join('\n')
}

function joinSections(sections: Section[], kinds: SectionKind[]): string {
  return sections
    .filter(({ kind }) => kinds.includes(kind))
    .map(bodyOf)
    .filter(Boolean)
    .join('\n\n')
}

/** Text that only has a title of its own belongs, with that title, to the section it is meant for. */
function withOwnTitle(sections: Section[], meant: SectionKind, filled: SectionKind[]): Section[] {
  if (joinSections(sections, filled)) return sections
  const titled = sections.find(({ kind }) => kind === 'other')
  return sections.map((section) =>
    section === titled ? { ...section, kind: meant, lines: [withHeading(section)] } : section
  )
}

function awaitingTexts(
  sections: Section[],
  kinds: SectionKind[],
  sources: IdeaSource[]
): AwaitingText[] {
  return sections
    .filter(
      (section) => kinds.includes(section.kind) && (section.kind === 'other' || bodyOf(section))
    )
    .map((section) => ({ text: withHeading(section), sources }))
}

/**
 * Sorts what an Idea already holds into the sections of a Specification, without a provider.
 * Unresolved questions are not copied, because a draft always shows those of its Idea.
 */
export function specificationOutline(
  idea: Pick<Idea, 'objective' | 'findings'>
): SpecificationOutline {
  const objective = withOwnTitle(splitSections(idea.objective), 'problem', ['lead', 'problem'])
  const decisions = idea.findings
    .filter(({ status }) => status === 'adopted')
    .map(({ id, text, sources }) => ({
      id,
      sources,
      sections: withOwnTitle(splitSections(text), 'decision', [
        'lead',
        'decision',
        'constraints',
        'nonGoals'
      ])
    }))
  const agreed = (kind: 'constraints' | 'nonGoals'): string =>
    [objective, ...decisions.map(({ sections }) => sections)]
      .map((sections) => joinSections(sections, [kind]))
      .filter(Boolean)
      .join('\n\n')
  const evidence = decisions
    .filter(({ sections }) => joinSections(sections, ['constraints', 'nonGoals']))
    .flatMap(({ sources }) => sources)
  return {
    problem: joinSections(objective, ['lead', 'problem']),
    intendedBehavior: joinSections(objective, ['intendedBehavior']),
    constraints: agreed('constraints'),
    nonGoals: agreed('nonGoals'),
    requirements: decisions.flatMap(({ id, sources, sections }) => {
      const text = joinSections(sections, ['lead', 'decision'])
      return text ? [{ text, decisionId: id, sources }] : []
    }),
    sources: [...new Map(evidence.map((source) => [ideaSourceKey(source), source])).values()],
    awaiting: [
      // A requirement in the objective is not agreed until a decision or the user says so.
      ...awaitingTexts(objective, ['other', 'decision'], []),
      ...decisions.flatMap(({ sections, sources }) =>
        awaitingTexts(sections, ['other', 'problem', 'intendedBehavior'], sources)
      )
    ]
  }
}

/** The outline as a draft, with one record and one criterion for each of its requirements. */
export function outlineDraft(
  outline: SpecificationOutline,
  requirements: SpecificationRecordId[],
  criteria: SpecificationRecordId[]
): SpecificationDraft {
  const { problem, intendedBehavior, constraints, nonGoals, sources } = outline
  return {
    problem,
    intendedBehavior,
    constraints,
    nonGoals,
    sources,
    // The draft takes the adopted decisions from its Idea.
    decisionIds: [],
    requirements: outline.requirements.map(({ text, decisionId, sources }, index) => ({
      ...requirements[index],
      text,
      acceptanceCriteria: [{ ...criteria[index], text: '', sources: [] }],
      sources,
      decisionIds: [decisionId],
      questionIds: []
    }))
  }
}
