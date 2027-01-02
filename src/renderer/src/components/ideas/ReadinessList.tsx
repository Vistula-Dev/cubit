import { Anchor, Group, Select, Text } from '@mantine/core'
import type { IdeaRequirement } from '../../../../shared/ideas/ideaEvidence'
import {
  formatRequirementLabel,
  formatRequirementNumber
} from '../../../../shared/ideas/specificationIds'
import type { ReviewCondition } from '../../../../shared/ideas/specificationReadiness'
import { inputClasses } from '../controlClasses'
import { ExcludeScopeButton, type ExcludeScope } from './ScopeExclusions'

export interface ReadinessActions {
  /** The requirements that can be chosen to cover a decision. */
  requirements: Array<Pick<IdeaRequirement, 'id' | 'number' | 'text'>>
  canCover: boolean
  canExclude: boolean
  onField: (field: string) => void
  onSave: () => void
  onLoad: () => void
  onQuestion: (id: string) => void
  onDecision: (id: string) => void
  onCover: (decisionId: string, requirementId: string) => void
  onExclude: ExcludeScope
}

function ConditionLink({
  children,
  onClick
}: {
  children: React.ReactNode
  onClick: () => void
}): React.JSX.Element {
  return (
    <Anchor
      component="button"
      type="button"
      size="sm"
      ta="left"
      underline="always"
      className="!text-foreground"
      onClick={onClick}
    >
      {children}
    </Anchor>
  )
}

function openCondition(
  { kind, field, subjectId }: ReviewCondition,
  actions: ReadinessActions
): void {
  if (kind === 'unsaved') actions.onSave()
  else if (kind === 'newer') actions.onLoad()
  else if (field) actions.onField(field)
  else if (subjectId && kind === 'uncovered') actions.onDecision(subjectId)
  else if (subjectId) actions.onQuestion(subjectId)
}

function ConditionMessage({
  condition,
  actions
}: {
  condition: ReviewCondition
  actions: ReadinessActions
}): React.JSX.Element {
  const { kind, message, comparison, subjectId } = condition
  if (!comparison)
    return (
      <ConditionLink onClick={() => openCondition(condition, actions)}>{message}</ConditionLink>
    )
  return (
    <details>
      <summary className="cursor-pointer text-sm underline">{message}</summary>
      <Text size="sm">Saved — {comparison.saved ?? 'None'}</Text>
      <Text size="sm">Current — {comparison.current ?? 'None'}</Text>
      {kind === 'decision' && subjectId && (
        <ConditionLink onClick={() => actions.onDecision(subjectId)}>Open decision</ConditionLink>
      )}
    </details>
  )
}

function CoverSelect({
  decisionId,
  message,
  actions
}: {
  decisionId: string
  message: string
  actions: ReadinessActions
}): React.JSX.Element {
  return (
    <Select
      aria-label={`Choose the covering requirement. ${message}`}
      placeholder="Covered by…"
      size="xs"
      w={150}
      classNames={inputClasses}
      searchable
      value={null}
      disabled={!actions.canCover}
      data={actions.requirements.map((requirement) => ({
        value: requirement.id,
        label: formatRequirementLabel(requirement)
      }))}
      onChange={(requirementId) => requirementId && actions.onCover(decisionId, requirementId)}
    />
  )
}

function Condition({
  condition,
  actions
}: {
  condition: ReviewCondition
  actions: ReadinessActions
}): React.JSX.Element {
  const { kind, message, subjectId, requirements = [], exclusion } = condition
  return (
    <li>
      <Group gap="xs" align="start">
        <Group gap="xs" className="min-w-0 flex-1 basis-80 break-words">
          <ConditionMessage condition={condition} actions={actions} />
          {requirements.map(({ id, number }) => (
            <ConditionLink key={id} onClick={() => actions.onField(id)}>
              {formatRequirementNumber(number)}
            </ConditionLink>
          ))}
        </Group>
        {kind === 'uncovered' && subjectId && (
          <CoverSelect decisionId={subjectId} message={message} actions={actions} />
        )}
        {exclusion && (
          <ExcludeScopeButton
            subject={exclusion}
            message={message}
            disabled={!actions.canExclude}
            onExclude={actions.onExclude}
          />
        )}
      </Group>
    </li>
  )
}

function ConditionGroup({
  title,
  conditions,
  actions
}: {
  title: string
  conditions: ReviewCondition[]
  actions: ReadinessActions
}): React.JSX.Element | null {
  if (!conditions.length) return null
  return (
    <section aria-label={title}>
      <Text size="sm" fw={600}>
        {title}
      </Text>
      <ul className="m-0 list-none space-y-2 p-0 pt-1">
        {conditions.map((condition) => (
          <Condition
            key={[
              condition.kind,
              condition.subjectId,
              condition.field,
              condition.field && condition.message
            ].join(':')}
            condition={condition}
            actions={actions}
          />
        ))}
      </ul>
    </section>
  )
}

/** Every blocker with its way to a fix, and apart from them what does not block. */
export function ReadinessList({
  conditions,
  blockers,
  actions
}: {
  conditions: ReviewCondition[]
  blockers: ReviewCondition[]
  actions: ReadinessActions
}): React.JSX.Element {
  const warnings = conditions.filter(({ kind }) => kind === 'warning')
  const optional = conditions.filter(({ kind }) => kind === 'optional')
  const count = (items: unknown[], name: string): string =>
    `${items.length} ${name}${items.length === 1 ? '' : 's'}`
  return (
    <>
      <ConditionGroup
        title={`${blockers.length} to resolve`}
        conditions={blockers}
        actions={actions}
      />
      <ConditionGroup title={count(warnings, 'warning')} conditions={warnings} actions={actions} />
      <ConditionGroup
        title={count(optional, 'optional question')}
        conditions={optional}
        actions={actions}
      />
    </>
  )
}
