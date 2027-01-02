import { Button, MultiSelect, Stack, Text, Textarea } from '@mantine/core'
import { useEffect, useState } from 'react'
import type { Conversation } from '../../../../shared/conversations'
import type { Idea } from '../../../../shared/ideas/ideas'
import type {
  SpecificationDraft,
  SpecificationDraftCriterion,
  SpecificationDraftRequirement
} from '../../../../shared/ideas/specificationDraft'
import {
  formatCriterionNumber,
  formatRequirementNumber,
  type SpecificationRecordId
} from '../../../../shared/ideas/specificationIds'
import { buttonClass, inputClasses } from '../controlClasses'
import { FieldProblem } from './FieldProblem'
import { SourceSelect } from './IdeaSources'
import type { SpecificationDraftStore } from './SpecificationDraftStore'
import { useDraftPart } from './useDraftPart'

export interface RequirementEditorProps {
  store: SpecificationDraftStore
  idea: Idea
  conversations: Conversation[]
  pending: boolean
}

interface RequirementProps {
  store: SpecificationDraftStore
  requirementId: string
  idea: Idea
  conversations: Conversation[]
}

interface CriterionProps extends Omit<RequirementProps, 'idea'> {
  criterionId: string
}

function findRequirement(
  draft: SpecificationDraft,
  id: string
): SpecificationDraftRequirement | undefined {
  return draft.requirements.find((requirement) => requirement.id === id)
}

function useRequirementPart<T>(
  store: SpecificationDraftStore,
  id: string,
  read: (requirement: SpecificationDraftRequirement) => T
): T | undefined {
  return useDraftPart(store, (draft) => {
    const requirement = findRequirement(draft, id)
    return requirement && read(requirement)
  })
}

function useCriterionPart<T>(
  store: SpecificationDraftStore,
  requirementId: string,
  id: string,
  read: (criterion: SpecificationDraftCriterion) => T
): T | undefined {
  return useDraftPart(store, (draft) => {
    const criterion = findRequirement(draft, requirementId)?.acceptanceCriteria.find(
      (item) => item.id === id
    )
    return criterion && read(criterion)
  })
}

/** The IDs of a list as one text, which stays equal while only the texts of its records change. */
function joinIds(records: SpecificationRecordId[]): string {
  return records.map(({ id }) => id).join(',')
}

function splitIds(ids: string | undefined): string[] {
  return ids ? ids.split(',') : []
}

function CriterionText({
  store,
  requirementId,
  criterionId,
  code
}: Omit<CriterionProps, 'conversations'> & { code: string }): React.JSX.Element {
  const text = useCriterionPart(store, requirementId, criterionId, (criterion) => criterion.text)
  return (
    <div>
      <Textarea
        classNames={inputClasses}
        data-specification-field={criterionId}
        label={`Criterion ${code}`}
        value={text ?? ''}
        required
        autosize
        minRows={2}
        onChange={(event) =>
          store.setCriterion(requirementId, criterionId, { text: event.currentTarget.value })
        }
      />
      <FieldProblem field={criterionId} />
    </div>
  )
}

function CriterionEditor({
  store,
  requirementId,
  criterionId,
  conversations
}: CriterionProps): React.JSX.Element {
  const number = useCriterionPart(store, requirementId, criterionId, (item) => item.number)
  const sources = useCriterionPart(store, requirementId, criterionId, (item) => item.sources)
  const code = formatCriterionNumber(number ?? 0)
  return (
    <fieldset className="rounded border border-foreground-secondary/30 p-2">
      <legend className="px-1 text-xs font-semibold text-foreground-secondary">{code}</legend>
      <Stack gap="xs">
        <CriterionText
          store={store}
          requirementId={requirementId}
          criterionId={criterionId}
          code={code}
        />
        <SourceSelect
          conversations={conversations}
          sources={sources ?? []}
          label={`Evidence for ${code}`}
          onChange={(next) => store.setCriterion(requirementId, criterionId, { sources: next })}
        />
        <Button
          className={buttonClass}
          size="xs"
          onClick={() => store.removeCriterion(requirementId, criterionId)}
        >
          Remove criterion
        </Button>
      </Stack>
    </fieldset>
  )
}

function RequirementCriteria({
  store,
  requirementId,
  conversations,
  disabled,
  onAdd
}: Omit<RequirementProps, 'idea'> & {
  disabled: boolean
  onAdd: () => void
}): React.JSX.Element {
  const ids = splitIds(
    useRequirementPart(store, requirementId, (item) => joinIds(item.acceptanceCriteria))
  )
  return (
    <Stack gap="xs">
      <Text size="sm" fw={600}>
        Acceptance criteria
      </Text>
      {ids.map((id) => (
        <CriterionEditor
          key={id}
          store={store}
          requirementId={requirementId}
          criterionId={id}
          conversations={conversations}
        />
      ))}
      <FieldProblem field={`${requirementId}:criteria`} />
      <Button
        className={buttonClass}
        data-specification-field={`${requirementId}:criteria`}
        size="xs"
        disabled={disabled}
        onClick={onAdd}
      >
        Add criterion
      </Button>
    </Stack>
  )
}

function LinkSelect({
  label,
  records,
  linked,
  onChange
}: {
  label: string
  records: Array<{ id: string; text: string }>
  linked: string[]
  onChange: (ids: string[]) => void
}): React.JSX.Element {
  return (
    <MultiSelect
      classNames={inputClasses}
      label={label}
      searchable
      clearable
      onChange={onChange}
      value={linked.filter((id) => records.some((record) => record.id === id))}
      data={records.map(({ id, text }) => ({ value: id, label: text }))}
    />
  )
}

function RequirementLinks({
  store,
  requirementId,
  idea,
  conversations
}: RequirementProps): React.JSX.Element {
  const sources = useRequirementPart(store, requirementId, (item) => item.sources)
  const decisionIds = useRequirementPart(store, requirementId, (item) => item.decisionIds)
  const questionIds = useRequirementPart(store, requirementId, (item) => item.questionIds)
  return (
    <>
      <SourceSelect
        conversations={conversations}
        sources={sources ?? []}
        onChange={(next) => store.setRequirement(requirementId, { sources: next })}
      />
      <LinkSelect
        label="Linked decisions"
        records={idea.findings.filter((finding) => finding.status === 'adopted')}
        linked={decisionIds ?? []}
        onChange={(next) => store.setRequirement(requirementId, { decisionIds: next })}
      />
      <LinkSelect
        label="Linked questions"
        records={idea.questions}
        linked={questionIds ?? []}
        onChange={(next) => store.setRequirement(requirementId, { questionIds: next })}
      />
    </>
  )
}

function RequirementText({
  store,
  requirementId,
  code
}: Pick<RequirementProps, 'store' | 'requirementId'> & { code: string }): React.JSX.Element {
  const text = useRequirementPart(store, requirementId, (item) => item.text)
  return (
    <div>
      <Textarea
        classNames={inputClasses}
        data-specification-field={requirementId}
        label={`Requirement ${code}`}
        value={text ?? ''}
        required
        autosize
        onChange={(event) =>
          store.setRequirement(requirementId, { text: event.currentTarget.value })
        }
      />
      <FieldProblem field={requirementId} />
    </div>
  )
}

function RequirementFields({
  onAddCriterion,
  ...props
}: RequirementProps & { onAddCriterion: () => void }): React.JSX.Element {
  const { store, requirementId, idea, conversations } = props
  const code = formatRequirementNumber(
    useRequirementPart(store, requirementId, (item) => item.number) ?? 0
  )
  return (
    <fieldset className="rounded border border-foreground-secondary/40 p-2">
      <legend className="px-1 text-sm font-semibold">{code}</legend>
      <Stack gap="xs">
        <RequirementText store={store} requirementId={requirementId} code={code} />
        <RequirementCriteria
          store={store}
          requirementId={requirementId}
          conversations={conversations}
          disabled={idea.archived}
          onAdd={onAddCriterion}
        />
        <RequirementLinks {...props} />
        <Button className={buttonClass} onClick={() => store.removeRequirement(requirementId)}>
          Remove requirement {code}
        </Button>
      </Stack>
    </fieldset>
  )
}

/** Adds records under IDs from the main process, which never hands out a number twice. */
function useRecordAllocation({
  store,
  idea,
  pending
}: Omit<RequirementEditorProps, 'conversations'>): {
  error: string | null
  addRequirement: () => Promise<void>
  addCriterion: (requirementId: string) => Promise<void>
} {
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (pending || idea.archived || !store.claimFirstRequirement()) return
    void window.api.ideas
      .request({
        action: 'allocateSpecificationIds',
        ideaId: idea.id,
        requirements: 1,
        criteria: 1
      })
      .then((reply) => {
        if (reply.ok) return store.offerFirstRequirement(reply.requirements[0], reply.criteria[0])
        store.releaseFirstRequirement()
        setError(reply.error)
      })
  }, [store, idea.archived, idea.id, pending])

  const allocate = async (
    requirements: number,
    add: (requirement: SpecificationRecordId, criterion: SpecificationRecordId) => void
  ): Promise<void> => {
    setError(null)
    const reply = await window.api.ideas.request({
      action: 'allocateSpecificationIds',
      ideaId: idea.id,
      requirements,
      criteria: 1
    })
    if (reply.ok) add(reply.requirements[0], reply.criteria[0])
    else setError(reply.error)
  }
  return {
    error,
    addRequirement: () =>
      allocate(1, (requirement, criterion) => store.addRequirement(requirement, criterion)),
    addCriterion: (requirementId) =>
      allocate(0, (_, criterion) => store.addCriterion(requirementId, criterion))
  }
}

export function RequirementEditor(props: RequirementEditorProps): React.JSX.Element {
  const { store, idea, conversations } = props
  const ids = splitIds(useDraftPart(store, (draft) => joinIds(draft.requirements)))
  const { error, addRequirement, addCriterion } = useRecordAllocation(props)
  return (
    <>
      {ids.map((id) => (
        <RequirementFields
          key={id}
          store={store}
          requirementId={id}
          idea={idea}
          conversations={conversations}
          onAddCriterion={() => void addCriterion(id)}
        />
      ))}
      {error && <Text role="alert">{error}</Text>}
      <FieldProblem field="requirements" />
      <Button
        className={buttonClass}
        data-specification-field="requirements"
        disabled={idea.archived}
        onClick={() => void addRequirement()}
      >
        Add requirement
      </Button>
    </>
  )
}
