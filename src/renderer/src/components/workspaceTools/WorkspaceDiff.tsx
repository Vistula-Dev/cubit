import { ActionIcon, Group, Select, Stack, Text } from '@mantine/core'
import { ArrowClockwiseIcon } from '@phosphor-icons/react'
import { useContext, useState } from 'react'
import { SupportingPanelVisible } from '../workbench/supportingPanelContext'
import type { DiffScope } from '../../../../shared/workspaceTools'
import { useWorkspaceQuery, type WorkspaceScope } from './useWorkspaceQuery'
import { GitDiff } from '../GitDiff'

function RepositoryDiff({ diff }: { diff: string }): React.JSX.Element {
  if (!diff.trim()) return <Text size="sm">No changes in this scope.</Text>
  return (
    <>
      {diff
        .split(/(?=^diff --git )/m)
        .filter(Boolean)
        .map((section) => {
          const path =
            section.match(/^diff --git a\/.+ b\/(.+)$/m)?.[1] ?? section.split('\n', 1)[0]
          return (
            <GitDiff
              key={path}
              diff={section}
              empty="No changes."
              fileName={path || 'File'}
              initiallyOpen={false}
            />
          )
        })}
    </>
  )
}

function DiffControls({
  selected,
  hasBase,
  onSelect,
  onRefresh
}: {
  selected: DiffScope
  hasBase: boolean
  onSelect: (scope: DiffScope) => void
  onRefresh: () => void
}): React.JSX.Element {
  return (
    <Group wrap="nowrap">
      <Select
        aria-label="Diff scope"
        className="min-w-0 flex-1"
        size="xs"
        data={[
          { value: 'unstaged', label: 'Unstaged' },
          { value: 'staged', label: 'Staged' },
          { value: 'branch', label: 'Branch', disabled: !hasBase }
        ]}
        value={selected}
        onChange={(value) => {
          if (value) {
            onSelect(value as DiffScope)
          }
        }}
      />
      <ActionIcon
        aria-label="Refresh diff"
        size="sm"
        className="sidebar-button shrink-0"
        variant="subtle"
        onClick={onRefresh}
      >
        <ArrowClockwiseIcon aria-hidden size={16} />
      </ActionIcon>
    </Group>
  )
}

export function WorkspaceDiff({
  scope,
  hasBase
}: {
  scope: WorkspaceScope
  hasBase: boolean
}): React.JSX.Element {
  const [selected, setSelected] = useState<DiffScope>('unstaged')
  const [revision, setRevision] = useState(0)
  const visible = useContext(SupportingPanelVisible)
  const reply = useWorkspaceQuery(
    { ...scope, action: 'diff', scope: selected },
    revision,
    3000,
    visible
  )
  return (
    <Stack gap="xs">
      <DiffControls
        selected={selected}
        hasBase={hasBase}
        onSelect={setSelected}
        onRefresh={() => setRevision((value) => value + 1)}
      />
      {!reply && <Text size="sm">Loading changes…</Text>}
      {reply && !reply.ok && (
        <Text role="alert" size="sm">
          {reply.error}
        </Text>
      )}
      {reply?.ok && <RepositoryDiff diff={reply.text} />}
    </Stack>
  )
}
