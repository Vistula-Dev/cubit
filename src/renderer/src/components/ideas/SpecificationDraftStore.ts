import {
  emptySpecificationDraft,
  specificationDraftSchema,
  type SpecificationDraft,
  type SpecificationDraftCriterion,
  type SpecificationDraftRequirement,
  type SpecificationTextField
} from '../../../../shared/ideas/specificationDraft.ts'
import type { IdeaSource } from '../../../../shared/ideas/ideas.ts'
import type { SpecificationRecordId } from '../../../../shared/ideas/specificationIds.ts'

const typingPauseMs = 300

function emptyCriterion(record: SpecificationRecordId): SpecificationDraftCriterion {
  return { ...record, text: '', sources: [] }
}

function emptyRequirement(
  record: SpecificationRecordId,
  criterion: SpecificationRecordId
): SpecificationDraftRequirement {
  return {
    ...record,
    text: '',
    acceptanceCriteria: [emptyCriterion(criterion)],
    sources: [],
    decisionIds: [],
    questionIds: []
  }
}

/** One Specification draft. Fields subscribe to their own part, so typing redraws only them. */
export class SpecificationDraftStore {
  readonly initial: SpecificationDraft
  private value: SpecificationDraft
  private settled: SpecificationDraft
  private timer: ReturnType<typeof setTimeout> | undefined
  private firstRequirementClaimed: boolean
  private readonly listeners = new Set<() => void>()

  constructor(content: SpecificationDraft = emptySpecificationDraft) {
    this.initial = this.value = this.settled = specificationDraftSchema.parse(content)
    this.firstRequirementClaimed = this.initial.requirements.length > 0
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  getValue = (): SpecificationDraft => this.value
  /** The draft as of the last pause in typing. */
  getSettled = (): SpecificationDraft => this.settled
  isTyping = (): boolean => this.timer !== undefined

  settle = (): void => {
    clearTimeout(this.timer)
    this.timer = undefined
    this.settled = this.value
    this.notify()
  }

  setField(field: SpecificationTextField, text: string): void {
    this.change({ [field]: text })
  }

  setSources(sources: IdeaSource[]): void {
    this.change({ sources })
  }

  addRequirement(record: SpecificationRecordId, criterion: SpecificationRecordId): void {
    this.change({
      requirements: [...this.value.requirements, emptyRequirement(record, criterion)]
    })
  }

  setRequirement(
    id: string,
    change: Partial<Omit<SpecificationDraftRequirement, 'id' | 'number'>>
  ): void {
    this.change({
      requirements: this.value.requirements.map((item) =>
        item.id === id ? { ...item, ...change } : item
      )
    })
  }

  moveRequirement(id: string, index: number): void {
    const moved = this.value.requirements.find((item) => item.id === id)
    if (!moved) return
    const others = this.value.requirements.filter((item) => item !== moved)
    this.change({ requirements: others.toSpliced(index, 0, moved) })
  }

  removeRequirement(id: string): void {
    this.change({ requirements: this.value.requirements.filter((item) => item.id !== id) })
  }

  addCriterion(requirementId: string, record: SpecificationRecordId): void {
    this.changeCriteria(requirementId, (criteria) => [...criteria, emptyCriterion(record)])
  }

  setCriterion(
    requirementId: string,
    id: string,
    change: Partial<Omit<SpecificationDraftCriterion, 'id' | 'number'>>
  ): void {
    this.changeCriteria(requirementId, (criteria) =>
      criteria.map((item) => (item.id === id ? { ...item, ...change } : item))
    )
  }

  removeCriterion(requirementId: string, id: string): void {
    this.changeCriteria(requirementId, (criteria) => criteria.filter((item) => item.id !== id))
  }

  /** True once for a draft that opened without requirements, for whoever allocates the first. */
  claimFirstRequirement(): boolean {
    if (this.firstRequirementClaimed) return false
    this.firstRequirementClaimed = true
    return true
  }

  releaseFirstRequirement(): void {
    this.firstRequirementClaimed = false
  }

  /** Offers an empty first requirement. This is not an edit, so the draft stays unchanged. */
  offerFirstRequirement(record: SpecificationRecordId, criterion: SpecificationRecordId): void {
    if (this.value.requirements.length) return
    this.value = { ...this.value, requirements: [emptyRequirement(record, criterion)] }
    if (!this.isTyping()) this.settled = this.value
    this.notify()
  }

  private changeCriteria(
    requirementId: string,
    change: (criteria: SpecificationDraftCriterion[]) => SpecificationDraftCriterion[]
  ): void {
    const requirement = this.value.requirements.find((item) => item.id === requirementId)
    if (requirement)
      this.setRequirement(requirementId, {
        acceptanceCriteria: change(requirement.acceptanceCriteria)
      })
  }

  private change(change: Partial<SpecificationDraft>): void {
    this.value = { ...this.value, ...change }
    clearTimeout(this.timer)
    this.timer = setTimeout(this.settle, typingPauseMs)
    this.notify()
  }

  private notify(): void {
    this.listeners.forEach((listener) => listener())
  }
}
