import { ideaSourceKey, type IdeaCriterion, type IdeaRequirement } from './ideaEvidence.ts'
import type {
  IdeaSource,
  RequirementRelation,
  SpecificationContent,
  SpecificationRevision
} from './ideas.ts'
import type { SpecificationRecordId } from './specificationIds.ts'

/** What two Specifications are compared by. A saved revision is one. */
export type SpecificationSnapshot = Pick<
  SpecificationRevision,
  'content' | 'questions' | 'decisions' | 'requirementRelations'
>

export type SpecificationSection =
  'problem' | 'intendedBehavior' | 'constraints' | 'nonGoals' | 'sources'

export type SpecificationRecord =
  | { type: 'section'; id: SpecificationSection }
  | { type: 'requirement' | 'criterion'; id: string; number: number }
  | { type: 'decision' | 'question'; id: string }

export type SpecificationChangeKind = 'added' | 'edited' | 'removed' | 'moved'

/** The part of a record that changed. `record` means that the record itself was added or removed. */
export type SpecificationChangeField =
  | 'record'
  | 'text'
  /** The place among its neighbors, counted from 1. */
  | 'position'
  /** The requirement that a criterion belongs to. */
  | 'requirement'
  | 'evidence'
  | 'decision'
  | 'question'
  | 'answer'
  | 'blocking'

export type SpecificationChangeValue =
  string | number | boolean | IdeaSource | SpecificationRecordId | null

export interface RequirementSuccession {
  kind: RequirementRelation['kind']
  successors: SpecificationRecordId[]
}

export interface SpecificationRecordChange {
  kind: SpecificationChangeKind
  record: SpecificationRecord
  field: SpecificationChangeField
  before: SpecificationChangeValue
  after: SpecificationChangeValue
  /** What replaced a removed requirement, if the later version stores it. */
  relation?: RequirementSuccession
}

interface TextRecord {
  id: string
  text: string
}

interface RecordComparison<Item extends TextRecord> {
  before: Item[]
  after: Item[]
  describe: (item: Item) => SpecificationRecord
  compare: (before: Item, after: Item, record: SpecificationRecord) => SpecificationRecordChange[]
  /** Finds earlier and later versions outside `before` and `after`. */
  findBefore?: (id: string) => Item | undefined
  existsAfter?: (id: string) => boolean
}

const byId = <Item extends { id: string }>(items: Item[]): Map<string, Item> =>
  new Map(items.map((item) => [item.id, item]))

/** The fewest records whose move explains the new order, so that their neighbors do not count. */
function movedIds(before: TextRecord[], after: TextRecord[]): Set<string> {
  const positions = new Map(before.map(({ id }, index) => [id, index]))
  const kept = after.filter(({ id }) => positions.has(id)).map(({ id }) => id)
  // Longest run of records that kept their order, ending at each record. Of equally long runs the
  // later one wins, so that a record moved up past its neighbor counts as the moved one.
  const lengths: number[] = []
  const previous: number[] = []
  let end = -1
  kept.forEach((id, index) => {
    lengths[index] = 1
    previous[index] = -1
    for (let earlier = 0; earlier < index; earlier++)
      if (
        positions.get(kept[earlier])! < positions.get(id)! &&
        lengths[earlier] + 1 >= lengths[index]
      ) {
        lengths[index] = lengths[earlier] + 1
        previous[index] = earlier
      }
    if (end < 0 || lengths[index] >= lengths[end]) end = index
  })
  const moved = new Set(kept)
  for (; end >= 0; end = previous[end]) moved.delete(kept[end])
  return moved
}

function recordChanges<Item extends TextRecord>({
  before,
  after,
  describe,
  compare,
  findBefore,
  existsAfter
}: RecordComparison<Item>): SpecificationRecordChange[] {
  const earlier = byId(before)
  const later = byId(after)
  const moved = movedIds(before, after)
  return [
    ...after.flatMap((item, index): SpecificationRecordChange[] => {
      const record = describe(item)
      const saved = findBefore ? findBefore(item.id) : earlier.get(item.id)
      if (!saved)
        return [{ kind: 'added', record, field: 'record', before: null, after: item.text }]
      return [
        ...(moved.has(item.id)
          ? [
              {
                kind: 'moved' as const,
                record,
                field: 'position' as const,
                before: before.indexOf(saved) + 1,
                after: index + 1
              }
            ]
          : []),
        ...textChanges(record, saved.text, item.text),
        ...compare(saved, item, record)
      ]
    }),
    ...before
      .filter(({ id }) => !(existsAfter ? existsAfter(id) : later.has(id)))
      .map((item): SpecificationRecordChange => ({
        kind: 'removed',
        record: describe(item),
        field: 'record',
        before: item.text,
        after: null
      }))
  ]
}

function textChanges(
  record: SpecificationRecord,
  before: string,
  after: string
): SpecificationRecordChange[] {
  if (before === after) return []
  const kind = !before ? 'added' : !after ? 'removed' : 'edited'
  return [{ kind, record, field: 'text', before, after }]
}

function linkChanges<Link extends string | IdeaSource>(
  record: SpecificationRecord,
  field: 'evidence' | 'decision' | 'question',
  before: Link[],
  after: Link[]
): SpecificationRecordChange[] {
  const key = (link: Link): string => (typeof link === 'string' ? link : ideaSourceKey(link))
  const earlier = new Set(before.map(key))
  const later = new Set(after.map(key))
  return [
    ...after
      .filter((link) => !earlier.has(key(link)))
      .map((link) => ({ kind: 'added' as const, record, field, before: null, after: link })),
    ...before
      .filter((link) => !later.has(key(link)))
      .map((link) => ({ kind: 'removed' as const, record, field, before: link, after: null }))
  ]
}

interface OwnedCriterion {
  criterion: IdeaCriterion
  owner: IdeaRequirement
}

/** Each criterion of a Specification with the requirement that holds it. */
function criterionOwners(requirements: IdeaRequirement[]): Map<string, OwnedCriterion> {
  return new Map(
    requirements.flatMap((owner) =>
      owner.acceptanceCriteria.map((criterion) => [criterion.id, { criterion, owner }] as const)
    )
  )
}

function requirementChanges(
  before: SpecificationSnapshot,
  after: SpecificationSnapshot
): SpecificationRecordChange[] {
  const saved = byId(before.content.requirements)
  const current = byId(after.content.requirements)
  const savedCriteria = criterionOwners(before.content.requirements)
  const currentCriteria = criterionOwners(after.content.requirements)
  const withdrawn = new Set(before.decisions.map(({ id }) => id))
  for (const { id } of after.decisions) withdrawn.delete(id)

  const criteria = (requirement: IdeaRequirement): SpecificationRecordChange[] =>
    recordChanges({
      before: saved.get(requirement.id)?.acceptanceCriteria ?? [],
      // The criteria of a new requirement are part of that addition, unless they came from another.
      after: requirement.acceptanceCriteria.filter(
        ({ id }) => saved.has(requirement.id) || savedCriteria.has(id)
      ),
      describe: ({ id, number }) => ({ type: 'criterion', id, number }),
      findBefore: (id) => savedCriteria.get(id)?.criterion,
      existsAfter: (id) => currentCriteria.has(id),
      compare: (earlier, later, record) => {
        const owner = savedCriteria.get(later.id)!.owner
        return [
          ...(owner.id === requirement.id
            ? []
            : [
                {
                  kind: 'moved' as const,
                  record,
                  field: 'requirement' as const,
                  before: { id: owner.id, number: owner.number },
                  after: { id: requirement.id, number: requirement.number }
                }
              ]),
          ...linkChanges(record, 'evidence', earlier.sources, later.sources)
        ]
      }
    })

  const changes = recordChanges({
    before: before.content.requirements,
    after: after.content.requirements,
    describe: ({ id, number }) => ({ type: 'requirement', id, number }),
    compare: (earlier, later, record) => [
      ...linkChanges(record, 'evidence', earlier.sources, later.sources),
      // Withdrawing a decision already explains why its links are gone.
      ...linkChanges(
        record,
        'decision',
        earlier.decisionIds.filter((id) => !withdrawn.has(id)),
        later.decisionIds
      ),
      ...linkChanges(record, 'question', earlier.questionIds, later.questionIds)
    ]
  }).map((change) => {
    const relation = after.requirementRelations?.find(
      ({ requirementId }) => requirementId === change.record.id
    )
    if (change.kind !== 'removed' || change.field !== 'record' || !relation) return change
    const successors = relation.successorIds.flatMap((id) => {
      const successor = current.get(id)
      return successor ? [{ id, number: successor.number }] : []
    })
    return { ...change, relation: { kind: relation.kind, successors } }
  })
  const changesOf = (id: string): SpecificationRecordChange[] =>
    changes.filter(({ record }) => record.id === id)
  return [
    ...after.content.requirements.flatMap((requirement) => [
      ...changesOf(requirement.id),
      ...criteria(requirement)
    ]),
    ...changes.filter(({ record }) => !current.has(record.id))
  ]
}

/**
 * Lists what differs between two Specifications, in the order in which they are read. It is empty
 * only if both say the same. Requirements, criteria, decisions and questions are matched by ID.
 */
export function specificationChangeList(
  before: SpecificationSnapshot,
  after: SpecificationSnapshot
): SpecificationRecordChange[] {
  const section = (
    id: Exclude<SpecificationSection, 'sources'> & keyof SpecificationContent
  ): SpecificationRecordChange[] =>
    textChanges({ type: 'section', id }, before.content[id], after.content[id])
  return [
    ...section('problem'),
    ...section('intendedBehavior'),
    ...requirementChanges(before, after),
    ...section('constraints'),
    ...section('nonGoals'),
    ...recordChanges({
      before: before.decisions,
      after: after.decisions,
      describe: ({ id }) => ({ type: 'decision', id }),
      compare: (earlier, later, record) =>
        linkChanges(record, 'evidence', earlier.sources, later.sources)
    }),
    ...recordChanges({
      before: before.questions,
      after: after.questions,
      describe: ({ id }) => ({ type: 'question', id }),
      compare: (earlier, later, record) => [
        ...((earlier.answer || null) === (later.answer || null)
          ? []
          : [
              {
                kind: 'edited' as const,
                record,
                field: 'answer' as const,
                before: earlier.answer || null,
                after: later.answer || null
              }
            ]),
        ...(earlier.blocking === later.blocking
          ? []
          : [
              {
                kind: 'edited' as const,
                record,
                field: 'blocking' as const,
                before: earlier.blocking,
                after: later.blocking
              }
            ]),
        ...linkChanges(record, 'evidence', earlier.answerSources ?? [], later.answerSources ?? [])
      ]
    }),
    ...linkChanges(
      { type: 'section', id: 'sources' },
      'evidence',
      before.content.sources,
      after.content.sources
    )
  ]
}
