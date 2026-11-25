import { Button, Menu, Stack, Text, Tooltip } from '@mantine/core'
import { CaretDownIcon, CheckIcon } from '@phosphor-icons/react'
import { useState, type ReactNode } from 'react'
import type {
  GitHubMergeMethod,
  GitHubPullRequest,
  GitHubReply
} from '../../../../shared/integrations/github/contracts'
import {
  autoMergeBlocker,
  githubMergeMethodLabels,
  mergeBlocker
} from '../../../../shared/integrations/github/mergeReadiness'
import { githubButtonClass, githubSecondaryButtonClass, useGitHubAction } from './useGitHub'

type ConnectedReply = Extract<GitHubReply, { ok: true }>

interface MergeControlsProps {
  projectId: string
  workItemId: string
  reply: GitHubReply | null
  refresh: () => Promise<void>
}

interface MergeButtonProps {
  pr: GitHubPullRequest
  reply: ConnectedReply
  busy: boolean
  onMerge: (method: GitHubMergeMethod) => void
}

function Explained({
  reason,
  children
}: {
  reason: string | null
  children: ReactNode
}): React.JSX.Element {
  return (
    <Tooltip label={reason} disabled={!reason} multiline w={260}>
      <span className="flex">{children}</span>
    </Tooltip>
  )
}

function MergeMethodMenu({
  methods,
  selected,
  disabled,
  onSelect
}: {
  methods: GitHubMergeMethod[]
  selected: GitHubMergeMethod
  disabled: boolean
  onSelect: (method: GitHubMergeMethod) => void
}): React.JSX.Element {
  return (
    <Menu position="bottom-end">
      <Menu.Target>
        <Button
          aria-label="Choose merge method"
          className={`${githubButtonClass} !border-l !border-background/30 !px-2`}
          disabled={disabled}
        >
          <CaretDownIcon size={14} />
        </Button>
      </Menu.Target>
      <Menu.Dropdown className="!bg-background-secondary !border-foreground-secondary/20">
        {methods.map((method) => (
          <Menu.Item
            key={method}
            className="!text-foreground hover:!bg-background"
            leftSection={method === selected ? <CheckIcon size={14} /> : <span className="w-3.5" />}
            onClick={() => onSelect(method)}
          >
            {githubMergeMethodLabels[method]}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  )
}

function MergeButton({ pr, reply, busy, onMerge }: MergeButtonProps): React.JSX.Element {
  const methods = reply.mergeOptions?.methods ?? []
  const projectDefault = reply.binding?.mergeMethod
  const [choice, setChoice] = useState<GitHubMergeMethod | null>(null)
  const method =
    [choice, projectDefault].find((value) => value && methods.includes(value)) ?? methods[0]
  const reason = !method
    ? 'This repository allows no merge method Cubit can use.'
    : pr.autoMerge
      ? 'Auto-merge is enabled. Cancel it to merge now.'
      : mergeBlocker(pr)
  const disabled = busy || Boolean(reason)
  return (
    <Explained reason={reason}>
      <div role="group" aria-label="Merge pull request" className="flex flex-1">
        <Button.Group className="flex-1">
          <Button
            className={`${githubButtonClass} flex-1`}
            disabled={disabled}
            loading={busy}
            onClick={() => method && onMerge(method)}
          >
            {method ? githubMergeMethodLabels[method] : 'Merge'}
          </Button>
          <MergeMethodMenu
            methods={methods}
            selected={method ?? 'squash'}
            disabled={disabled || methods.length < 2}
            onSelect={setChoice}
          />
        </Button.Group>
      </div>
    </Explained>
  )
}

function AutoMergeButton({
  pr,
  reply,
  busy,
  onToggle
}: {
  pr: GitHubPullRequest
  reply: ConnectedReply
  busy: boolean
  onToggle: (enabled: boolean) => void
}): React.JSX.Element {
  const reason = autoMergeBlocker(pr, reply.mergeOptions, reply.reviewedCommit)
  return (
    <Explained reason={reason}>
      <Button
        className={`${githubSecondaryButtonClass} flex-1`}
        disabled={busy || Boolean(reason)}
        onClick={() => onToggle(!pr.autoMerge)}
      >
        {pr.autoMerge ? 'Cancel auto-merge' : 'Enable auto-merge'}
      </Button>
    </Explained>
  )
}

export function GitHubMergeControls({
  projectId,
  workItemId,
  reply,
  refresh
}: MergeControlsProps): React.JSX.Element | null {
  const action = useGitHubAction()
  const [message, setMessage] = useState('')
  const pr = reply?.pullRequest
  if (!reply?.ok || !pr || pr.state !== 'open') return null
  const run = async (
    request:
      | { action: 'mergePullRequest'; method: GitHubMergeMethod }
      | {
          action: 'setAutoMerge'
          enabled: boolean
        }
  ): Promise<void> => {
    setMessage('')
    const result = await action.run({
      ...request,
      projectId,
      workItemId,
      headCommit: pr.headCommit
    })
    if (result.ok) setMessage(result.message ?? '')
    await refresh()
  }
  return (
    <Stack gap={4}>
      <div className="flex flex-wrap gap-2 [&>*]:flex-1 [&>*]:basis-40">
        <MergeButton
          pr={pr}
          reply={reply}
          busy={action.busy}
          onMerge={(method) => void run({ action: 'mergePullRequest', method })}
        />
        <AutoMergeButton
          pr={pr}
          reply={reply}
          busy={action.busy}
          onToggle={(enabled) => void run({ action: 'setAutoMerge', enabled })}
        />
      </div>
      {pr.autoMerge && (
        <Text size="xs" className="!text-foreground-secondary">
          Auto-merge is enabled. GitHub merges once required checks and reviewers pass.
        </Text>
      )}
      {(action.error || message) && (
        <Text size="xs" role={action.error ? 'alert' : 'status'}>
          {action.error || message}
        </Text>
      )}
    </Stack>
  )
}
