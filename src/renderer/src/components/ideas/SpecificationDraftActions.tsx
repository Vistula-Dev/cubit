import { Alert, Anchor, Button, Group, List, SegmentedControl, Stack, Text } from '@mantine/core'
import { WarningIcon } from '@phosphor-icons/react'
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
    <Alert
      mt="sm"
      icon={<WarningIcon aria-hidden size={20} weight="fill" />}
      title="Complete these fields to save a revision"
      classNames={{
        root: '!bg-background-secondary',
        icon: '!text-proposal-4',
        title: '!text-foreground',
        message: '!text-foreground'
      }}
    >
      <List size="sm" listStyleType="disc" withPadding>
        {problems.map(({ field, message }) => (
          <List.Item key={`${field}:${message}`}>
            <Anchor
              component="button"
              type="button"
              size="sm"
              ta="left"
              underline="always"
              className="align-top !text-foreground"
              onClick={() => onField(field)}
            >
              {message}
            </Anchor>
          </List.Item>
        ))}
      </List>
    </Alert>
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

/** Whether what is on screen is part of a revision. Edits are kept nowhere else. */
function RevisionCoverage({ draft }: { draft: SpecificationDraftControls }): React.JSX.Element {
  return (
    <Text size="xs" className="!text-foreground-secondary">
      {draft.dirty
        ? 'Changes not yet in a revision'
        : draft.revision
          ? `All changes are in revision ${draft.revision.number}`
          : 'No changes yet'}
    </Text>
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
    <Stack align="center" gap={6} mt="md">
      <Group justify="center">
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
      {draft.view === 'structured' && !draft.pending && <RevisionCoverage draft={draft} />}
    </Stack>
  )
}
