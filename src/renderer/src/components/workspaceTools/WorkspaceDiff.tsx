import { ActionIcon, Group, Select, Stack, Text } from '@mantine/core'
import { ArrowClockwiseIcon } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import type { WorkspaceToolReply } from '../../../../shared/workspaceTools'
import type { WorkspaceScope } from './useWorkspaceRead'
import { GitDiff } from '../GitDiff'

type DiffScope = 'unstaged' | 'staged' | 'branch'

function RepositoryDiff({ diff }: { diff: string }): React.JSX.Element {
  if (!diff.trim()) return <Text size="sm">No changes in this scope.</Text>
  return (
    <>
      {diff
        .split(/(?=^diff --git )/m)
        .filter(Boolean)
        .map((section, index) => (
          <GitDiff
            key={index}
            diff={section}
            empty="No changes."
            fileName={section.match(/^diff --git a\/.+ b\/(.+)$/m)?.[1] ?? 'File'}
            initiallyOpen={false}
          />
        ))}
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

function useLiveDiff(
  { projectId, workItemId }: WorkspaceScope,
  selected: DiffScope,
  revision: number
): WorkspaceToolReply | null {
  const key = JSON.stringify([projectId, workItemId, selected, revision])
  const [result, setResult] = useState<{ key: string; reply: WorkspaceToolReply } | null>(null)
  useEffect(() => {
    let current = true
    let pending = false
    const refresh = async (): Promise<void> => {
      if (pending) return
      pending = true
      try {
        const reply = await window.api.workspaceTools.request({
          projectId,
          workItemId,
          action: 'diff',
          scope: selected
        })
        if (current) setResult({ key, reply })
      } catch {
        if (current)
          setResult({ key, reply: { ok: false, error: 'Could not load repository changes.' } })
      } finally {
        pending = false
      }
    }
    void refresh()
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh()
    }, 3000)
    return () => {
      current = false
      window.clearInterval(timer)
    }
  }, [projectId, workItemId, selected, revision, key])
  return result?.key === key ? result.reply : null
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
  const reply = useLiveDiff(scope, selected, revision)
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
      {reply?.ok && <RepositoryDiff diff={reply.text ?? ''} />}
    </Stack>
  )
}
