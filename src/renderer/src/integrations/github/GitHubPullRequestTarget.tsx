import { Group, Select, Text } from '@mantine/core'
import { ArrowRightIcon, GitBranchIcon } from '@phosphor-icons/react'
import { useState } from 'react'
import type { GitHubPreview } from '../../../../shared/integrations/github/contracts'
import { inputClasses } from '../../components/controlClasses'

interface GitHubPullRequestTargetProps {
  preview: GitHubPreview
  targets: string[]
}

const selectClasses = {
  ...inputClasses,
  option: `${inputClasses.option} !whitespace-normal !break-all`
}

export function GitHubPullRequestTarget({
  preview,
  targets
}: GitHubPullRequestTargetProps): React.JSX.Element {
  const [selection, setSelection] = useState<string | null>(null)
  const preferred = [
    selection,
    preview.defaultTargetBranch,
    preview.approval.binding.baseBranch
  ].find((value) => value && targets.includes(value))
  const target = preferred ?? targets[0]
  return (
    <Group gap="xs" wrap="wrap" className="!gap-y-1">
      <Group gap="xs" wrap="nowrap" className="min-w-0 max-w-full">
        <GitBranchIcon className="shrink-0" size={18} aria-hidden="true" />
        <Text size="sm" className="min-w-0 break-all">
          {preview.approval.branch}
        </Text>
        <ArrowRightIcon className="shrink-0" size={18} aria-label="into" />
      </Group>
      <Group
        gap="xs"
        wrap="nowrap"
        className={
          targets.length === 1 ? 'min-w-0 max-w-full' : 'min-w-[min(16rem,100%)] max-w-full flex-1'
        }
      >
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
            classNames={selectClasses}
          />
        )}
      </Group>
      <input type="hidden" name="baseBranch" value={target} />
    </Group>
  )
}
