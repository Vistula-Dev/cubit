import { Text } from '@mantine/core'
import { useContext } from 'react'
import { FieldProblemsContext } from './fieldProblems'

/** Names a problem under its field. Apart from the field, so that a check does not redraw it. */
export function FieldProblem({ field }: { field: string }): React.JSX.Element | null {
  const message = useContext(FieldProblemsContext).get(field)
  return message ? (
    <Text
      size="xs"
      className="whitespace-pre-line !text-danger"
      data-field-problem={field}
      role="note"
    >
      {message}
    </Text>
  ) : null
}
