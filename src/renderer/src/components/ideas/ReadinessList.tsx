import { Button, Stack, Text } from '@mantine/core'
import type { ReviewCondition } from '../../../../shared/ideas/specificationReadiness'

function Condition({
  condition,
  onQuestion
}: {
  condition: ReviewCondition
  onQuestion: (id: string) => void
}): React.JSX.Element {
  const { message, comparison, subjectId, kind } = condition
  if (comparison)
    return (
      <details>
        <summary className="cursor-pointer underline">{message}</summary>
        <Text size="sm">Saved — {comparison.saved ?? 'None'}</Text>
        <Text size="sm">Current — {comparison.current ?? 'None'}</Text>
      </details>
    )
  return (
    <Button
      variant="transparent"
      size="compact-sm"
      className="!h-auto !whitespace-normal !text-foreground underline"
      classNames={{ label: '!whitespace-normal !text-left !overflow-visible' }}
      onClick={(event) => {
        if (subjectId && kind !== 'unlinked') return onQuestion(subjectId)
        const action = event.currentTarget
          .closest('section')
          ?.querySelector<HTMLButtonElement>(
            kind === 'newer' ? '[data-load-revision]' : '[data-save-specification]'
          )
        action?.scrollIntoView({ block: 'center' })
        action?.focus()
      }}
    >
      {message}
    </Button>
  )
}

export function ReadinessList({
  conditions,
  onQuestion
}: {
  conditions: ReviewCondition[]
  onQuestion: (id: string) => void
}): React.JSX.Element {
  return (
    <Stack gap="xs" align="start" className="max-w-full break-words text-sm">
      {conditions.map((condition) => (
        <Condition
          key={condition.kind + (condition.subjectId ?? '')}
          condition={condition}
          onQuestion={onQuestion}
        />
      ))}
    </Stack>
  )
}
