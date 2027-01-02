import { ActionIcon, Badge, Button, Group, Menu, Text } from '@mantine/core'
import { DotsThreeIcon } from '@phosphor-icons/react'
import type { Idea } from '../../../../shared/ideas/ideas'
import { buttonClass } from '../controlClasses'
import { StageModelSelect } from './StageModelSelect'
import type { SpecificationDraftControls } from './useSpecificationDraft'

function SpecificationDraftMenu({
  draft
}: {
  draft: SpecificationDraftControls
}): React.JSX.Element {
  return (
    <Menu>
      <Menu.Target>
        <ActionIcon
          aria-label="Specification actions"
          variant="subtle"
          className="!text-foreground"
        >
          <DotsThreeIcon aria-hidden size={18} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown className="!bg-background-secondary !text-foreground">
        <Menu.Item
          className="!text-foreground"
          disabled={draft.dirty || draft.pending || !!draft.unavailable}
          onClick={() => void draft.generate()}
        >
          Draft from discussion
          {draft.unavailable && (
            <Text size="xs" className="!text-foreground-secondary">
              {draft.unavailable}
            </Text>
          )}
        </Menu.Item>
        <Menu.Item
          className="!text-foreground"
          disabled={draft.pending || (!draft.dirty && !!draft.revision)}
          onClick={draft.reload}
        >
          Discard edits
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  )
}

export function SpecificationHeader({
  draft,
  idea
}: {
  draft: SpecificationDraftControls
  idea: Idea
}): React.JSX.Element {
  const archived = idea.archived
  const reviewed = idea.revisions.find((revision) => revision.id === draft.revision?.id)?.reviewedAt
  return (
    <Group justify="space-between" mb="sm">
      <Badge
        role="status"
        aria-label="Specification status"
        className="!bg-foreground !text-background !normal-case"
        size="lg"
      >
        {draft.pending
          ? 'Preparing specification'
          : draft.dirty
            ? 'Proposal · unsaved'
            : draft.revision
              ? `Revision ${draft.revision.number}${reviewed ? ' · Reviewed' : ' · Draft'}`
              : 'No specification yet'}
      </Badge>
      <Group>
        <StageModelSelect stage={draft.stage} disabled={archived || draft.pending} />
        {draft.pending && (
          <Button
            className={buttonClass}
            onClick={() =>
              void window.api.ideas.request({ action: 'cancelGeneration', ideaId: idea.id })
            }
          >
            Cancel generation
          </Button>
        )}
        {draft.started && <SpecificationDraftMenu draft={draft} />}
      </Group>
    </Group>
  )
}
