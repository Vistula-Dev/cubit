import { Button, Stack, Text } from '@mantine/core'
import {
  openQuestionCondition,
  specificationReadiness
} from '../../../../shared/ideas/specificationReadiness'
import { buttonClass } from '../controlClasses'
import { ReadinessList } from './ReadinessList'
import type { SpecificationProps } from './useSpecificationDraft'

export function SpecificationReview({
  idea,
  state,
  dirty,
  onQuestion,
  revisionId
}: Pick<SpecificationProps, 'idea' | 'state'> & {
  dirty: boolean
  onQuestion: (id: string) => void
  revisionId: string | null
}): React.JSX.Element | null {
  const revision = idea.revisions.at(-1)
  if (!revision) {
    const open = idea.questions.filter(({ answer }) => !answer)
    return dirty && open.length > 0 ? (
      <Stack align="center">
        <ReadinessList conditions={open.map(openQuestionCondition)} onQuestion={onQuestion} />
      </Stack>
    ) : null
  }
  const { ready, conditions } = specificationReadiness(idea, revision, revisionId, dirty)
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
      <ReadinessList conditions={conditions} onQuestion={onQuestion} />
    </Stack>
  )
}
