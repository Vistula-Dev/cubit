import { Button, Stack, Text } from '@mantine/core'
import type { Idea, SpecificationRevision } from '../../../../shared/ideas/ideas'
import type { SpecificationReadiness } from '../../../../shared/ideas/specificationReadiness'
import { activeExclusions } from '../../../../shared/ideas/scopeExclusions'
import { buttonClass } from '../controlClasses'
import { ReadinessList, type ReadinessActions } from './ReadinessList'
import { ExcludedScope } from './ScopeExclusions'
import type { SpecificationProps } from './useSpecificationDraft'

interface SpecificationReviewProps extends Pick<SpecificationProps, 'idea' | 'state'> {
  readiness: SpecificationReadiness
  actions: Omit<ReadinessActions, 'canExclude' | 'onExclude'>
}

function ReviewButton({
  idea,
  state,
  ready,
  revision
}: Pick<SpecificationProps, 'idea' | 'state'> & {
  ready: boolean
  revision: SpecificationRevision
}): React.JSX.Element {
  return (
    <Stack gap="xs" align="center">
      <Button
        radius="xl"
        className={buttonClass}
        aria-label={`Review revision ${revision.number}`}
        disabled={!ready || idea.archived || Boolean(revision.reviewedAt)}
        onClick={() =>
          void state.request({
            action: 'reviewSpecification',
            ideaId: idea.id,
            revisionId: revision.id
          })
        }
      >
        Mark reviewed
      </Button>
      {ready && !idea.archived && !revision.reviewedAt && <Text size="sm">Ready to review</Text>}
    </Stack>
  )
}

/** Whether a revision may still change what it leaves out. Unsaved edits would start another one. */
function scopeIsEditable(
  idea: Idea,
  revision: SpecificationRevision | undefined,
  { conditions }: SpecificationReadiness
): revision is SpecificationRevision {
  return (
    !!revision &&
    !revision.reviewedAt &&
    !idea.archived &&
    !conditions.some(({ kind }) => kind === 'unsaved' || kind === 'newer')
  )
}

export function SpecificationReview({
  idea,
  state,
  readiness,
  actions
}: SpecificationReviewProps): React.JSX.Element {
  const revision = idea.revisions.at(-1)
  const editable = scopeIsEditable(idea, revision, readiness)
  const target = { ideaId: idea.id, revisionId: revision?.id ?? '' }
  const exclusions = activeExclusions(idea, revision)
  const hasList = readiness.conditions.length > 0 || exclusions.length > 0
  return (
    <Stack gap="sm" mt="sm">
      {revision && <ReviewButton {...{ idea, state, revision }} ready={readiness.ready} />}
      {hasList && (
        <Stack
          gap="md"
          role="group"
          aria-label="Review readiness"
          // The hidden live regions of its fields would otherwise stretch the pane around the scroller.
          className="relative rounded bg-background-secondary p-3"
        >
          <ReadinessList
            {...readiness}
            actions={{
              ...actions,
              canExclude: editable,
              onExclude: async (subject, reason) =>
                !!(await state.request({ action: 'excludeScope', ...target, subject, reason }))
            }}
          />
          <ExcludedScope
            exclusions={exclusions}
            onInclude={
              editable
                ? (subject) => void state.request({ action: 'includeScope', ...target, subject })
                : undefined
            }
          />
        </Stack>
      )}
    </Stack>
  )
}
