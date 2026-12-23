import { Group, Select } from '@mantine/core'
import { FolderOpenIcon, GitBranchIcon } from '@phosphor-icons/react'
import {
  conversationSelectAppearance,
  conversationSelectWidth
} from '../../modelTargets/conversationSelectAppearance'
import type { MessageBranch } from './useMessageBranch'

/** Shows where the agent works and lets the user choose the branch. */
export function WorktreeBar({
  git: { context, branch, select },
  active,
  writable
}: {
  git: MessageBranch
  active: boolean
  writable: boolean
}): React.JSX.Element {
  return (
    <Group
      className="mx-3 shrink-0 rounded-b-lg bg-background-secondary/60 px-3 py-2"
      justify="space-between"
    >
      <Select
        {...conversationSelectAppearance}
        aria-label="Worktree"
        data={context ? [{ value: context.worktree, label: context.worktreeLabel }] : []}
        title={context?.worktree}
        disabled={!writable || !context}
        leftSection={<FolderOpenIcon className="text-foreground-secondary" size={16} />}
        placeholder="Worktree"
        style={{ width: conversationSelectWidth(context?.worktreeLabel ?? 'Worktree', 4.5) }}
        value={context?.worktree ?? null}
      />
      <Select
        {...conversationSelectAppearance}
        aria-label="Branch"
        data={context?.branches.map(({ name }) => name) ?? []}
        title={branch ?? undefined}
        disabled={!context || active}
        leftSection={<GitBranchIcon className="text-foreground-secondary" size={16} />}
        onChange={select}
        placeholder="Branch"
        style={{ width: conversationSelectWidth(branch ?? 'Branch', 4.5) }}
        value={branch}
      />
    </Group>
  )
}
