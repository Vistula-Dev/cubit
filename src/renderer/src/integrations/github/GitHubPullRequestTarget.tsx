import { Group, Select, Stack, Text } from '@mantine/core'
import { ArrowRightIcon, GitBranchIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type { GitHubPreview } from '../../../../shared/integrations/github/contracts'
import { githubInputClasses } from './useGitHub'

export function GitHubPullRequestTarget({
  preview,
  targets
}: {
  preview: GitHubPreview
  targets: string[]
}): React.JSX.Element {
  const [selection, setSelection] = useState<string | null>(null)
  const preferred = [
    selection,
    preview.defaultTargetBranch,
    preview.approval.binding.baseBranch
  ].find((value) => value && targets.includes(value))
  const target = preferred ?? targets[0]
  return (
    <Stack gap={4}>
      <Group gap="xs" wrap="nowrap">
        <GitBranchIcon className="shrink-0" size={18} aria-hidden="true" />
        <Text size="sm" className="min-w-0 break-all">
          {preview.approval.branch}
        </Text>
        <ArrowRightIcon className="shrink-0" size={18} aria-label="into" />
        <GitBranchIcon className="shrink-0" size={18} aria-hidden="true" />
        {targets.length === 1 ? (
          <Text size="sm" className="min-w-0 break-all">
            {target}
          </Text>
        ) : (
          <Select
            aria-label="Pull request target branch"
            data={targets}
            value={target}
            onChange={setSelection}
            allowDeselect={false}
            searchable
            className="min-w-0 flex-1"
            classNames={{
              ...githubInputClasses,
              dropdown: '!bg-background !text-foreground',
              option: '!text-foreground'
            }}
          />
        )}
        <input type="hidden" name="baseBranch" value={target} />
      </Group>
    </Stack>
  )
}
