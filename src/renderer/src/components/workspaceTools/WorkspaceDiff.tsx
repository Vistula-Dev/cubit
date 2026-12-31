import { ActionIcon, Anchor, Button, Group, Select, Stack, Text } from '@mantine/core'
import { ArrowClockwiseIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type { DiffScope } from '../../../../shared/workspaceTools'
import { secondaryClass } from '../controlClasses'
import { useWorkspaceChanges } from './useWorkspaceChanges'
import type { WorkspaceScope } from './useWorkspaceQuery'
import { WorkspaceFileDiff } from './WorkspaceFileDiff'

const scopeTexts: Record<DiffScope, { label: string; empty: string }> = {
  unstaged: { label: 'Unstaged', empty: 'No unstaged changes.' },
  staged: { label: 'Staged', empty: 'Nothing is staged.' },
  branch: { label: 'Branch', empty: 'No committed changes on this branch.' }
}
const diffScopes = Object.keys(scopeTexts) as DiffScope[]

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
        data={diffScopes.map((value) => ({
          value,
          label: scopeTexts[value].label,
          disabled: value === 'branch' && !hasBase
        }))}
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

function OtherScopeLink({
  scope,
  diffScope,
  onSelect
}: {
  scope: WorkspaceScope
  diffScope: DiffScope
  onSelect: (scope: DiffScope) => void
}): React.JSX.Element | null {
  const count = useWorkspaceChanges(scope, diffScope).check?.files?.length
  if (!count) return null
  return (
    <Anchor
      component="button"
      type="button"
      size="sm"
      underline="always"
      className="!text-foreground"
      onClick={() => onSelect(diffScope)}
    >
      {scopeTexts[diffScope].label} has {count} {count === 1 ? 'file' : 'files'}.
    </Anchor>
  )
}

function EmptyScope({
  scope,
  selected,
  hasBase,
  onSelect
}: {
  scope: WorkspaceScope
  selected: DiffScope
  hasBase: boolean
  onSelect: (scope: DiffScope) => void
}): React.JSX.Element {
  return (
    <Stack gap={4} className="items-start">
      <Text size="sm">{scopeTexts[selected].empty}</Text>
      {diffScopes
        .filter((value) => value !== selected && (value !== 'branch' || hasBase))
        .map((value) => (
          <OtherScopeLink key={value} scope={scope} diffScope={value} onSelect={onSelect} />
        ))}
    </Stack>
  )
}

function CheckFailure({
  error,
  filesReadAt,
  retrying,
  onRetry
}: {
  error: string
  filesReadAt: string | null
  retrying: boolean
  onRetry: () => void
}): React.JSX.Element {
  return (
    <Group
      role="alert"
      gap="xs"
      wrap="nowrap"
      className="rounded-lg border border-danger/60 px-3 py-2"
    >
      <div className="min-w-0 flex-1">
        <Text size="sm" className="break-words">
          {error}
        </Text>
        {filesReadAt && (
          <Text size="xs" className="!text-foreground-secondary">
            Last checked at{' '}
            <time dateTime={filesReadAt}>{new Date(filesReadAt).toLocaleTimeString()}</time>
          </Text>
        )}
      </div>
      <Button
        className={`shrink-0 ${secondaryClass}`}
        loading={retrying}
        onClick={onRetry}
        size="xs"
      >
        Try again
      </Button>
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
  const { check, retrying, retry } = useWorkspaceChanges(scope, selected)
  return (
    <Stack gap="xs">
      <DiffControls
        selected={selected}
        hasBase={hasBase}
        onSelect={setSelected}
        onRefresh={retry}
      />
      {!check && <Text size="sm">Loading changes…</Text>}
      {check?.failure && <CheckFailure {...check.failure} retrying={retrying} onRetry={retry} />}
      {check?.files?.map((file) => (
        <WorkspaceFileDiff
          key={`${selected}:${file.path}`}
          scope={scope}
          diffScope={selected}
          file={file}
        />
      ))}
      {check?.files?.length === 0 && (
        <EmptyScope scope={scope} selected={selected} hasBase={hasBase} onSelect={setSelected} />
      )}
    </Stack>
  )
}
