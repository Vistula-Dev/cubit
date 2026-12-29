import { Button, Group, SegmentedControl, Stack, Text } from '@mantine/core'
import type { SpecificationProblem } from '../../../../shared/ideas/specificationDraft'
import { buttonClass } from '../controlClasses'
import type { SpecificationDraftControls, SpecificationView } from './useSpecificationDraft'

/** Names everything a refused save misses. Each entry leads to its field. */
export function SpecificationProblems({
  problems,
  onField
}: {
  problems: SpecificationProblem[]
  onField: (field: string) => void
}): React.JSX.Element | null {
  if (!problems.length) return null
  return (
    <Stack role="alert" gap={4} mt="sm" align="start">
      <Text size="sm">Complete these fields to save a revision:</Text>
      {problems.map(({ field, message }) => (
        <Button
          key={`${field}:${message}`}
          variant="transparent"
          size="compact-sm"
          className="!text-foreground"
          classNames={{ label: 'underline' }}
          onClick={() => onField(field)}
        >
          {message}
        </Button>
      ))}
    </Stack>
  )
}

function SpecificationViewSwitch({
  view,
  disabled,
  onChange
}: {
  view: SpecificationView
  disabled: boolean
  onChange: (view: SpecificationView) => void
}): React.JSX.Element {
  return (
    <SegmentedControl
      aria-label="Specification view"
      radius="xl"
      classNames={{
        root: '!bg-background-secondary',
        indicator: '!bg-foreground',
        label: '!text-foreground data-[active]:!text-background'
      }}
      data={[
        { value: 'structured', label: 'Structured' },
        { value: 'document', label: 'Document' }
      ]}
      value={view}
      disabled={disabled}
      onChange={onChange}
    />
  )
}

export function SpecificationDraftActions({
  archived,
  draft
}: {
  archived: boolean
  draft: SpecificationDraftControls
}): React.JSX.Element {
  return (
    <Group justify="center" mt="md">
      <SpecificationViewSwitch
        view={draft.view}
        disabled={draft.pending}
        onChange={draft.setView}
      />
      <Button
        radius="xl"
        className={buttonClass}
        aria-label="Save specification draft"
        data-save-specification
        disabled={draft.pending || archived || !draft.dirty}
        onClick={() => void draft.save()}
      >
        Save draft
      </Button>
    </Group>
  )
}
