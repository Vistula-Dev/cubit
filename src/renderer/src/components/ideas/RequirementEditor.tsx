import { Button, MultiSelect, Stack, Text, Textarea } from '@mantine/core'
import { useEffect, useRef, useState } from 'react'
import type { Conversation } from '../../../../shared/conversations'
import type { IdeaCriterion, IdeaRequirement } from '../../../../shared/ideas/ideaEvidence'
import type { Idea, SpecificationContent } from '../../../../shared/ideas/ideas'
import {
  formatCriterionNumber,
  formatRequirementNumber,
  type SpecificationRecordId
} from '../../../../shared/ideas/specificationIds'
import { buttonClass, inputClasses } from '../controlClasses'
import { SourceSelect } from './IdeaSources'

interface RequirementDraft {
  id: string
  number: number
  criteria: SpecificationRecordId[]
}

export interface RequirementEditorProps {
  idea: Idea
  content?: SpecificationContent
  conversations: Conversation[]
  editing: boolean
  pending: boolean
  onDirty: () => void
}

interface CriterionEditorProps {
  criterion: SpecificationRecordId
  saved?: IdeaCriterion
  conversations: Conversation[]
  canRemove: boolean
  onRemove: () => void
  onDirty: () => void
}

function CriterionEditor({
  criterion,
  saved,
  conversations,
  canRemove,
  onRemove,
  onDirty
}: CriterionEditorProps): React.JSX.Element {
  const code = formatCriterionNumber(criterion.number)
  return (
    <fieldset className="rounded border border-foreground-secondary/30 p-2">
      <legend className="px-1 text-xs font-semibold text-foreground-secondary">{code}</legend>
      <Stack gap="xs">
        <input type="hidden" name={`${criterion.id}:number`} value={criterion.number} />
        <Textarea
          classNames={inputClasses}
          label={`Criterion ${code}`}
          name={`${criterion.id}:text`}
          defaultValue={saved?.text}
          required
          autosize
          minRows={2}
        />
        <SourceSelect
          conversations={conversations}
          sources={saved?.sources}
          name={`${criterion.id}:sources`}
          label={`Evidence for ${code}`}
          onChange={onDirty}
        />
        <Button className={buttonClass} size="xs" onClick={onRemove} disabled={!canRemove}>
          Remove criterion
        </Button>
      </Stack>
    </fieldset>
  )
}

interface RequirementCriteriaProps {
  requirementId: string
  criteria: SpecificationRecordId[]
  saved?: IdeaRequirement
  conversations: Conversation[]
  disabled: boolean
  onAdd: () => void
  onRemove: (criterionId: string) => void
  onDirty: () => void
}

function RequirementCriteria({
  requirementId,
  criteria,
  saved,
  conversations,
  disabled,
  onAdd,
  onRemove,
  onDirty
}: RequirementCriteriaProps): React.JSX.Element {
  return (
    <Stack gap="xs">
      <Text size="sm" fw={600}>
        Acceptance criteria
      </Text>
      {criteria.map((criterion) => (
        <CriterionEditor
          key={criterion.id}
          criterion={criterion}
          saved={saved?.acceptanceCriteria.find((item) => item.id === criterion.id)}
          conversations={conversations}
          canRemove={criteria.length > 1}
          onRemove={() => onRemove(criterion.id)}
          onDirty={onDirty}
        />
      ))}
      <input
        type="hidden"
        name={`${requirementId}:criterionIds`}
        value={criteria.map((criterion) => criterion.id).join(',')}
      />
      <Button className={buttonClass} size="xs" disabled={disabled} onClick={onAdd}>
        Add criterion
      </Button>
    </Stack>
  )
}

interface RequirementLinksProps {
  requirementId: string
  saved?: IdeaRequirement
  idea: Idea
  conversations: Conversation[]
  onDirty: () => void
}

function RequirementLinks({
  requirementId,
  saved,
  idea,
  conversations,
  onDirty
}: RequirementLinksProps): React.JSX.Element {
  const decisions = idea.findings.filter((finding) => finding.status === 'adopted')
  const decisionIds = new Set(decisions.map((decision) => decision.id))
  const questionIds = new Set(idea.questions.map((question) => question.id))
  return (
    <>
      <SourceSelect
        conversations={conversations}
        sources={saved?.sources}
        name={`${requirementId}:sources`}
        onChange={onDirty}
      />
      <MultiSelect
        classNames={inputClasses}
        label="Linked decisions"
        name={`${requirementId}:decisionIds`}
        searchable
        clearable
        onChange={onDirty}
        defaultValue={(saved?.decisionIds ?? []).filter((id) => decisionIds.has(id))}
        data={decisions.map((decision) => ({ value: decision.id, label: decision.text }))}
      />
      <MultiSelect
        classNames={inputClasses}
        label="Linked questions"
        name={`${requirementId}:questionIds`}
        searchable
        clearable
        onChange={onDirty}
        defaultValue={(saved?.questionIds ?? []).filter((id) => questionIds.has(id))}
        data={idea.questions.map((question) => ({ value: question.id, label: question.text }))}
      />
    </>
  )
}

interface RequirementFieldsProps {
  item: RequirementDraft
  saved?: IdeaRequirement
  idea: Idea
  conversations: Conversation[]
  canRemove: boolean
  onAddCriterion: () => void
  onRemoveCriterion: (criterionId: string) => void
  onRemove: () => void
  onDirty: () => void
}

function RequirementFields({
  item,
  saved,
  idea,
  conversations,
  canRemove,
  onAddCriterion,
  onRemoveCriterion,
  onRemove,
  onDirty
}: RequirementFieldsProps): React.JSX.Element {
  const code = formatRequirementNumber(item.number)
  return (
    <fieldset className="rounded border border-foreground-secondary/40 p-2">
      <legend className="px-1 text-sm font-semibold">{code}</legend>
      <Stack gap="xs">
        <input type="hidden" name={`${item.id}:number`} value={item.number} />
        <Textarea
          classNames={inputClasses}
          label={`Requirement ${code}`}
          name={`${item.id}:text`}
          defaultValue={saved?.text}
          required
          autosize
        />
        <RequirementCriteria
          requirementId={item.id}
          criteria={item.criteria}
          saved={saved}
          conversations={conversations}
          disabled={idea.archived}
          onAdd={onAddCriterion}
          onRemove={onRemoveCriterion}
          onDirty={onDirty}
        />
        <RequirementLinks
          requirementId={item.id}
          saved={saved}
          idea={idea}
          conversations={conversations}
          onDirty={onDirty}
        />
        <Button className={buttonClass} onClick={onRemove} disabled={!canRemove}>
          Remove requirement {code}
        </Button>
      </Stack>
    </fieldset>
  )
}

function initialRequirements(content?: SpecificationContent): RequirementDraft[] {
  return (
    content?.requirements.map((requirement) => ({
      id: requirement.id,
      number: requirement.number,
      criteria: requirement.acceptanceCriteria.map(({ id, number }) => ({ id, number }))
    })) ?? []
  )
}

function useRequirementDrafts({
  idea,
  content,
  editing,
  pending,
  onDirty
}: Omit<RequirementEditorProps, 'conversations'>): {
  requirements: RequirementDraft[]
  error: string | null
  addRequirement: () => Promise<void>
  addCriterion: (requirementId: string) => Promise<void>
  removeRequirement: (requirementId: string) => void
  removeCriterion: (requirementId: string, criterionId: string) => void
} {
  const [requirements, setRequirements] = useState<RequirementDraft[]>(() =>
    initialRequirements(content)
  )
  const [error, setError] = useState<string | null>(null)
  const seeded = useRef(Boolean(content?.requirements.length))
  const editedRef = useRef(false)

  useEffect(() => {
    if (!editedRef.current) return
    editedRef.current = false
    onDirty()
  }, [requirements, onDirty])

  const allocate = async (counts: {
    requirements: number
    criteria: number
  }): Promise<{
    requirements: SpecificationRecordId[]
    criteria: SpecificationRecordId[]
  } | null> => {
    setError(null)
    const reply = await window.api.ideas.request({
      action: 'allocateSpecificationIds',
      ideaId: idea.id,
      ...counts
    })
    if (!reply.ok) {
      setError(reply.error)
      return null
    }
    return { requirements: reply.requirements, criteria: reply.criteria }
  }

  useEffect(() => {
    if (seeded.current || !editing || pending || idea.archived) return
    seeded.current = true
    void window.api.ideas
      .request({
        action: 'allocateSpecificationIds',
        ideaId: idea.id,
        requirements: 1,
        criteria: 1
      })
      .then((reply) => {
        if (!reply.ok) {
          seeded.current = false
          setError(reply.error)
          return
        }
        const [requirement] = reply.requirements
        const [criterion] = reply.criteria
        if (!requirement || !criterion) return
        setRequirements((current) =>
          current.length ? current : [{ ...requirement, criteria: [criterion] }]
        )
      })
  }, [editing, idea.archived, idea.id, pending])

  return {
    requirements,
    error,
    addRequirement: async () => {
      const allocated = await allocate({ requirements: 1, criteria: 1 })
      const requirement = allocated?.requirements[0]
      const criterion = allocated?.criteria[0]
      if (!requirement || !criterion) return
      editedRef.current = true
      setRequirements((current) => [...current, { ...requirement, criteria: [criterion] }])
    },
    addCriterion: async (requirementId: string) => {
      const allocated = await allocate({ requirements: 0, criteria: 1 })
      const criterion = allocated?.criteria[0]
      if (!criterion) return
      editedRef.current = true
      setRequirements((current) =>
        current.map((item) =>
          item.id === requirementId ? { ...item, criteria: [...item.criteria, criterion] } : item
        )
      )
    },
    removeRequirement: (requirementId: string) => {
      editedRef.current = true
      setRequirements((current) =>
        current.length > 1 ? current.filter((entry) => entry.id !== requirementId) : current
      )
    },
    removeCriterion: (requirementId: string, criterionId: string) => {
      editedRef.current = true
      setRequirements((current) =>
        current.map((entry) =>
          entry.id === requirementId && entry.criteria.length > 1
            ? {
                ...entry,
                criteria: entry.criteria.filter((criterion) => criterion.id !== criterionId)
              }
            : entry
        )
      )
    }
  }
}

export function RequirementEditor(props: RequirementEditorProps): React.JSX.Element {
  const { requirements, error, addRequirement, addCriterion, removeRequirement, removeCriterion } =
    useRequirementDrafts(props)
  return (
    <>
      {requirements.map((item) => (
        <RequirementFields
          key={item.id}
          item={item}
          saved={props.content?.requirements.find((requirement) => requirement.id === item.id)}
          idea={props.idea}
          conversations={props.conversations}
          canRemove={requirements.length > 1}
          onDirty={props.onDirty}
          onAddCriterion={() => void addCriterion(item.id)}
          onRemoveCriterion={(criterionId) => removeCriterion(item.id, criterionId)}
          onRemove={() => removeRequirement(item.id)}
        />
      ))}
      <input
        type="hidden"
        name="requirementIds"
        value={requirements.map((item) => item.id).join(',')}
      />
      {error && <Text role="alert">{error}</Text>}
      <Button
        className={buttonClass}
        disabled={props.idea.archived}
        onClick={() => void addRequirement()}
      >
        Add requirement
      </Button>
    </>
  )
}
